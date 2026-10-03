/**
 * Rettighetskartet (BL-185). **Ingen importer** — med vilje: Brukere-modalen viser hva et
 * nivå gir i klartekst, og menyen skjuler moduler uten tilgang. Begge er klientkode.
 *
 * ## To lag
 *
 * - **Rettighet** — én handling i koden, `domene.handling` (`oppgaver.kvitter_manuelt`). Hver
 *   API-rute oppgir nøyaktig én, som første argument til `orgRute`. Brukeren ser dem aldri.
 * - **Nivå per modul** — Ingen, Lese eller Redigere. Det er det eneste styret velger. Et
 *   **tilgangsnivå** (Styremedlem, Vaktmester, lagets egne) er et navngitt sett av dem.
 *
 * Styret ser altså tre valg per modul, koden ser rettighetene. Skal noe styres finere senere,
 * legges det til som en ny rettighet her — ikke som en bryter per rute i grensesnittet.
 *
 * ## Krav
 *
 * - `medlem`: alle med gyldig medlemskap (egen profil, dashbordet, søket).
 * - `lese` / `redigere`: minst det nivået i rettighetens modul.
 * - `kontoadmin`: bare tilgangsnivået Kontoadmin. Gjelder administrasjonsmodulene, men også
 *   enkelthandlinger INNE i driftsmoduler som krevde Kontoadmin før BL-185 (godkjenne
 *   fakturaer, budsjett, skjermoppsett, integrasjoner). Ellers ville migreringen gitt
 *   Styremedlem mer enn Redigering hadde.
 */

// ---------------------------------------------------------------------------------------
// Moduler
// ---------------------------------------------------------------------------------------

/**
 * Modulene tilgang settes på. Verdiene er modulnøklene fra `moduler.ts` der de finnes (så
 * aktiveringsgaten og tilgangen bruker samme nøkkel), pluss de to administrasjonsflatene som
 * ikke er moduler der: Innstillinger og Fakturering. Rekkefølgen er menyens.
 *
 * Speiles av Postgres-enumen `tilgangsmodulenum` — ny modul er en oppføring her OG
 * `ALTER TYPE … ADD VALUE` i en migrasjon. `tests/rettigheter.test.ts` fanger drift.
 */
export const TILGANGSMODULER = [
  "tasks",
  "avvik",
  "driftslogg",
  "ai_radgiver",
  "oppslagstavle",
  "arshjul",
  "vedlikehold",
  "internkontroll",
  "rutiner",
  "kontrakter",
  "dokumentarkiv",
  "parkering",
  "okonomi",
  "leverandorer",
  "brukere",
  "innstillinger",
  "fakturering",
] as const;

export type Tilgangsmodul = (typeof TILGANGSMODULER)[number];

/** Følger bare Kontoadmin. Kan ikke settes i egne nivåer eller som unntak. */
export const ADMINMODULER: ReadonlySet<Tilgangsmodul> = new Set([
  "brukere",
  "innstillinger",
  "fakturering",
]);

export const DRIFTSMODULER: readonly Tilgangsmodul[] = TILGANGSMODULER.filter(
  (m) => !ADMINMODULER.has(m),
);

/** Moduler der en sak kan merkes sensitiv, og «Ser sensitive» derfor finnes. */
export const SENSITIVE_MODULER: ReadonlySet<Tilgangsmodul> = new Set([
  "avvik",
  "driftslogg",
  "internkontroll",
  "kontrakter",
  "dokumentarkiv",
  "okonomi",
]);

export const MODUL_ETIKETT: Readonly<Record<Tilgangsmodul, string>> = {
  tasks: "Oppgaver",
  avvik: "Avvik",
  driftslogg: "Driftslogg",
  ai_radgiver: "AI-rådgiver",
  oppslagstavle: "Oppslagstavle",
  arshjul: "Årshjul",
  vedlikehold: "Vedlikehold",
  internkontroll: "Internkontroll",
  rutiner: "Rutiner",
  kontrakter: "Kontrakter",
  dokumentarkiv: "Dokumentarkiv",
  parkering: "Parkering",
  okonomi: "Økonomi",
  leverandorer: "Leverandører",
  brukere: "Brukere",
  innstillinger: "Innstillinger",
  fakturering: "Fakturering",
};

