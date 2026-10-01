/**
 * Statistikk i plattformpanelet — reglene og typene (BL-182).
 *
 * **Importfri med vilje**, som `idag.ts`: dataene hentes i `lib/statistikk.ts`, reglene er
 * rene funksjoner som både serveren, siden og testene kaller. Grensene for kundehelse og
 * svartid står samlet her som konstanter — ikke spredt i komponenter — så de kan justeres
 * når det finnes ekte kunder å kalibrere mot (åpent punkt i BL-182).
 *
 * Seks prinsipper fra kortet styrer det som står her: én periode og ett demofilter for hele
 * siden, ett spørsmål per fane, navn i stedet for prosent når kundene er få, tomme visninger
 * som forklarer hva som fyller dem, inntekt = avtalt pris, og bare antall, aldri innhold.
 */

// ── Grensene for kundehelse ──────────────────────────────────────────────────────────────
// Mange styrer bruker DriftIQ 1–2 ganger i måneden; grensene er satt etter det (01.10.2026).

/** Ingen i styret har logget inn på så mange dager → varsel. */
export const INNLOGGING_VARSEL_DAGER = 45;
/** Ingen innlogging på så mange dager → «I faresonen» alene, uansett andre varsler. */
export const INNLOGGING_FARE_DAGER = 90;
/** Vinduet aktiviteten sammenlignes over: siste 3 måneder mot de 3 før. */
export const AKTIVITET_VINDU_DAGER = 90;
/** Aktiviteten har falt når siste vindu er under denne andelen av vinduet før. */
export const AKTIVITET_FALL_ANDEL = 0.5;
/** Pilot med onboarding under dette er et varsel. */
export const ONBOARDING_FERDIG = 100;
/** Sparklinjen i helsetabellen viser alltid så mange måneder, uavhengig av perioden. */
export const AKTIVITET_MANEDER = 12;
/** Fornyelser så langt fram vises på Oversikt. */
export const FORNYELSE_MANEDER = 6;
/** «Brukt» om en modul: registrert noe i den siste så mange dager. */
export const BRUKT_DAGER = 30;

// ── Svartid i support ────────────────────────────────────────────────────────────────────

/**
 * Målet er svar samme arbeidsdag. En innmelding etter dette klokkeslettet, eller i helga,
 * har frist neste arbeidsdag (avklart med eier 01.10.2026). Helligdager regnes som
 * arbeidsdager, som i `idag.ts`.
 */
export const SVAR_SENEST_KL = 16;
/** Svartid regnes i arbeidsdager brukt: svar samme (frist)dag = 1. Målet er derfor 1. */
export const SVARTID_MAL = 1;

const SONE = "Europe/Oslo";
const DAG_MS = 24 * 60 * 60 * 1000;

// ── Periode og filter ────────────────────────────────────────────────────────────────────

export const PERIODER = [
  { nokkel: "3m", etikett: "3 mnd" },
  { nokkel: "12m", etikett: "12 mnd" },
  { nokkel: "alt", etikett: "Alt" },
] as const;
export type Periode = (typeof PERIODER)[number]["nokkel"];
export const STANDARD_PERIODE: Periode = "12m";

export function erPeriode(v: string | null | undefined): v is Periode {
  return PERIODER.some((p) => p.nokkel === v);
}

/** Filteret hele siden deler. Demo er AV som standard. */
export type Filter = { periode: Periode; medDemo: boolean };

export const FANER = [
  { nokkel: "oversikt", etikett: "Oversikt", sporsmal: "Vokser forretningen?" },
  { nokkel: "kundehelse", etikett: "Kundehelse", sporsmal: "Hvilke kunder står i fare for å slutte?" },
  { nokkel: "salg", etikett: "Salg", sporsmal: "Hvor faller leadene av?" },
  { nokkel: "produktbruk", etikett: "Produktbruk", sporsmal: "Hvilke moduler brukes faktisk?" },
  { nokkel: "support", etikett: "Support", sporsmal: "Holder vi det vi lover?" },
] as const;
export type Fane = (typeof FANER)[number]["nokkel"];

export function erFane(v: string | null | undefined): v is Fane {
  return FANER.some((f) => f.nokkel === v);
}

// ── Kalender i norsk tid ─────────────────────────────────────────────────────────────────

/** «2026-10» i norsk tid. */
export function osloMnd(d: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: SONE, year: "numeric", month: "2-digit" }).format(d);
}

/** «2026-10-01» i norsk tid. */
export function osloDag(d: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: SONE }).format(d);
}

