/**
 * Tilgangsgatene. Opprinnelig port av `require_org_access` m.fl. i v1s `backend/app/auth.py`;
 * siden BL-185 er det én gate, `krevRettighet`, mot rettighetskartet i `rettigheter.ts`.
 *
 * **Hvert org-endepunkt går gjennom den** — `orgRute` tar rettigheten som første argument. RLS er nettet under, ikke
 * erstatningen: `withOrg()` setter konteksten til den org-en URL-en spør etter, men sier
 * ingenting om at brukeren har lov til å være der. Det er disse funksjonene som avgjør.
 *
 * Plattformadmin har *ikke* automatisk tilgang til kundedata — de må ha en aktiv
 * support-sesjon, og det håndheves her inne.
 *
 * ## Hvorfor gatene tar `db` og ikke åpner sin egen
 *
 * Alle tabellene de leser (`user_org_memberships`, `organizations`, `platform_contracts`,
 * `support_access_log`) står i `UNNTATT` og har ingen RLS-policy. De er derfor synlige for
 * approllen også inne i en `withOrg`-transaksjon, og gaten trenger ikke en egen tilkobling.
 * Én transaksjon per forespørsel er hele poenget med `withOrg`.
 */

import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { organizations } from "../db/schema/organizations";
import { platformContracts, supportAccessLog } from "../db/schema/platform";
import { erPlattformadminRolle } from "./nivaer";
import { osloDato } from "./idag";
import {
  FRA_GAMMELT_NIVA,
  MODUL_ETIKETT,
  RETTIGHETER,
  STANDARDNIVAER,
  beregnTilgang,
  supportTilgang,
  tillater,
  type EffektivTilgang,
  type Modultilgang,
  type Nivadefinisjon,
  type Rettighet,
  type Rettighetsdef,
  type Tilgangsmodul,
} from "./rettigheter";
import { accessLevelModules, accessLevels, membershipOverrides } from "../db/schema/tilgang";
import { userOrgMemberships, type User, type UserOrgMembership } from "../db/schema/users";

/** Maks levetid for en support-sesjon. Etter dette må plattformadmin starte en ny med ny
 *  begrunnelse — som er et nytt innslag i tilgangsloggen kunden kan se. */
export const SUPPORT_SESJON_MAKS_TIMER = 4;

export const ABONNEMENT_UTLOPT_MELDING =
  "Abonnementet er utløpt. Ta kontakt med DriftIQ for å fortsette, " +
  "eller for innsyn i og sletting av dataene deres.";

/**
 * Avvist tilgang. Bærer HTTP-statusen med seg slik at rutelaget slipper å gjette — v1s
 * gater kastet `HTTPException` direkte, og meldingene her er ordrett de samme, fordi de
 * vises til brukeren.
 */
export class Tilgangsfeil extends Error {
  constructor(
    readonly status: 401 | 403,
    melding: string,
  ) {
    super(melding);
    this.name = "Tilgangsfeil";
  }
}

export function supportSesjonUtlop(): Date {
  return new Date(Date.now() + SUPPORT_SESJON_MAKS_TIMER * 60 * 60 * 1000);
}

/** Er brukeren plattformadmin? Rolleverdien heter fortsatt `superadmin` i basen — det er kun
 *  ordet vi viser brukeren som er «plattformadmin». */
export function erPlattformadmin(bruker: Pick<User, "role">): boolean {
  return erPlattformadminRolle(bruker.role);
}

export function krevPlattformadmin(bruker: Pick<User, "role">): void {
  if (!erPlattformadmin(bruker)) {
    throw new Tilgangsfeil(403, "Krever plattformadmin-tilgang");
  }
}

/**
 * True når organisasjonen har plattformkontrakter, men alle har passert sin sluttdato.
 *
 * Ingen registrert kontrakt sperrer ingenting — kontrakten er valgfri bokføring, og fraværet
 * av den skal aldri stenge en kunde ute. En kontrakt uten `endDate` er løpende og holder
 * tilgangen åpen.
 */
export async function abonnementUtlopt(db: Db, orgId: string): Promise<boolean> {
  const rader = await db
    .select({ endDate: platformContracts.endDate })
    .from(platformContracts)
    .where(eq(platformContracts.orgId, orgId));

  if (rader.length === 0) return false;
  const iDag = new Date().toISOString().slice(0, 10); // `date`-kolonner leses som 'YYYY-MM-DD'
  return rader.every((r) => r.endDate !== null && r.endDate < iDag);
}

/**
 * Har plattformadminen en support-sesjon som gjelder akkurat nå?
 *
 * Rader med `expiresAt IS NULL` faller ut av seg selv — sammenligningen blir NULL, altså
 * ikke sant. Det er riktig retning å feile i.
 */