// ---------------------------------------------------------------------------------------
// Nivå per modul
// ---------------------------------------------------------------------------------------

/** Speiles av Postgres-enumen `modulnivaenum`. */
export const MODULNIVAER = ["ingen", "lese", "redigere"] as const;
export type Modulnivaa = (typeof MODULNIVAER)[number];

export const MODULNIVA_ETIKETT: Readonly<Record<Modulnivaa, string>> = {
  ingen: "Ingen",
  lese: "Lese",
  redigere: "Redigere",
};

const RANG: Readonly<Record<Modulnivaa, number>> = { ingen: 0, lese: 1, redigere: 2 };

export function minst(har: Modulnivaa, krav: Modulnivaa): boolean {
  return RANG[har] >= RANG[krav];
}

export type Modultilgang = { nivaa: Modulnivaa; serSensitive: boolean };

// ---------------------------------------------------------------------------------------
// Rettighetene
// ---------------------------------------------------------------------------------------

export type Krav = "medlem" | "lese" | "redigere" | "kontoadmin";

export type Rettighetsdef = {
  /** `null` bare for krav `medlem` — det som ikke hører til noen modul. */
  modul: Tilgangsmodul | null;
  krav: Krav;
  /** Klartekst til Brukere-modalen («Kvittere ut med QR»). Aldri nøkkelen. */
  etikett: string;
  /** Krever i tillegg «Ser sensitive» i modulen (å merke en sak sensitiv). */
  sensitiv?: true;
};

/**
 * Hele kartet. Rekkefølgen per modul er den modalen viser.
 *
 * `satisfies` i stedet for en typeannotasjon: nøklene blir en literal-union (`Rettighet`), så
 * `orgRute("oppgaver.endr", …)` er en kompileringsfeil og ikke en åpen rute.
 */
