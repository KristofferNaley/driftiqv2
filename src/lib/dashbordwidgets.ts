/**
 * Widgetene på dashbordet — nøkkel, navn, størrelse og hvilken modul de hører til.
 *
 * **Ingen importer.** Både dashbordsiden (klient) og valideringen ved lagring (server) leser
 * denne lista. Hentet siden den fra et sted som rørte databasen, ville hele det laget havnet
 * i nettleserbundelen. Femte fil i dette mønsteret — se `nivaer.ts`.
 *
 * At server og klient deler lista er selve poenget: en widget som finnes i UI-et, men ikke i
 * hvitelista, ville blitt lagret og så stille forsvunnet ved neste innlasting.
 */

/**
 * Bredde som andel av firekolonners rutenett: `smal` = 1 av 4, `halv` = 2 av 4, `full` = 4 av 4.
 * På smale skjermer har rutenettet to kolonner, så `halv` og `full` blir like der — derfor
 * velges bredde bare på PC.
 */
export const BREDDER = ["smal", "halv", "full"] as const;
export type Bredde = (typeof BREDDER)[number];
export const BREDDE_ETIKETT: Record<Bredde, string> = { smal: "Smal", halv: "Halv", full: "Full" };

/** Størrelsene fra før BL-184 (`s`/`m`/`l`, i v1 `size`). Lagrede oppsett har dem fortsatt. */
const GAMLE_BREDDER: Record<string, Bredde> = { s: "smal", m: "halv", l: "full" };

export type Korttype = "tall" | "liste";
export const KORTTYPE_ETIKETT: Record<Korttype, string> = { tall: "Tall", liste: "Liste" };

export type Widgetdef = {
  nokkel: string;
  navn: string;
  gruppe: string;
  beskrivelse: string;
  /** Standardbredde når kortet ikke har noen lagret. */
  bredde: Bredde;
  /** Vises i tilpasningspanelet, så to kort med samme navn («Åpne avvik») kan skilles. */
  type: Korttype;
  /**
   * Modulen widgeten krever. Er den av for kunden, vises widgeten verken på dashbordet eller
   * i tilpasningspanelet — en forside som tilbyr Parkering til et lag uten parkering er støy.
   */
  modul?: string;
};

export const WIDGETDEFS: readonly Widgetdef[] = [
  { nokkel: "kpi_oppgaver", navn: "Aktive oppgaver", gruppe: "Nøkkeltall", beskrivelse: "Antall oppgaver totalt.", bredde: "smal", type: "tall", modul: "tasks" },
  { nokkel: "kpi_ajour", navn: "À jour", gruppe: "Nøkkeltall", beskrivelse: "Oppgaver utført i tide.", bredde: "smal", type: "tall", modul: "tasks" },
  { nokkel: "kpi_forsinket", navn: "Forsinket", gruppe: "Nøkkeltall", beskrivelse: "Oppgaver over frist.", bredde: "smal", type: "tall", modul: "tasks" },
  { nokkel: "kpi_avvik", navn: "Åpne avvik", gruppe: "Nøkkeltall", beskrivelse: "Avvik som ikke er lukket.", bredde: "smal", type: "tall", modul: "avvik" },

  { nokkel: "oppfolging", navn: "Krever oppfølging", gruppe: "Anbefalt", beskrivelse: "Det som haster, samlet ett sted.", bredde: "halv", type: "liste" },
  { nokkel: "frister", navn: "Kommende frister", gruppe: "Anbefalt", beskrivelse: "Oppgaver, kontrakter og årshjul på én tidslinje.", bredde: "halv", type: "liste" },

  { nokkel: "oppgaver", navn: "Oppgaver", gruppe: "Oppgaver", beskrivelse: "De nærmeste forfallene.", bredde: "halv", type: "liste", modul: "tasks" },
  { nokkel: "avvik", navn: "Åpne avvik", gruppe: "Avvik", beskrivelse: "Avvik som ikke er lukket.", bredde: "smal", type: "liste", modul: "avvik" },
  { nokkel: "kontrakter", navn: "Kontrakter som utløper", gruppe: "Kontrakter", beskrivelse: "Avtaler som nærmer seg sluttdato.", bredde: "smal", type: "liste", modul: "kontrakter" },
  { nokkel: "tilstand", navn: "Tilstandsgrad (TG)", gruppe: "Vedlikehold", beskrivelse: "Anlegg fordelt på tilstand.", bredde: "smal", type: "liste", modul: "vedlikehold" },
  { nokkel: "parkering", navn: "Parkering", gruppe: "Parkering", beskrivelse: "Ledige og utleide plasser.", bredde: "smal", type: "liste", modul: "parkering" },
  { nokkel: "rutiner", navn: "Rutiner å revidere", gruppe: "Rutiner", beskrivelse: "Rutiner som ikke er gjennomgått på lenge.", bredde: "smal", type: "liste", modul: "rutiner" },
  { nokkel: "aktivitet", navn: "Siste aktivitet", gruppe: "Driftslogg", beskrivelse: "De siste innførslene i driftsloggen.", bredde: "smal", type: "liste", modul: "driftslogg" },
  { nokkel: "okonomi", navn: "Økonomi", gruppe: "Økonomi", beskrivelse: "Fakturaer til godkjenning, forfalte og felleskostnader per måned.", bredde: "smal", type: "liste", modul: "okonomi" },
  { nokkel: "smatall", navn: "Småtall", gruppe: "Verktøy", beskrivelse: "Dokumenter og leverandører i korte tall.", bredde: "smal", type: "liste" },
];

