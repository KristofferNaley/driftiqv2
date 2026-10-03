/**
 * Brukere og tilgangsstyring. Port av v1s `routers/users.py`.
 *
 * ## Tilgangen ligger på MEDLEMSKAPET, ikke på brukeren
 *
 * Én bruker kan være orgadmin i ett borettslag og ha visningstilgang i et annet. Derfor
 * endres nivået på `userOrgMemberships`, og «slett bruker» fra en org fjerner medlemskapet
 * — ikke kontoen. Brukeren kan fortsatt logge inn og se sine andre lag.
 */

import { and, asc, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client";
import { account, twoFactor } from "../db/schema/auth";
import { userOrgMemberships, users } from "../db/schema/users";
import { accessLevels, membershipOverrides } from "../db/schema/tilgang";
import { ikkeFunnet, ugyldig } from "./api";
import type { Aktor } from "./aktor";
import { loggHendelse } from "./hendelser";
// Etikettene bor i en ren fil uten server-importer — se kommentaren der.
import { NIVAER } from "./nivaer";
import {
  FRA_GAMMELT_NIVA,
  standardId,
  type Modultilgang,
  type Tilgangsmodul,
} from "./rettigheter";
import {
  beskrivEndring,
  gammeltNiva,
  krevBrukbartNiva,
  medKontoadminVakt,
  modulerSkjema,
  validerModuler,
  type Moduloppsett,
} from "./tilgangsnivaer";
import { lesNiva, lesUnntak } from "./tilgang";

export { NIVAER, NIVA_ETIKETT, TILGANGSNIVAER } from "./nivaer";

const datoSkjema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ugyldig dato");

/**
 * Tilgangen settes med `tilgangsnivaId` (BL-185). `role` (det gamle nivået) tas fortsatt
 * imot og oversettes til tilsvarende standardnivå, så eldre klienter virker til de er over.
 */
export const inviterInn = z.object({
  name: z.string().trim().min(1, "Navn må fylles ut"),
  email: z.string().trim().toLowerCase().email("Ugyldig e-postadresse"),
  role: z.enum(NIVAER).optional(),
  tilgangsnivaId: z.string().optional(),
  gyldigTil: datoSkjema.nullish(),
  unntak: modulerSkjema.optional(),
  title: z.string().trim().nullish(),
});

export const medlemEndring = z.object({
  role: z.enum(NIVAER).optional(),
  tilgangsnivaId: z.string().optional(),
  /** `null` fjerner sluttdatoen. */
  gyldigTil: datoSkjema.nullish(),
  /**
   * HELE settet med unntak slik det skal være etterpå. Unntak som er lik nivået, lagres
   * ikke. Utelatt = uendret, med ett unntak: bytter brukeren nivå, fjernes unntakene.
   */
  unntak: modulerSkjema.optional(),
  title: z.string().trim().nullish(),
  /**
   * Navnet ligger på KONTOEN, ikke medlemskapet — retter du en skrivefeil her, endres det
   * i alle lag personen sitter i. Det er riktig: et navn er det samme overalt. E-posten kan
   * derimot ikke endres, fordi den er innloggingsnøkkelen.
   */
  name: z.string().trim().min(1, "Navn må fylles ut").optional(),
});

export async function hentBrukere(db: Db, orgId: string) {
  const rader = await db
    .select({ bruker: users, medlemskap: userOrgMemberships, niva: accessLevels })
    .from(userOrgMemberships)
    .innerJoin(users, eq(users.id, userOrgMemberships.userId))
    .leftJoin(accessLevels, eq(accessLevels.id, userOrgMemberships.accessLevelId))
    .where(eq(userOrgMemberships.orgId, orgId))
    .orderBy(asc(users.name));

  const ider = rader.map((r) => r.medlemskap.id);
  const unntakRader = ider.length
    ? await db.select().from(membershipOverrides).where(inArray(membershipOverrides.membershipId, ider))
    : [];

  // Har brukeren satt passord? Er det ikke gjort, står invitasjonen fortsatt ute — og det
  // er noe styret trenger å se, ellers venter de på en som aldri har kommet inn.
  const medPassord = await db
    .select({ userId: account.userId })
    .from(account)
    .where(eq(account.providerId, "credential"));
  const harPassord = new Set(medPassord.map((r) => r.userId));

  return rader.map((r) => ({
    id: r.bruker.id,
    name: r.bruker.name,
    email: r.bruker.email,
    active: r.bruker.active,
    lastLoginAt: r.bruker.lastLoginAt,
    /** Plattformrollen — `superadmin` er DriftIQ-ansatt, ikke kundens administrator. */
    platformRole: r.bruker.role,
    nivaa: r.medlemskap.role,
    /** Tilgangsnivået (BL-185). Uten rad ennå: standardnivået det gamle nivået tilsvarer. */
    tilgangsnivaId: r.medlemskap.accessLevelId ?? standardId(FRA_GAMMELT_NIVA[r.medlemskap.role]!),
    tilgangsnivaNavn: r.niva?.name ?? null,
    gyldigTil: r.medlemskap.validUntil,
    unntak: Object.fromEntries(
      unntakRader
        .filter((u) => u.membershipId === r.medlemskap.id)
        .map((u) => [u.module, { nivaa: u.level, serSensitive: u.seesSensitive }]),
    ) as Moduloppsett,
    erAgent: r.bruker.isAgent,
    title: r.medlemskap.title,
    harSattPassord: harPassord.has(r.bruker.id),
    /** Bekreftet tofaktor. Admin kan nullstille den (mistet telefon), aldri sette den opp. */
    tofaktor: r.bruker.twoFactorEnabled,
  }));
}

/** Navnet til den en handling GJELDER — til hendelsesteksten. Aktøren har sitt eget navn. */
async function navnPaa(db: Db, brukerId: string): Promise<string> {
  const rader = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, brukerId))
    .limit(1);
  return rader[0]?.name ?? "ukjent bruker";
}