export const RETTIGHETER = {
  // --- Felles: alle med medlemskap ------------------------------------------------------
  "org.se": { modul: null, krav: "medlem", etikett: "Se laget, dashbordet og søk" },
  "org.egne": {
    modul: null,
    krav: "medlem",
    etikett: "Egne varsler, dashbordoppsett og feilmeldinger",
  },

  // --- Oppgaver -------------------------------------------------------------------------
  "oppgaver.se": { modul: "tasks", krav: "lese", etikett: "Se oppgaver" },
  // QR-kvitteringen er anonym (tokenet er tilgangen, se lib/qr.ts) og har derfor ingen rute
  // her. Rettigheten styrer det appen viser: QR-ark og «Kvitter med QR».
  "oppgaver.kvitter": { modul: "tasks", krav: "lese", etikett: "Kvittere ut med QR" },
  "oppgaver.endre": { modul: "tasks", krav: "redigere", etikett: "Opprette og endre" },
  "oppgaver.kvitter_manuelt": {
    modul: "tasks",
    krav: "redigere",
    etikett: "Kvittere manuelt uten QR",
  },
  "oppgaver.slett": { modul: "tasks", krav: "redigere", etikett: "Slette" },

  // --- Avvik ----------------------------------------------------------------------------
  "avvik.se": { modul: "avvik", krav: "lese", etikett: "Se avvik" },
  "avvik.meld": { modul: "avvik", krav: "lese", etikett: "Melde avvik" },
  "avvik.journal": { modul: "avvik", krav: "redigere", etikett: "Skrive i journalen" },
  "avvik.behandle": { modul: "avvik", krav: "redigere", etikett: "Vurdere, tildele og lukke" },
  "avvik.sensitiv_merk": {
    modul: "avvik",
    krav: "redigere",
    etikett: "Merke sak sensitiv",
    sensitiv: true,
  },

  // --- Driftslogg -----------------------------------------------------------------------
  "driftslogg.se": { modul: "driftslogg", krav: "lese", etikett: "Se driftslogg" },
  "driftslogg.skriv": { modul: "driftslogg", krav: "redigere", etikett: "Føre logg manuelt" },

  // --- AI-rådgiver ----------------------------------------------------------------------
  "driftslogg.sensitiv_merk": {
    modul: "driftslogg",
    krav: "redigere",
    etikett: "Merke logglinje sensitiv",
    sensitiv: true,
  },
  "ai.se": { modul: "ai_radgiver", krav: "lese", etikett: "Spørre rådgiveren" },
  "ai.forbruk": { modul: "ai_radgiver", krav: "kontoadmin", etikett: "Se forbruket (Kontoadmin)" },

  // --- Oppslagstavle --------------------------------------------------------------------
  "oppslagstavle.se": { modul: "oppslagstavle", krav: "lese", etikett: "Se oppslagstavla" },
  "oppslagstavle.endre": {
    modul: "oppslagstavle",
    krav: "redigere",
    etikett: "Lage og endre oppslag",
  },
  "oppslagstavle.administrer": {
    modul: "oppslagstavle",
    krav: "kontoadmin",
    etikett: "Skjermer, kontakter og utseende (Kontoadmin)",
  },

  // --- Årshjul, Vedlikehold, Rutiner, Kontrakter, Dokumentarkiv -------------------------
  "arshjul.se": { modul: "arshjul", krav: "lese", etikett: "Se årshjulet" },
  "arshjul.endre": { modul: "arshjul", krav: "redigere", etikett: "Opprette, endre og slette" },
  "vedlikehold.se": { modul: "vedlikehold", krav: "lese", etikett: "Se vedlikeholdsplanen" },
  "vedlikehold.endre": {
    modul: "vedlikehold",
    krav: "redigere",
    etikett: "Opprette, endre og slette",
  },
  "rutiner.se": { modul: "rutiner", krav: "lese", etikett: "Se rutiner" },
  "rutiner.endre": {
    modul: "rutiner",
    krav: "redigere",
    etikett: "Skrive, publisere og gjennomgå",
  },
  "kontrakter.se": { modul: "kontrakter", krav: "lese", etikett: "Se kontrakter og filer" },
  "kontrakter.endre": {
    modul: "kontrakter",
    krav: "redigere",
    etikett: "Opprette, endre, arkivere og slette",
  },
  "kontrakter.sensitiv_merk": {
    modul: "kontrakter",
    krav: "redigere",
    etikett: "Merke kontrakt sensitiv",
    sensitiv: true,
  },
  "dokumentarkiv.se": { modul: "dokumentarkiv", krav: "lese", etikett: "Se og laste ned" },
  "dokumentarkiv.endre": {
    modul: "dokumentarkiv",
    krav: "redigere",
    etikett: "Laste opp, endre og slette",
  },

  // --- Internkontroll -------------------------------------------------------------------
  "dokumentarkiv.sensitiv_merk": {
    modul: "dokumentarkiv",
    krav: "redigere",
    etikett: "Merke dokument sensitivt",
    sensitiv: true,
  },
  "internkontroll.se": { modul: "internkontroll", krav: "lese", etikett: "Se internkontrollen" },
  // Signering av HMS-mål krevde bare lesing før BL-185: styret signerer, også varamedlemmer.
  "internkontroll.signer": {
    modul: "internkontroll",
    krav: "lese",
    etikett: "Signere HMS-mål",
  },
  "internkontroll.endre": {
    modul: "internkontroll",
    krav: "redigere",
    etikett: "Risiko, vernerunder, mål og evalueringer",
  },

  // --- Parkering ------------------------------------------------------------------------
  "internkontroll.sensitiv_merk": {
    modul: "internkontroll",
    krav: "redigere",
    etikett: "Merke risiko, vernerunde eller evaluering sensitiv",
    sensitiv: true,
  },
  "parkering.se": { modul: "parkering", krav: "lese", etikett: "Se plasser, leie og lading" },
  "parkering.endre": {
    modul: "parkering",
    krav: "redigere",
    etikett: "Tildele plasser og føre venteliste",
  },
  "parkering.administrer": {
    modul: "parkering",
    krav: "kontoadmin",
    etikett: "Ladeanlegg og prisplaner (Kontoadmin)",
  },

  // --- Økonomi --------------------------------------------------------------------------
  "okonomi.se": { modul: "okonomi", krav: "lese", etikett: "Se budsjett, fakturaer og eiere" },
  "okonomi.endre": {
    modul: "okonomi",
    krav: "redigere",
    etikett: "Registrere fakturaer og merke betalt",
  },
  "okonomi.administrer": {
    modul: "okonomi",
    krav: "kontoadmin",
    etikett: "Godkjenne, budsjett, eiere og regnskap (Kontoadmin)",
  },

  // --- Leverandører ---------------------------------------------------------------------
  "okonomi.sensitiv_merk": {
    modul: "okonomi",
    krav: "redigere",
    etikett: "Merke faktura sensitiv",
    sensitiv: true,
  },
  "leverandorer.se": { modul: "leverandorer", krav: "lese", etikett: "Se leverandører" },
  "leverandorer.endre": {
    modul: "leverandorer",
    krav: "redigere",
    etikett: "Opprette, endre og sende QR-info",
  },
  "leverandorer.administrer": {
    modul: "leverandorer",
    krav: "kontoadmin",
    etikett: "Koble til digitale nøkler (Kontoadmin)",
  },

  // --- Administrasjon -------------------------------------------------------------------
  "brukere.endre": {
    modul: "brukere",
    krav: "kontoadmin",
    etikett: "Invitere, endre og fjerne brukere",
  },
  "innstillinger.se": {
    modul: "innstillinger",
    krav: "kontoadmin",
    etikett: "Hendelseslogg, eksport og webhooks",
  },
  "innstillinger.endre": {
    modul: "innstillinger",
    krav: "kontoadmin",
    etikett: "Laget, enheter, banner og webhooks",
  },
} as const satisfies Record<string, Rettighetsdef>;