/** Måneden `n` måneder fra `mnd` («2026-10», -2 → «2026-08»). */
export function flyttMnd(mnd: string, n: number): string {
  const [a, m] = mnd.split("-").map(Number) as [number, number];
  const t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/** Alle måneder fra og med `fra` til og med `til`. */
export function maaneder(fra: string, til: string): string[] {
  const ut: string[] = [];
  for (let m = fra; m <= til; m = flyttMnd(m, 1)) ut.push(m);
  return ut;
}

/**
 * Månedene perioden dekker, til og med inneværende. «Alt» starter ved første måned med
 * data (`forsteMnd`), men viser aldri færre enn tre måneder — én prikk er ingen graf.
 */
export function periodeMaaneder(periode: Periode, naa: Date, forsteMnd: string | null): string[] {
  const denne = osloMnd(naa);
  const fra =
    periode === "3m"
      ? flyttMnd(denne, -2)
      : periode === "12m" || !forsteMnd
        ? flyttMnd(denne, -11)
        : forsteMnd < flyttMnd(denne, -2)
          ? forsteMnd
          : flyttMnd(denne, -2);
  return maaneder(fra, denne);
}

const MND_KORT = ["jan", "feb", "mar", "apr", "mai", "jun", "jul", "aug", "sep", "okt", "nov", "des"];
const MND_LANG = [
  "januar", "februar", "mars", "april", "mai", "juni",
  "juli", "august", "september", "oktober", "november", "desember",
];

/** Aksen: «okt», eller «jan 27» når serien krysser et årsskifte og måneden er januar. */
export function mndKort(mnd: string, medAar = false): string {
  const [a, m] = mnd.split("-") as [string, string];
  const navn = MND_KORT[Number(m) - 1]!;
  return medAar ? `${navn} ${a.slice(2)}` : navn;
}

/** Tooltip og tabell: «oktober 2026». */
export function mndLang(mnd: string): string {
  const [a, m] = mnd.split("-") as [string, string];
  return `${MND_LANG[Number(m) - 1]} ${a}`;
}

// ── Kundehelse ───────────────────────────────────────────────────────────────────────────

export type Kundestatus = "Betalende" | "Pilot" | "Demo" | "Uten avtale";
export type Helse = "God" | "Følg med" | "I faresonen" | "Demo";

export type HelseGrunnlag = {
  demo: boolean;
  status: Kundestatus;
  onboarding: number;
  /** Dager siden siste innlogging fra kundens egne brukere; `null` = aldri. */
  dagerSidenInnlogging: number | null;
  /** Dager siden kunden ble opprettet — brukes når ingen har logget inn ennå. */
  dagerSidenOpprettet: number;
  /** Registreringer siste `AKTIVITET_VINDU_DAGER` og vinduet før. */
  registreringerSiste: number;
  registreringerForrige: number;
};

export type HelseVurdering = { helse: Helse; varsler: string[] };

const dagerTekst = (n: number) => `${n} ${n === 1 ? "dag" : "dager"}`;

/**
 * Helsereglene fra BL-182. Varslene står i klartekst — de er kolonnen «Hvorfor».
 *
 * - Lite innlogging: ingen i styret har logget inn på `INNLOGGING_VARSEL_DAGER`. Har ingen
 *   logget inn ennå, regnes dagene fra kunden ble opprettet — en ny kunde er ikke i fare.
 * - Fallende aktivitet: siste vindu under `AKTIVITET_FALL_ANDEL` av vinduet før. Uten
 *   registreringer i vinduet før finnes det ingenting å falle fra.
 * - Onboarding står stille: pilot med onboarding under 100 %.
 *
 * God = ingen varsler, Følg med = ett, I faresonen = to eller flere, ELLER ingen innlogging
 * på `INNLOGGING_FARE_DAGER`. Demokunder får ikke helse.
 */
export function vurderHelse(k: HelseGrunnlag): HelseVurdering {
  if (k.demo) return { helse: "Demo", varsler: [] };

  const varsler: string[] = [];
  const stille = k.dagerSidenInnlogging ?? k.dagerSidenOpprettet;
  if (stille >= INNLOGGING_VARSEL_DAGER) {
    varsler.push(
      k.dagerSidenInnlogging === null
        ? `Ingen i styret har logget inn ennå (kunde i ${dagerTekst(stille)})`
        : `Ingen i styret har logget inn på ${dagerTekst(stille)}`,
    );
  }
  if (
    k.registreringerForrige > 0 &&
    k.registreringerSiste < k.registreringerForrige * AKTIVITET_FALL_ANDEL
  ) {
    varsler.push(
      `Registreringene falt fra ${k.registreringerForrige} til ${k.registreringerSiste} (siste 3 måneder mot de 3 før)`,
    );
  }
  if (k.status === "Pilot" && k.onboarding < ONBOARDING_FERDIG) {
    varsler.push(`Pilot med onboarding på ${k.onboarding} %`);
  }

  const helse: Helse =
    varsler.length >= 2 || stille >= INNLOGGING_FARE_DAGER
      ? "I faresonen"
      : varsler.length === 1
        ? "Følg med"
        : "God";
  return { helse, varsler };
}

/** Sorteringsrang: de som trenger deg først. */
export const HELSE_RANG: Record<Helse, number> = { "I faresonen": 0, "Følg med": 1, God: 2, Demo: 3 };

/** Merket i panelet: grønn, gul og rød er forbeholdt status. */
export const HELSE_MERKE: Record<Helse, "ok" | "warn" | "danger" | "muted"> = {
  God: "ok",
  "Følg med": "warn",
  "I faresonen": "danger",
  Demo: "muted",
};

// ── Svartid ──────────────────────────────────────────────────────────────────────────────

function osloTime(d: Date): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: SONE, hour: "2-digit", hourCycle: "h23" }).format(d),
  );
}