/** Nivået en invitasjon eller endring ber om: `tilgangsnivaId`, ellers det gamle `role`. */
function onsketNivaId(data: { tilgangsnivaId?: string; role?: string }): string | undefined {
  if (data.tilgangsnivaId) return data.tilgangsnivaId;
  if (data.role) return standardId(FRA_GAMMELT_NIVA[data.role]!);
  return undefined;
}

/**
 * Lagrer unntakene for et medlemskap: HELE settet, minus de som er lik nivået (de er ikke
 * unntak, og ville blitt stående som «Unntak» i UI-et etter en endring i nivået).
 */
async function skrivUnntak(db: Db, medlemskapId: string, niva: Moduloppsett, unntak: Moduloppsett) {
  validerModuler(unntak);
  await db.delete(membershipOverrides).where(eq(membershipOverrides.membershipId, medlemskapId));
  const lik = (a?: Modultilgang, b?: Modultilgang) =>
    (a?.nivaa ?? "ingen") === (b?.nivaa ?? "ingen") && (a?.serSensitive ?? false) === (b?.serSensitive ?? false);
  const rader = (Object.entries(unntak) as Array<[Tilgangsmodul, Modultilgang]>)
    .filter(([m, t]) => !lik(t, niva[m]))
    .map(([module, t]) => ({ membershipId: medlemskapId, module, level: t.nivaa, seesSensitive: t.serSensitive }));
  if (rader.length > 0) await db.insert(membershipOverrides).values(rader);
}

const datoNorsk = (iso: string | null | undefined) =>
  iso ? iso.split("-").reverse().join(".") : "ingen";