export type Rettighet = keyof typeof RETTIGHETER;

export function erRettighet(nokkel: string): nokkel is Rettighet {
  return Object.prototype.hasOwnProperty.call(RETTIGHETER, nokkel);
}

/** Rettighetene i én modul, i visningsrekkefølge. */
export function rettigheterFor(modul: Tilgangsmodul): Array<{ nokkel: Rettighet } & Rettighetsdef> {
  return (Object.entries(RETTIGHETER) as Array<[Rettighet, Rettighetsdef]>)
    .filter(([, d]) => d.modul === modul)
    .map(([nokkel, d]) => ({ nokkel, ...d }));
}

// ---------------------------------------------------------------------------------------
// Standardnivåene
// ---------------------------------------------------------------------------------------

export type Nivadefinisjon = {
  /** True bare for Kontoadmin. Det er DETTE som gir administrasjonsmodulene. */
  kontoadmin: boolean;
  moduler: Partial<Record<Tilgangsmodul, Modultilgang>>;
};

function alle(nivaa: Modulnivaa, sensitive: boolean): Nivadefinisjon["moduler"] {
  return Object.fromEntries(
    DRIFTSMODULER.map((m) => [m, { nivaa, serSensitive: sensitive && SENSITIVE_MODULER.has(m) }]),
  );
}

function bare(
  oppsett: Partial<Record<Tilgangsmodul, Modulnivaa>>,
  sensitive: Tilgangsmodul[] = [],
): Nivadefinisjon["moduler"] {
  return Object.fromEntries(
    Object.entries(oppsett).map(([m, nivaa]) => [
      m,
      { nivaa, serSensitive: sensitive.includes(m as Tilgangsmodul) },
    ]),
  );
}

