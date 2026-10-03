/**
 * Tilgangsnivåene og kontoadmin-regelen (BL-185). Reglene for HVA et nivå gir ligger i den
 * importfrie `rettigheter.ts`; her er lagringen, valideringen og regelen om at laget aldri
 * kan ende uten en kontoadmin som er et menneske.
 *
 * ## Standard og eget
 *
 * Standardnivåene (`org_id` NULL) kommer fra DriftIQ, seedes ved oppstart og kan ikke endres
 * eller slettes — bare kopieres. Lagets egne nivåer kan endres; endringen gjelder alle som
 * har nivået, og unntak på enkeltbrukere beholdes. Et eget nivå som er i bruk, kan ikke
 * slettes før brukerne er flyttet.
 *
 * Et eget nivå kan aldri gi administrasjonsmodulene. Det er bare standardnivået Kontoadmin
 * (`is_admin`) som gjør det — også ved kopi: «Kopier til eget nivå» av Kontoadmin gir et
 * nivå med Redigere i alle driftsmoduler, men uten administrasjon.
 */

import { and, asc, count, eq, isNull, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client";
import { accessLevelModules, accessLevels } from "../db/schema/tilgang";
import { userOrgMemberships, users } from "../db/schema/users";
import type { Aktor } from "./aktor";
import { ikkeFunnet, ugyldig } from "./api";
import { loggHendelse } from "./hendelser";
import {
  ADMINMODULER,
  MODULNIVAER,
  MODULNIVA_ETIKETT,
  MODUL_ETIKETT,
  SENSITIVE_MODULER,
  TILGANGSMODULER,
  type Modultilgang,
  type Nivadefinisjon,
  type Tilgangsmodul,
} from "./rettigheter";

// ---------------------------------------------------------------------------------------
// Validering
// ---------------------------------------------------------------------------------------

const modultilgangSkjema = z.object({
  nivaa: z.enum(MODULNIVAER),
  serSensitive: z.boolean().default(false),
});

/** `{ avvik: { nivaa, serSensitive }, … }` — moduler som mangler, er «ingen». */
export const modulerSkjema = z.partialRecord(z.enum(TILGANGSMODULER), modultilgangSkjema);

export type Moduloppsett = Partial<Record<Tilgangsmodul, Modultilgang>>;

/**
 * Felles regler for et nivå og for unntak: administrasjonsmodulene kan ikke settes, og
 * «Ser sensitive» krever minst Lese i en modul som har sensitive saker. Brudd er 400, ikke
 * stille retting — et UI som sender noe annet, har en feil som skal synes.
 */
export function validerModuler(moduler: Moduloppsett): Moduloppsett {
  for (const [m, t] of Object.entries(moduler) as Array<[Tilgangsmodul, Modultilgang]>) {
    if (ADMINMODULER.has(m)) {
      throw ugyldig(`${MODUL_ETIKETT[m]} følger Kontoadmin og kan ikke settes her.`);
    }
    if (t.serSensitive && t.nivaa === "ingen") {
      throw ugyldig(`Ser sensitive i ${MODUL_ETIKETT[m]} krever minst Lese.`);
    }
    if (t.serSensitive && !SENSITIVE_MODULER.has(m)) {
      throw ugyldig(`${MODUL_ETIKETT[m]} har ikke sensitive saker.`);
    }
  }
  return moduler;
}

export const nivaInn = z.object({
  navn: z.string().trim().min(1, "Navn må fylles ut").max(60, "Navnet er for langt"),
  beskrivelse: z.string().trim().max(200, "Beskrivelsen er for lang").nullish(),
  moduler: modulerSkjema.default({}),
});

export const nivaEndring = nivaInn.partial();

// ---------------------------------------------------------------------------------------
// Lesing
// ---------------------------------------------------------------------------------------

/** Standardnivåene og lagets egne, med modulene og antall brukere per nivå. */
export async function hentTilgangsnivaer(db: Db, orgId: string) {
  const nivaer = await db
    .select()
    .from(accessLevels)
    .where(or(isNull(accessLevels.orgId), eq(accessLevels.orgId, orgId)))
    .orderBy(asc(accessLevels.isStandard), asc(accessLevels.createdAt));

  const moduler = await db
    .select()
    .from(accessLevelModules)
    .where(
      sql`${accessLevelModules.accessLevelId} IN (SELECT id FROM access_levels WHERE org_id IS NULL OR org_id = ${orgId})`,
    );

  const bruk = await db
    .select({ id: userOrgMemberships.accessLevelId, n: count() })
    .from(userOrgMemberships)
    .where(eq(userOrgMemberships.orgId, orgId))
    .groupBy(userOrgMemberships.accessLevelId);
  const antall = new Map(bruk.map((b) => [b.id, Number(b.n)]));

  // Standardnivåene i rekkefølgen fra koden (seed-rekkefølgen er createdAt for alle like).
  const standardRekkefolge = ["kontoadmin", "styremedlem", "varamedlem", "vaktmester", "forretningsforer", "revisor"];
  const rang = (id: string) => {
    const i = standardRekkefolge.indexOf(id.replace(/^std-/, ""));
    return i === -1 ? 99 : i;
  };

  return nivaer
    .map((n) => ({
      id: n.id,
      navn: n.name,
      beskrivelse: n.description,
      standard: n.isStandard,
      kontoadmin: n.isAdmin,
      antallBrukere: antall.get(n.id) ?? 0,
      moduler: Object.fromEntries(
        moduler
          .filter((m) => m.accessLevelId === n.id)
          .map((m) => [m.module, { nivaa: m.level, serSensitive: m.seesSensitive }]),
      ) as Moduloppsett,
    }))
    .sort((a, b) =>
      a.standard === b.standard ? (a.standard ? rang(a.id) - rang(b.id) : 0) : a.standard ? -1 : 1,
    );
}

/** Et nivå laget kan bruke: standard, eller lagets eget. Kaster 404 ellers. */
export async function krevBrukbartNiva(db: Db, orgId: string, nivaId: string) {
  const [n] = await db
    .select()
    .from(accessLevels)
    .where(
      and(eq(accessLevels.id, nivaId), or(isNull(accessLevels.orgId), eq(accessLevels.orgId, orgId))),
    )
    .limit(1);
  if (!n) throw ikkeFunnet("Tilgangsnivå");
  return n;
}

async function krevEgetNiva(db: Db, orgId: string, nivaId: string) {
  const n = await krevBrukbartNiva(db, orgId, nivaId);
  if (n.isStandard || n.orgId !== orgId) {
    throw ugyldig("Standardnivåene fra DriftIQ kan ikke endres. Kopier nivået for å lage et eget.");
  }
  return n;
}

// ---------------------------------------------------------------------------------------
// Skriving
// ---------------------------------------------------------------------------------------

async function skrivModuler(db: Db, nivaId: string, moduler: Moduloppsett) {
  await db.delete(accessLevelModules).where(eq(accessLevelModules.accessLevelId, nivaId));
  const rader = (Object.entries(moduler) as Array<[Tilgangsmodul, Modultilgang]>)
    .filter(([, t]) => t.nivaa !== "ingen")
    .map(([module, t]) => ({
      accessLevelId: nivaId,
      module,
      level: t.nivaa,
      seesSensitive: t.serSensitive,
    }));
  if (rader.length > 0) await db.insert(accessLevelModules).values(rader);
}

/** «Avvik: Lese → Redigere, Økonomi: Ingen → Lese (ser sensitive)» — til hendelsesloggen. */
export function beskrivEndring(fra: Moduloppsett, til: Moduloppsett): string {
  const tekst = (t?: Modultilgang) =>
    t && t.nivaa !== "ingen"
      ? `${MODULNIVA_ETIKETT[t.nivaa]}${t.serSensitive ? " (ser sensitive)" : ""}`
      : "Ingen";
  return TILGANGSMODULER.filter((m) => tekst(fra[m]) !== tekst(til[m]))
    .map((m) => `${MODUL_ETIKETT[m]}: ${tekst(fra[m])} → ${tekst(til[m])}`)
    .join(", ");
}

export async function opprettNiva(db: Db, orgId: string, data: z.infer<typeof nivaInn>, av: Aktor) {
  const moduler = validerModuler(data.moduler);
  const id = randomUUID();
  await db.insert(accessLevels).values({
    id,
    orgId,
    name: data.navn,
    description: data.beskrivelse ?? null,
    isStandard: false,
    isAdmin: false,
  });
  await skrivModuler(db, id, moduler);
  await loggHendelse(db, orgId, av, {
    modul: "org",
    entitet: "tilgangsniva",
    entitetId: id,
    hendelse: `Opprettet tilgangsnivået «${data.navn}»${
      Object.keys(moduler).length ? `: ${beskrivEndring({}, moduler)}` : ""
    }`,
  });
  return { id };
}

export async function endreNiva(
  db: Db,
  orgId: string,
  nivaId: string,
  data: z.infer<typeof nivaEndring>,
  av: Aktor,
) {
  const n = await krevEgetNiva(db, orgId, nivaId);
  const felter: Partial<typeof accessLevels.$inferInsert> = { updatedAt: new Date() };
  if (data.navn !== undefined) felter.name = data.navn;
  if (data.beskrivelse !== undefined) felter.description = data.beskrivelse ?? null;
  await db.update(accessLevels).set(felter).where(eq(accessLevels.id, nivaId));

  const deler: string[] = [];
  if (data.navn !== undefined && data.navn !== n.name) deler.push(`navn «${n.name}» → «${data.navn}»`);

  if (data.moduler !== undefined) {
    const moduler = validerModuler(data.moduler);
    const fra = (await hentTilgangsnivaer(db, orgId)).find((x) => x.id === nivaId)?.moduler ?? {};
    await skrivModuler(db, nivaId, moduler);
    const endring = beskrivEndring(fra, moduler);
    if (endring) deler.push(endring);
  }

  if (deler.length > 0) {
    await loggHendelse(db, orgId, av, {
      modul: "org",
      entitet: "tilgangsniva",
      entitetId: nivaId,
      hendelse: `Endret tilgangsnivået «${data.navn ?? n.name}»: ${deler.join("; ")}`,
    });
  }
  return { id: nivaId };
}

export async function slettNiva(db: Db, orgId: string, nivaId: string, av: Aktor) {
  const n = await krevEgetNiva(db, orgId, nivaId);
  const [bruk] = await db
    .select({ n: count() })
    .from(userOrgMemberships)
    .where(and(eq(userOrgMemberships.orgId, orgId), eq(userOrgMemberships.accessLevelId, nivaId)));
  if (Number(bruk?.n ?? 0) > 0) {
    throw ugyldig(
      `«${n.name}» brukes av ${bruk!.n} ${Number(bruk!.n) === 1 ? "bruker" : "brukere"}. ` +
        "Flytt dem til et annet tilgangsnivå før nivået slettes.",
    );
  }
  await db.delete(accessLevels).where(eq(accessLevels.id, nivaId));
  await loggHendelse(db, orgId, av, {
    modul: "org",
    entitet: "tilgangsniva",
    entitetId: nivaId,
    hendelse: `Slettet tilgangsnivået «${n.name}»`,
  });
}

// ---------------------------------------------------------------------------------------
// Kontoadmin-regelen
// ---------------------------------------------------------------------------------------

/**
 * Medlemskap som holder laget administrerbart: Kontoadmin, aktiv konto, ikke agent og UTEN
 * sluttdato. Sluttdatoen er med fordi den ellers ville latt regelen brytes stille den dagen
 * datoen passerer — da finnes det ingen handling å avvise.
 *
 * Rader uten `access_level_id` (fra før oppstarten fylte dem) teller som Kontoadmin når det
 * gamle nivået var `orgadmin`, samme tabell som migreringen.
 */
export async function antallMenneskeligeKontoadmins(db: Db, orgId: string): Promise<number> {
  const [r] = await db
    .select({ n: count() })
    .from(userOrgMemberships)
    .innerJoin(users, eq(users.id, userOrgMemberships.userId))
    .leftJoin(accessLevels, eq(accessLevels.id, userOrgMemberships.accessLevelId))
    .where(
      and(
        eq(userOrgMemberships.orgId, orgId),
        eq(users.active, true),
        eq(users.isAgent, false),
        isNull(userOrgMemberships.validUntil),
        sql`COALESCE(${accessLevels.isAdmin}, ${userOrgMemberships.role} = 'orgadmin')`,
      ),
    );
  return Number(r?.n ?? 0);
}

export const KONTOADMIN_REGEL =
  "Laget må ha minst én kontoadmin som ikke er agent og ikke har sluttdato.";

/**
 * Kjører endringen og kaster etterpå hvis den tok laget fra å ha en kontoadmin til å ikke
 * ha det. Å sjekke ETTER er enklere å få riktig enn å forutsi hver endring, og dekker
 * kombinasjoner (nytt nivå OG sluttdato i samme kall).
 *
 * Endringen kjøres i en SAVEPOINT og rulles tilbake før feilen kastes. Uten den ville en
 * kaller som fanger feilen inne i samme `withOrg` (testene gjør det, og en handler kan gjøre
 * det) fått endringen committet likevel. Krever derfor en åpen transaksjon — `withOrg`.
 *
 * Et lag som allerede står uten (fra før regelen, eller fordi en konto ble deaktivert i
 * plattformpanelet) sperres ikke for andre endringer — da ville ingen kunne rette det.
 */
export async function medKontoadminVakt<T>(db: Db, orgId: string, fn: () => Promise<T>): Promise<T> {
  const for_ = await antallMenneskeligeKontoadmins(db, orgId);
  await db.execute(sql`SAVEPOINT kontoadmin_vakt`);
  try {
    const resultat = await fn();
    if (for_ > 0 && (await antallMenneskeligeKontoadmins(db, orgId)) === 0) {
      throw ugyldig(KONTOADMIN_REGEL);
    }
    await db.execute(sql`RELEASE SAVEPOINT kontoadmin_vakt`);
    return resultat;
  } catch (e) {
    await db.execute(sql`ROLLBACK TO SAVEPOINT kontoadmin_vakt`);
    throw e;
  }
}

/**
 * Er brukeren den siste menneskelige kontoadminen uten sluttdato i laget? For endringer som
 * skjer utenfor en org-transaksjon (agentmerking i plattformpanelet), der vakten over ikke
 * kan rulle tilbake.
 */
export async function erSisteKontoadmin(db: Db, orgId: string, brukerId: string): Promise<boolean> {
  if ((await antallMenneskeligeKontoadmins(db, orgId)) !== 1) return false;
  const [r] = await db
    .select({ n: count() })
    .from(userOrgMemberships)
    .innerJoin(users, eq(users.id, userOrgMemberships.userId))
    .leftJoin(accessLevels, eq(accessLevels.id, userOrgMemberships.accessLevelId))
    .where(
      and(
        eq(userOrgMemberships.orgId, orgId),
        eq(userOrgMemberships.userId, brukerId),
        eq(users.active, true),
        eq(users.isAgent, false),
        isNull(userOrgMemberships.validUntil),
        sql`COALESCE(${accessLevels.isAdmin}, ${userOrgMemberships.role} = 'orgadmin')`,
      ),
    );
  return Number(r?.n ?? 0) === 1;
}

/** Det gamle nivået et tilgangsnivå tilsvarer — `role` holdes i takt til den fjernes. */
export function gammeltNiva(def: Nivadefinisjon): "orgadmin" | "redigering" | "visning" {
  if (def.kontoadmin) return "orgadmin";
  return Object.values(def.moduler).some((t) => t?.nivaa === "redigere") ? "redigering" : "visning";
}