export const WIDGETS: Readonly<Record<string, Widgetdef>> = Object.fromEntries(
  WIDGETDEFS.map((d) => [d.nokkel, d]),
);

/**
 * Ett kort i oppsettet. Skjulte kort blir liggende i lista med `synlig: false` — da kan de
 * legges til igjen uten å tilbakestille alt, og de beholder bredden sin.
 */
export type Kortvalg = { nokkel: string; bredde: Bredde; synlig: boolean };

/** Kortene en kunde ser uten å ha tilpasset noe, i rekkefølge. Filtreres mot aktiverte moduler. */
export const STANDARDKORT: readonly string[] = [
  "kpi_oppgaver",
  "kpi_ajour",
  "kpi_forsinket",
  "kpi_avvik",
  "oppfolging",
  "frister",
  "oppgaver",
  "avvik",
  "kontrakter",
  "okonomi",
  "aktivitet",
];

/**
 * Legger til kortene oppsettet ikke nevner, som skjulte, i `WIDGETDEFS`-rekkefølge.
 *
 * Derfor dukker et nytt kort i produktet opp som skjult hos den som har tilpasset (de har valgt
 * sin forside), og som synlig hos den som bruker standarden — så lenge det står i
 * `STANDARDKORT`.
 */
function medAlleKort(oppsett: Kortvalg[]): Kortvalg[] {
  const har = new Set(oppsett.map((k) => k.nokkel));
  return [
    ...oppsett,
    ...WIDGETDEFS.filter((d) => !har.has(d.nokkel)).map((d) => ({
      nokkel: d.nokkel,
      bredde: d.bredde,
      synlig: false,
    })),
  ];
}

/** Standardoppsettet som full liste: standardkortene synlige, resten skjult. */
export function standardoppsett(): Kortvalg[] {
  return medAlleKort(
    STANDARDKORT.filter((n) => WIDGETS[n]).map((n) => ({
      nokkel: n,
      bredde: WIDGETS[n]!.bredde,
      synlig: true,
    })),
  );
}

/**
 * Renser en rå liste til et gyldig oppsett. Brukes både på det som lagres og det som leses.
 *
 * Leser tre formater: dagens (`bredde`, `synlig`), BL-137 (`storrelse: s|m|l`) og v1
 * (`key`, `size`). De to eldste hadde ikke skjulte kort — det som sto i lista var synlig.
 *
 * Ukjente nøkler og ugyldige bredder siles bort i stedet for å velte visningen: en widget
 * som fjernes fra koden skal ikke gjøre dashbordet til en feilmelding for alle som hadde den
 * i oppsettet sitt. Er ingenting gyldig igjen, er svaret `null` — «ikke tilpasset».
 */