/**
 * Standardnivåene fra DriftIQ. Seedes i `tilgangsniva` med `org_id` NULL og stabile id-er
 * (`std-<nøkkel>`), slik at en ny utgave av lista bare oppdaterer radene. Kan ikke endres
 * eller slettes av kunden — bare kopieres til et eget nivå.
 */
export const STANDARDNIVAER = [
  {
    nokkel: "kontoadmin",
    navn: "Kontoadmin",
    beskrivelse: "Alt, inkludert brukere, innstillinger og fakturering",
    def: { kontoadmin: true, moduler: alle("redigere", true) },
  },
  {
    nokkel: "styremedlem",
    navn: "Styremedlem",
    beskrivelse: "Redigere alle driftsmoduler. Ikke administrasjon",
    def: { kontoadmin: false, moduler: alle("redigere", true) },
  },
  {
    nokkel: "varamedlem",
    navn: "Varamedlem",
    beskrivelse: "Lese alt i drift. Kan melde avvik",
    def: { kontoadmin: false, moduler: alle("lese", false) },
  },
  {
    nokkel: "vaktmester",
    navn: "Vaktmester",
    beskrivelse: "Oppgaver, avvik, driftslogg og vedlikehold",
    def: {
      kontoadmin: false,
      moduler: bare({
        tasks: "redigere",
        avvik: "redigere",
        driftslogg: "redigere",
        vedlikehold: "redigere",
        rutiner: "lese",
        arshjul: "lese",
        leverandorer: "lese",
      }),
    },
  },
  {
    nokkel: "forretningsforer",
    navn: "Forretningsfører",
    beskrivelse: "Lese avtaler, økonomi og dokumenter",
    def: {
      kontoadmin: false,
      moduler: bare(
        {
          kontrakter: "lese",
          dokumentarkiv: "lese",
          leverandorer: "lese",
          okonomi: "lese",
          avvik: "lese",
          driftslogg: "lese",
        },
        ["okonomi"],
      ),
    },
  },
  {
    nokkel: "revisor",
    navn: "Revisor",
    beskrivelse: "Lese økonomi og dokumenter. Bør ha sluttdato",
    def: {
      kontoadmin: false,
      moduler: bare({ okonomi: "lese", dokumentarkiv: "lese", kontrakter: "lese" }, ["okonomi"]),
    },
  },
] as const satisfies ReadonlyArray<{
  nokkel: string;
  navn: string;
  beskrivelse: string;
  def: Nivadefinisjon;
}>;

export type Standardnokkel = (typeof STANDARDNIVAER)[number]["nokkel"];

export const standardId = (nokkel: Standardnokkel) => `std-${nokkel}`;
export const KONTOADMIN_ID = standardId("kontoadmin");

/** Migreringen fra de tre gamle nivåene (BL-185 steg 4). */
export const FRA_GAMMELT_NIVA: Readonly<Record<string, Standardnokkel>> = {
  orgadmin: "kontoadmin",
  redigering: "styremedlem",
  visning: "varamedlem",
};

/** Tittelen styrer ingenting, men foreslår et nivå. */
export const TITTEL_FORSLAG: Readonly<Record<string, Standardnokkel>> = {
  Styreleder: "kontoadmin",
  Styremedlem: "styremedlem",
  Varamedlem: "varamedlem",
  Vaktmester: "vaktmester",
  Forretningsfører: "forretningsforer",
  Revisor: "revisor",
};

// ---------------------------------------------------------------------------------------
// Effektiv tilgang
// ---------------------------------------------------------------------------------------

/**
 * Plattformadmin i support-modus ser IKKE sensitive saker. Åpent spørsmål i BL-185 — endres
 * bare etter avklaring, og da her, ett sted (RLS-funksjonen leser samme regel, se
 * `src/db/rls/tilgang.ts`).
 */
export const SUPPORT_SER_SENSITIVE = false;