/**
 * Ber Better Auth mynte en engangslenke og sende den.
 *
 * Malen velges av `sendResetPassword` i auth.ts ut fra om kontoen har et passord fra før —
 * en ny bruker får velkomst, en eksisterende får tilbakestilling.
 *
 * Feil svelges: e-post er en SIDEVIRKNING av invitasjonen, ikke selve invitasjonen. Blir
 * brukeren opprettet uten at e-posten går ut, kan admin sende den på nytt — men rulles
 * opprettelsen tilbake fordi Resend var nede, har vi mistet arbeidet i stedet.
 */
export async function sendOppsettEpost(epost: string): Promise<void> {
  try {
    const { auth } = await import("./auth");
    await auth.api.requestPasswordReset({ body: { email: epost } });
  } catch (e) {
    console.error(`[brukere] Kunne ikke sende oppsett-e-post til ${epost}:`, e);
  }
}

/**
 * Inviterer en bruker.
 *
 * Finnes e-posten fra før, får den eksisterende kontoen bare et nytt medlemskap — en person
 * som sitter i to styrer skal ha ÉN konto, ikke to.
 *
 * Nye brukere opprettes UTEN passord og får en engangslenke på e-post der de setter det
 * selv. Ingen andre enn dem kjenner det da — heller ikke den som inviterte, og heller ikke
 * DriftIQ. Samme modell som v1.
 */
export async function inviterBruker(db: Db, orgId: string, data: z.infer<typeof inviterInn>, av: Aktor) {
  const finnes = await db
    .select()
    .from(users)
    .where(eq(users.email, data.email))
    .limit(1);

  let brukerId: string;
  if (finnes[0]) {
    brukerId = finnes[0].id;
    const alt = await db
      .select({ id: userOrgMemberships.id })
      .from(userOrgMemberships)
      .where(and(eq(userOrgMemberships.userId, brukerId), eq(userOrgMemberships.orgId, orgId)))
      .limit(1);
    if (alt.length > 0) throw ugyldig("Brukeren har allerede tilgang til denne organisasjonen");
  } else {
    brukerId = randomUUID();
    await db.insert(users).values({
      id: brukerId,
      name: data.name,
      email: data.email,
      role: "member",
      active: true,
      // Ingen `account`-rad: brukeren har ikke passord ennå og må sette det selv.
      emailVerified: false,
    });
  }

  // Uten noe valgt: Varamedlem — samme som det gamle standardvalget `visning`.
  const niva = await krevBrukbartNiva(db, orgId, onsketNivaId(data) ?? standardId("varamedlem"));
  const def = await lesNiva(db, { accessLevelId: niva.id, role: "visning" });
  const medlemskapId = randomUUID();
  await db.insert(userOrgMemberships).values({
    id: medlemskapId,
    userId: brukerId,
    orgId,
    role: gammeltNiva(def),
    accessLevelId: niva.id,
    validUntil: data.gyldigTil ?? null,
    title: data.title ?? null,
  });
  if (data.unntak) await skrivUnntak(db, medlemskapId, def.moduler, data.unntak);

  const unntakTekst = data.unntak ? beskrivEndring(def.moduler, { ...def.moduler, ...data.unntak }) : "";
  const detaljer = [
    unntakTekst && `unntak: ${unntakTekst}`,
    data.gyldigTil && `gjelder til ${datoNorsk(data.gyldigTil)}`,
  ].filter(Boolean);
  await loggHendelse(db, orgId, av, {
    modul: "org",
    entitet: "bruker",
    entitetId: brukerId,
    hendelse:
      (finnes[0]
        ? `Ga ${data.name} (${data.email}) tilgang med tilgangsnivå «${niva.name}»`
        : `Inviterte ${data.name} (${data.email}) med tilgangsnivå «${niva.name}»`) +
      (detaljer.length ? ` (${detaljer.join("; ")})` : ""),
  });

  // E-posten sendes IKKE herfra. Vi står inne i en transaksjon, og Better Auth slår opp
  // adressen på en annen tilkobling — raden finnes ikke for den ennå. Kallstedet sender via
  // `etterCommit`. Se kommentaren i api.ts.
  return { id: brukerId, nyKonto: !finnes[0] };
}