export async function harAktivSupportSesjon(
  db: Db,
  orgId: string,
  plattformadminId: string,
): Promise<boolean> {
  const rader = await db
    .select({ id: supportAccessLog.id })
    .from(supportAccessLog)
    .where(
      and(
        eq(supportAccessLog.superadminId, plattformadminId),
        eq(supportAccessLog.orgId, orgId),
        isNull(supportAccessLog.endedAt),
        gt(supportAccessLog.expiresAt, sql`now()`),
      ),
    )
    .limit(1);
  return rader.length > 0;
}

async function medlemskap(
  db: Db,
  orgId: string,
  brukerId: string,
): Promise<UserOrgMembership | undefined> {
  const rader = await db
    .select()
    .from(userOrgMemberships)
    .where(and(eq(userOrgMemberships.userId, brukerId), eq(userOrgMemberships.orgId, orgId)))
    .limit(1);
  return rader[0];
}

async function krevSupportSesjon(db: Db, orgId: string, bruker: User, handling: string) {
  if (!(await harAktivSupportSesjon(db, orgId, bruker.id))) {
    throw new Tilgangsfeil(
      403,
      `Plattformadmin må aktivere support-modus i plattformpanelet for å ${handling} ` +
        "denne organisasjonens data",
    );
  }
}

/**
 * Krever at brukeren er medlem av organisasjonen, og at abonnementet gjelder. Grunnmuren
 * under `hentTilgang` — sier ingenting om hva brukeren får gjøre der.
 * Plattformadmin må ha aktiv support-sesjon.
 */
export async function krevOrgTilgang(
  db: Db,
  orgId: string,
  bruker: User,
): Promise<UserOrgMembership | null> {
  if (erPlattformadmin(bruker)) {
    await krevSupportSesjon(db, orgId, bruker, "se");
    return null;
  }

  const m = await medlemskap(db, orgId, bruker.id);
  if (!m) throw new Tilgangsfeil(403, "Ingen tilgang til denne organisasjonen");

  // Utløpt abonnement stenger org-en helt — også for sesjoner som allerede er utstedt.
  // Plattformadmin med support-sesjon slipper forbi (grenen over): noen må fortsatt kunne
  // bistå kunden med innsyn og sletting etter at tilgangen deres er stengt.
  if (await abonnementUtlopt(db, orgId)) {
    throw new Tilgangsfeil(403, ABONNEMENT_UTLOPT_MELDING);
  }
  return m;
}

/**
 * Hva brukeren faktisk har i organisasjonen: tilgangsnivå, så unntak, så sluttdato
 * (`beregnTilgang` i rettigheter.ts). Kaster hvis brukeren ikke er medlem.
 */
export async function hentTilgang(db: Db, orgId: string, bruker: User): Promise<EffektivTilgang> {
  const m = await krevOrgTilgang(db, orgId, bruker);
  if (m === null) return supportTilgang();

  const tilgang = await lesTilgang(db, m);
  if (!tilgang) {
    throw new Tilgangsfeil(
      403,
      `Tilgangen din til denne organisasjonen gjaldt til ${datoTekst(m.validUntil)}. ` +
        "Ta kontakt med en kontoadmin i laget hvis du fortsatt trenger den.",
    );
  }
  return tilgang;
}

function datoTekst(iso: string | null): string {
  if (!iso) return "en dato som er passert";
  const [aa, mm, dd] = iso.split("-");
  return `${dd}.${mm}.${aa}`;
}

/**
 * Nivådefinisjonen et medlemskap peker på. Uten `access_level_id` (rader fra før BL-185 som
 * oppstarten ennå ikke har fylt, eller testrader) regnes den ut fra det gamle nivået — samme
 * tabell som migreringen bruker, så svaret er det samme før og etter.
 */
export async function lesNiva(
  db: Db,
  m: Pick<UserOrgMembership, "accessLevelId" | "role">,
): Promise<Nivadefinisjon> {
  if (!m.accessLevelId) {
    return STANDARDNIVAER.find((n) => n.nokkel === FRA_GAMMELT_NIVA[m.role])?.def ?? {
      kontoadmin: false,
      moduler: {},
    };
  }
  const [niva] = await db
    .select({ isAdmin: accessLevels.isAdmin })
    .from(accessLevels)
    .where(eq(accessLevels.id, m.accessLevelId))
    .limit(1);
  const moduler = await db
    .select()
    .from(accessLevelModules)
    .where(eq(accessLevelModules.accessLevelId, m.accessLevelId));
  return {
    kontoadmin: niva?.isAdmin ?? false,
    moduler: Object.fromEntries(
      moduler.map((r) => [r.module, { nivaa: r.level, serSensitive: r.seesSensitive }]),
    ),
  };
}