export type EffektivTilgang = {
  kontoadmin: boolean;
  moduler: Record<Tilgangsmodul, Modultilgang>;
};

const INGEN: Modultilgang = { nivaa: "ingen", serSensitive: false };

/**
 * Regner ut hva én bruker faktisk har: tilgangsnivå, så unntak, så sluttdato.
 *
 * - Unntak på administrasjonsmodulene ignoreres — de følger bare Kontoadmin.
 * - «Ser sensitive» uten minst Lese, eller i en modul uten sensitive saker, er ingenting.
 * - Etter sluttdatoen (`gyldigTil` < `iDag`) er svaret `null`: ingen tilgang i det hele tatt.
 *   Datoen er siste gyldige dag, inklusiv.
 */
export function beregnTilgang(opts: {
  niva: Nivadefinisjon;
  unntak?: Partial<Record<Tilgangsmodul, Modultilgang>>;
  gyldigTil?: string | null;
  iDag: string;
}): EffektivTilgang | null {
  if (opts.gyldigTil && opts.gyldigTil < opts.iDag) return null;

  const moduler = {} as Record<Tilgangsmodul, Modultilgang>;
  for (const m of TILGANGSMODULER) {
    let t: Modultilgang;
    if (ADMINMODULER.has(m)) {
      t = opts.niva.kontoadmin ? { nivaa: "redigere", serSensitive: false } : INGEN;
    } else {
      t = opts.unntak?.[m] ?? opts.niva.moduler[m] ?? INGEN;
    }
    const serSensitive = t.serSensitive && t.nivaa !== "ingen" && SENSITIVE_MODULER.has(m);
    moduler[m] = { nivaa: t.nivaa, serSensitive };
  }
  return { kontoadmin: opts.niva.kontoadmin, moduler };
}

/** Plattformadmin med aktiv support-sesjon: alt, unntatt sensitive saker. */
export function supportTilgang(): EffektivTilgang {
  const moduler = {} as Record<Tilgangsmodul, Modultilgang>;
  for (const m of TILGANGSMODULER) {
    moduler[m] = {
      nivaa: "redigere",
      serSensitive: SUPPORT_SER_SENSITIVE && SENSITIVE_MODULER.has(m),
    };
  }
  return { kontoadmin: true, moduler };
}

/**
 * Gir tilgangen rettigheten? `sak` er saken handlingen gjelder: er den sensitiv, kreves også
 * «Ser sensitive» i modulen.
 */
export function tillater(
  tilgang: EffektivTilgang,
  nokkel: Rettighet,
  sak?: { sensitiv?: boolean | null },
): boolean {
  const d: Rettighetsdef = RETTIGHETER[nokkel];
  if (d.krav === "medlem" || d.modul === null) return true;
  if (d.krav === "kontoadmin") return tilgang.kontoadmin;

  const t = tilgang.moduler[d.modul];
  if (!minst(t.nivaa, d.krav)) return false;
  if ((d.sensitiv || sak?.sensitiv) && !t.serSensitive) return false;
  return true;
}

/** Alle rettighetene tilgangen gir — det klienten får i `/api/meg` for å skjule knapper. */
export function rettigheterI(tilgang: EffektivTilgang): Rettighet[] {
  return (Object.keys(RETTIGHETER) as Rettighet[]).filter((n) => tillater(tilgang, n));
}

/** «Ser N av M moduler, redigerer N.» Administrasjonen telles ikke — den er ikke valgbar. */
export function oppsummer(tilgang: EffektivTilgang) {
  const drift = DRIFTSMODULER.map((m) => ({ m, t: tilgang.moduler[m] }));
  return {
    ser: drift.filter((x) => x.t.nivaa !== "ingen").length,
    redigerer: drift.filter((x) => x.t.nivaa === "redigere").length,
    av: drift.length,
    sensitive: drift.filter((x) => x.t.serSensitive).map((x) => x.m),
  };
}