export function rensOppsett(rader: unknown): Kortvalg[] | null {
  if (!Array.isArray(rader)) return null;
  const rene: Kortvalg[] = [];
  const sett = new Set<string>();
  for (const r of rader as Array<Record<string, unknown> | null>) {
    const nokkel = typeof r?.nokkel === "string" ? r.nokkel : r?.key;
    if (typeof nokkel !== "string" || !WIDGETS[nokkel] || sett.has(nokkel)) continue;
    sett.add(nokkel);
    const b = r?.bredde ?? r?.storrelse ?? r?.size;
    const bredde =
      typeof b === "string"
        ? (BREDDER as readonly string[]).includes(b)
          ? (b as Bredde)
          : GAMLE_BREDDER[b]
        : undefined;
    rene.push({
      nokkel,
      bredde: bredde ?? WIDGETS[nokkel]!.bredde,
      synlig: r?.synlig !== false,
    });
  }
  return rene.length > 0 ? medAlleKort(rene) : null;
}

/** Tolker et lagret oppsett (JSON-teksten i `user_org_memberships.dashboard_layout`). */
export function lesOppsett(json: string | null | undefined): Kortvalg[] | null {
  if (!json) return null;
  try {
    return rensOppsett(JSON.parse(json));
  } catch {
    return null;
  }
}

// --- Endringer i oppsettet -----------------------------------------------------------------
// Rene funksjoner: tar et oppsett, gir et nytt. Brukes av panelet og testes direkte.
//
// `vises` sier hvilke kort brukeren faktisk ser i lista — synlige kort for moduler som er
// slått av, teller ikke. Flytting skjer blant DEM, og de andre beholder plassene sine;
// ellers kunne «flytt opp» bytte plass med et usynlig kort og se ut som ingenting.

type Vises = (k: Kortvalg) => boolean;
const alleSynlige: Vises = (k) => k.synlig;

/** Flytter et kort til plass `til` blant kortene som vises. */
export function flyttTil(oppsett: Kortvalg[], nokkel: string, til: number, vises: Vises = alleSynlige): Kortvalg[] {
  const plasser = oppsett.flatMap((k, i) => (vises(k) ? [i] : []));
  const viste = plasser.map((i) => oppsett[i]!);
  const fra = viste.findIndex((k) => k.nokkel === nokkel);
  if (fra < 0) return oppsett;
  const mal = Math.max(0, Math.min(viste.length - 1, til));
  if (mal === fra) return oppsett;
  const [kort] = viste.splice(fra, 1);
  viste.splice(mal, 0, kort!);
  const neste = [...oppsett];
  plasser.forEach((p, n) => (neste[p] = viste[n]!));
  return neste;
}

/** Flytter et kort én plass opp (-1) eller ned (1) blant kortene som vises. */
export function flytt(oppsett: Kortvalg[], nokkel: string, retning: -1 | 1, vises: Vises = alleSynlige): Kortvalg[] {
  const viste = oppsett.filter(vises);
  const fra = viste.findIndex((k) => k.nokkel === nokkel);
  if (fra < 0) return oppsett;
  return flyttTil(oppsett, nokkel, fra + retning, vises);
}

/** Skjuler et kort. Det blir liggende der det var, så bredden huskes. */
export function skjul(oppsett: Kortvalg[], nokkel: string): Kortvalg[] {
  return oppsett.map((k) => (k.nokkel === nokkel ? { ...k, synlig: false } : k));
}

/** Viser et skjult kort igjen, nederst blant kortene som vises. */
export function leggTil(oppsett: Kortvalg[], nokkel: string, vises: Vises = alleSynlige): Kortvalg[] {
  const kort = oppsett.find((k) => k.nokkel === nokkel);
  if (!kort) return oppsett;
  const uten = oppsett.filter((k) => k.nokkel !== nokkel);
  let etter = -1;
  uten.forEach((k, i) => {
    if (vises(k)) etter = i;
  });
  return [...uten.slice(0, etter + 1), { ...kort, synlig: true }, ...uten.slice(etter + 1)];
}

export function settBredde(oppsett: Kortvalg[], nokkel: string, bredde: Bredde): Kortvalg[] {
  return oppsett.map((k) => (k.nokkel === nokkel ? { ...k, bredde } : k));
}