export async function endreMedlemskap(
  db: Db,
  orgId: string,
  brukerId: string,
  data: z.infer<typeof medlemEndring>,
  /** Den innloggede — sperren mot å endre eget nivå trenger å vite hvem som spør. */
  av: Aktor,
) {
  const rader = await db
    .select()
    .from(userOrgMemberships)
    .where(and(eq(userOrgMemberships.userId, brukerId), eq(userOrgMemberships.orgId, orgId)))
    .limit(1);
  const medlemskap = rader[0];
  if (!medlemskap) throw ikkeFunnet("Bruker i denne organisasjonen");

  const nyNivaId = onsketNivaId(data);
  // Rader uten nivå (fra før oppstarten fylte dem) har standardnivået det gamle nivået
  // tilsvarer. UI-et sender hele skjemaet, også et UENDRET nivå — det er ikke et bytte.
  const naaNivaId = medlemskap.accessLevelId ?? standardId(FRA_GAMMELT_NIVA[medlemskap.role]!);
  const byttNiva = nyNivaId !== undefined && nyNivaId !== naaNivaId;
  const tilgangEndres =
    byttNiva ||
    data.unntak !== undefined ||
    (data.gyldigTil !== undefined && (data.gyldigTil ?? null) !== medlemskap.validUntil);

  // Sin egen tilgang kan ingen endre — en kontoadmin som degraderer seg selv står uten
  // kontosidene i samme øyeblikk, og gjør to admins det samme, er kunden låst ute. En annen
  // kontoadmin må gjøre det; vakten under tar i tillegg den siste.
  if (tilgangEndres && brukerId === av.brukerId) {
    throw ugyldig("Du kan ikke endre din egen tilgang — be en annen kontoadmin gjøre det.");
  }

  return medKontoadminVakt(db, orgId, async () => {
    if (data.name) {
      await db.update(users).set({ name: data.name }).where(eq(users.id, brukerId));
    }

    const medlemsfelter: Partial<typeof medlemskap> = {};
    if (data.title !== undefined) medlemsfelter.title = data.title ?? null;
    if (data.gyldigTil !== undefined) medlemsfelter.validUntil = data.gyldigTil ?? null;

    const fraDef = await lesNiva(db, medlemskap);
    const fraUnntak = await lesUnntak(db, medlemskap.id);
    let tilDef = fraDef;
    let fraNavn = "";
    let tilNavn = "";
    if (byttNiva) {
      const ny = await krevBrukbartNiva(db, orgId, nyNivaId!);
      tilDef = await lesNiva(db, { accessLevelId: ny.id, role: "visning" });
      medlemsfelter.accessLevelId = ny.id;
      medlemsfelter.role = gammeltNiva(tilDef);
      tilNavn = ny.name;
      fraNavn = medlemskap.accessLevelId
        ? (await krevBrukbartNiva(db, orgId, medlemskap.accessLevelId).catch(() => null))?.name ?? "ukjent"
        : "gammelt nivå";
    }

    // Bytte av nivå fjerner unntakene, med mindre kallet sender nye.
    const tilUnntak = data.unntak ?? (byttNiva ? {} : fraUnntak);
    if (data.unntak !== undefined || byttNiva) {
      await skrivUnntak(db, medlemskap.id, tilDef.moduler, tilUnntak);
    }

    let endret = medlemskap;
    if (Object.keys(medlemsfelter).length > 0) {
      const [rad] = await db
        .update(userOrgMemberships)
        .set(medlemsfelter)
        .where(and(eq(userOrgMemberships.userId, brukerId), eq(userOrgMemberships.orgId, orgId)))
        .returning();
      endret = rad ?? medlemskap;
    }

    // Kun tilgangsendringer logges — navn- og tittelretting er vedlikehold, ikke tilgang.
    if (tilgangEndres) {
      const deler: string[] = [];
      if (byttNiva) deler.push(`tilgangsnivå «${fraNavn}» → «${tilNavn}»`);
      const effektiv = (def: typeof fraDef, u: Moduloppsett) => ({ ...def.moduler, ...u });
      const modulEndring = beskrivEndring(effektiv(fraDef, fraUnntak), effektiv(tilDef, tilUnntak));
      if (modulEndring) deler.push(modulEndring);
      if (data.gyldigTil !== undefined && (data.gyldigTil ?? null) !== medlemskap.validUntil) {
        deler.push(`sluttdato ${datoNorsk(medlemskap.validUntil)} → ${datoNorsk(data.gyldigTil)}`);
      }
      if (deler.length > 0) {
        await loggHendelse(db, orgId, av, {
          modul: "org",
          entitet: "bruker",
          entitetId: brukerId,
          hendelse: `Endret tilgang for ${await navnPaa(db, brukerId)}: ${deler.join("; ")}`,
        });
      }
    }
    return endret;
  });
}