const erHelg = (iso: string) => {
  const u = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return u === 0 || u === 6;
};

const nesteDag = (iso: string) =>
  new Date(new Date(`${iso}T12:00:00Z`).getTime() + DAG_MS).toISOString().slice(0, 10);

/** Dagen svaret skulle vært gitt: samme arbeidsdag før kl. 16, ellers neste arbeidsdag. */
export function svarfrist(innmeldt: Date): string {
  let dag = osloDag(innmeldt);
  if (erHelg(dag) || osloTime(innmeldt) >= SVAR_SENEST_KL) dag = nesteDag(dag);
  while (erHelg(dag)) dag = nesteDag(dag);
  return dag;
}

/**
 * Svartid i arbeidsdager brukt: svar på fristdagen (eller før) = 1, neste arbeidsdag = 2.
 * Med det målet blir «innenfor» enkelt: svartid ≤ `SVARTID_MAL`.
 */
export function svartidArbeidsdager(innmeldt: Date, svart: Date): number {
  const frist = svarfrist(innmeldt);
  const svarDag = osloDag(svart);
  let n = 1;
  for (let d = frist; d < svarDag; ) {
    d = nesteDag(d);
    if (!erHelg(d)) n++;
  }
  return n;
}

// ── Små hjelpere ─────────────────────────────────────────────────────────────────────────

export function median(tall: readonly number[]): number | null {
  if (tall.length === 0) return null;
  const s = [...tall].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export const heleDager = (fra: Date, til: Date) => Math.floor((til.getTime() - fra.getTime()) / DAG_MS);

// ── Svarformene fra API-et (én per fane) ─────────────────────────────────────────────────

export type KundeRad = {
  id: string;
  navn: string;
  status: Kundestatus;
  helse: Helse;
  varsler: string[];
  andeler: number | null;
  /** Avtalt årssum etter rabatt; `null` = ingen avtale. */
  arssum: number | null;
  onboarding: number;
  /** ISO-tidspunkt for siste innlogging fra kundens egne brukere. */
  sistAktiv: string | null;
  /** Registreringer per måned, `AKTIVITET_MANEDER` måneder, eldste først. */
  aktivitet: Array<{ mnd: string; n: number }>;
};

export type Oversikt = {
  maaneder: string[];
  inntektNaa: number;
  inntektVedStart: number;
  /** Avtalt årssum ved utgangen av hver måned (inneværende: i dag). */
  inntektPerMnd: number[];
  betalende: string[];
  pilot: string[];
  demo: string[];
  andeler: number;
  andelerBetalende: number;
  arssumBetalende: number;
  oppfolging: Array<{ navn: string; helse: Helse }>;
  fornyelser: Array<{ id: string; navn: string; dato: string; arssum: number | null; helse: Helse }>;
};

export type Kundehelse = { kunder: KundeRad[] };

export type Salg = {
  /** Leads registrert i perioden — kohorten trakten teller. */
  antall: number;
  trakt: Array<{ trinn: string; etikett: string; n: number }>;
  /** Median dager per overgang; `null` = ingen leads har gått den overgangen. */
  tidITrinn: Array<{ fra: string; til: string; medianDager: number | null; antall: number }>;
  kilder: Array<{ nokkel: string | null; etikett: string; leads: number; kunder: number }>;
  avslag: Array<{ nokkel: string | null; etikett: string; n: number }>;
};

export type Produktbruk = {
  /** Kunder i utvalget (aktive). Nevneren for modulsøylene. */
  kunder: number;
  moduler: Array<{ nokkel: string; etikett: string; pa: number; brukt: number; ubrukt: string[] }>;
  maaneder: string[];
  registreringerPerMnd: number[];
  ai: { sporsmal: number; tokens: number; kunderMedModul: number };
};

export type Support = {
  maaneder: string[];
  innmeldinger: number;
  apne: number;
  eldsteApneDager: number | null;
  /** Snitt svartid i arbeidsdager for besvarte saker i perioden; `null` = ingen besvart. */
  snittSvartid: number | null;
  besvarte: number;
  betalende: number;
  svartidPerMnd: Array<{ mnd: string; snitt: number | null; antall: number }>;
  apneSaker: Array<{
    id: string;
    nummer: number | null;
    type: string;
    modul: string | null;
    kunde: string;
    beskrivelse: string;
    dager: number;
  }>;
};