export async function lesUnntak(
  db: Db,
  medlemskapId: string,
): Promise<Partial<Record<Tilgangsmodul, Modultilgang>>> {
  const rader = await db
    .select()
    .from(membershipOverrides)
    .where(eq(membershipOverrides.membershipId, medlemskapId));
  return Object.fromEntries(
    rader.map((r) => [r.module, { nivaa: r.level, serSensitive: r.seesSensitive }]),
  );
}

/**
 * Effektiv tilgang for ett medlemskap — `null` etter sluttdatoen. Eksportert for `/api/meg`,
 * som regner den ut for alle lagene brukeren sitter i.
 */
export async function lesTilgang(
  db: Db,
  m: UserOrgMembership,
  iDag = osloDato(new Date()),
): Promise<EffektivTilgang | null> {
  return beregnTilgang({
    niva: await lesNiva(db, m),
    unntak: await lesUnntak(db, m.id),
    gyldigTil: m.validUntil,
    iDag,
  });
}

/**
 * Den ene gaten: kaster med norsk melding hvis tilgangen ikke gir rettigheten. `sak` er
 * saken handlingen gjelder — er den sensitiv, kreves «Ser sensitive» i modulen.
 *
 * Meldingene er graderte med vilje: «kun lesetilgang» forteller brukeren hvorfor knappen
 * ikke virker, og hvem de må spørre. Modulstatus røpes ikke her — se `orgRute`.
 */
export function krevRettighet(
  tilgang: EffektivTilgang,
  nokkel: Rettighet,
  sak?: { sensitiv?: boolean | null },
): void {
  if (tillater(tilgang, nokkel, sak)) return;
  const d: Rettighetsdef = RETTIGHETER[nokkel];
  if (d.krav === "kontoadmin" || d.modul === null) {
    throw new Tilgangsfeil(403, "Krever administratortilgang til denne organisasjonen");
  }
  const navn = MODUL_ETIKETT[d.modul];
  const t = tilgang.moduler[d.modul];
  if (t.nivaa === "ingen") throw new Tilgangsfeil(403, `Du har ikke tilgang til ${navn}`);
  if (t.nivaa === "lese" && d.krav === "redigere") {
    throw new Tilgangsfeil(403, `Du har kun lesetilgang i ${navn}`);
  }
  throw new Tilgangsfeil(403, `Du har ikke tilgang til sensitive saker i ${navn}`);
}

/** Predikatvarianten: «har brukeren rettigheten?» uten å kaste. */
export async function harRettighet(
  db: Db,
  orgId: string,
  bruker: User,
  nokkel: Rettighet,
  sak?: { sensitiv?: boolean | null },
): Promise<boolean> {
  try {
    return tillater(await hentTilgang(db, orgId, bruker), nokkel, sak);
  } catch (e) {
    if (e instanceof Tilgangsfeil) return false;
    throw e;
  }
}

// ---------------------------------------------------------------------------------------
// Sperrene ved innlogging
// ---------------------------------------------------------------------------------------

/**
 * De to sperrene v1 hadde i `/auth/login` utover passord og `active`: deaktivert
 * organisasjon og utløpt abonnement.
 *
 * Ett medlemskap med gyldig abonnement er nok til å slippe inn — org-gatene over sperrer
 * den utløpte org-en. Plattformadmin hoppes over: de har ingen medlemskap å vurdere.
 */
export async function sjekkInnloggingssperrer(db: Db, bruker: User): Promise<void> {
  if (erPlattformadmin(bruker)) return;

  const medlemskaper = await db
    .select({ orgId: userOrgMemberships.orgId, orgAktiv: organizations.active })
    .from(userOrgMemberships)
    .innerJoin(organizations, eq(organizations.id, userOrgMemberships.orgId))
    .where(eq(userOrgMemberships.userId, bruker.id));

  if (medlemskaper.length === 0) return; // ingen medlemskap ennå — ikke en sperre

  const aktive = medlemskaper.filter((m) => m.orgAktiv);
  if (aktive.length === 0) {
    throw new Tilgangsfeil(403, "Organisasjonen er deaktivert");
  }

  const utlopt = await Promise.all(aktive.map((m) => abonnementUtlopt(db, m.orgId)));
  if (utlopt.every(Boolean)) {
    throw new Tilgangsfeil(403, ABONNEMENT_UTLOPT_MELDING);
  }
}