/**
 * Fjerner brukerens tilgang til DENNE org-en. Kontoen består — brukeren kan sitte i flere
 * styrer, og en oppsigelse i ett lag skal ikke stenge dem ute av et annet.
 */
export async function fjernFraOrg(db: Db, orgId: string, brukerId: string, av: Aktor) {
  const rader = await db
    .select()
    .from(userOrgMemberships)
    .where(and(eq(userOrgMemberships.userId, brukerId), eq(userOrgMemberships.orgId, orgId)))
    .limit(1);
  const medlemskap = rader[0];
  if (!medlemskap) throw ikkeFunnet("Bruker i denne organisasjonen");

  await medKontoadminVakt(db, orgId, async () => {
    await loggHendelse(db, orgId, av, {
      modul: "org",
      entitet: "bruker",
      entitetId: brukerId,
      hendelse: `Fjernet ${await navnPaa(db, brukerId)} fra organisasjonen`,
    });

    await db
      .delete(userOrgMemberships)
      .where(and(eq(userOrgMemberships.userId, brukerId), eq(userOrgMemberships.orgId, orgId)));
  });
}

/**
 * Nullstiller tofaktor for en ANNEN bruker i org-en — for når telefonen er mistet og
 * backup-kodene med den. Admin kan bare FJERNE sperren, aldri sette den opp: oppsettet
 * krever hemmeligheten på brukerens egen telefon og bekreftes med brukerens eget passord
 * (se Tofaktor-fanen i ProfilModal). Egen tofaktor styres av samme grunn kun derfra —
 * denne veien har ikke passordbeviset, og skal derfor ikke virke på en selv.
 */
export async function resettTofaktor(db: Db, orgId: string, brukerId: string, av: Aktor) {
  if (brukerId === av.brukerId) {
    throw ugyldig("Din egen tofaktor styrer du under Min profil — der bekreftes endringen med passord.");
  }

  // Medlemskapet er tenantsjekken. `two_factor` står i UNNTATT og har ingen RLS, så uten
  // denne kunne en kontoadmin nullstilt tofaktor for en hvilken som helst bruker-id.
  const rader = await db
    .select({ id: userOrgMemberships.id })
    .from(userOrgMemberships)
    .where(and(eq(userOrgMemberships.userId, brukerId), eq(userOrgMemberships.orgId, orgId)))
    .limit(1);
  if (!rader[0]) throw ikkeFunnet("Bruker i denne organisasjonen");

  await db.delete(twoFactor).where(eq(twoFactor.userId, brukerId));
  await db.update(users).set({ twoFactorEnabled: false }).where(eq(users.id, brukerId));

  await loggHendelse(db, orgId, av, {
    modul: "org",
    entitet: "bruker",
    entitetId: brukerId,
    hendelse: `Nullstilte tofaktor for ${await navnPaa(db, brukerId)}`,
  });
}
