/**
 * Statistikk i plattformpanelet — datahentingen bak de fem fanene (BL-182). Reglene og
 * svarformene står i den importfrie `statistikkregler.ts`.
 *
 * ## Ett filter for alt
 *
 * Hver funksjon tar samme `Filter` (periode + demo), og demofilteret virker I SQL-EN via
 * utvalget av kunder — ikke i klienten i etterkant. Før BL-182 fulgte nøkkeltallene bryteren
 * mens grafene alltid holdt demo utenfor, og Dashboard telte demo mens Statistikk ikke gjorde
 * det. Nå finnes det ett utvalg, og alle tall regnes fra det.
 *
 * ## Bare antall, aldri innhold
 *
 * Registreringer telles som RADER per kunde og tidspunkt i modultabellene (`REGISTRERINGER`).
 * Ingen spørring her velger en tittel, beskrivelse eller fil fra kundens data — også uten
 * support-modus. Unntaket er innmeldinger (Support), som er DriftIQs egen sakskø.
 *
 * Alt kjører i `withoutRls("plattformpanel")` via `plattformRute`; spørringene filtrerer
 * likevel på `org_id IN (utvalget)`, som også er det som treffer indeksene i 0071.
 */

import { and, desc, eq, gte, inArray, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client";
import { aiUsageDaily } from "../db/schema/ai";
import { feedbackMessages, feedbackReports } from "../db/schema/feedback";
import { leadStatusChanges, leads } from "../db/schema/leads";
import { organizations } from "../db/schema/organizations";
import { platformContracts, platformContractVersions } from "../db/schema/platform";
import { avslagsgrunnEtikett, AVSLAGSGRUNNER, kildeEtikett, LEADKILDER, LEADLOP } from "./leadregler";
import { ALLE_MODULER, GAMLE_ALIASER, MENY, modulErAktivert, type ModulNokkel } from "./moduler";
import { hentKunder } from "./plattform";
import {
  AKTIVITET_MANEDER,
  AKTIVITET_VINDU_DAGER,
  BRUKT_DAGER,
  erPeriode,
  flyttMnd,
  FORNYELSE_MANEDER,
  heleDager,
  HELSE_RANG,
  maaneder,
  median,
  osloDag,
  osloMnd,
  periodeMaaneder,
  STANDARD_PERIODE,
  svartidArbeidsdager,
  vurderHelse,
  type Filter,
  type Kundehelse,
  type KundeRad,
  type Kundestatus,
  type Oversikt,
  type Produktbruk,
  type Salg,
  type Support,
} from "./statistikkregler";

const DAG_MS = 24 * 60 * 60 * 1000;

/** `?periode=12m&demo=1` → Filter. Ukjente verdier gir standarden, ikke en feil. */
export function lesFilter(url: string): Filter {
  const q = new URL(url, "http://x").searchParams;
  const periode = q.get("periode");
  return { periode: erPeriode(periode) ? periode : STANDARD_PERIODE, medDemo: q.get("demo") === "1" };
}

// ── Utvalget ─────────────────────────────────────────────────────────────────────────────

type Org = {
  id: string;
  navn: string;
  demo: boolean;
  aktiv: boolean;
  andeler: number | null;
  opprettet: Date | null;
  enabledModules: string | null;
};

/** Kundene filteret slipper gjennom. Demo-bryteren virker HER, og bare her. */
async function hentUtvalg(db: Db, f: Filter): Promise<Org[]> {
  return db
    .select({
      id: organizations.id,
      navn: organizations.name,
      demo: organizations.demo,
      aktiv: organizations.active,
      andeler: organizations.unitCount,
      opprettet: organizations.createdAt,
      enabledModules: organizations.enabledModules,
    })
    .from(organizations)
    .where(f.medDemo ? undefined : eq(organizations.demo, false))
    .orderBy(organizations.name);
}

/** Første dag i måneden som `Date`, med en dags slingring bakover for tidssonen. */
const mndStart = (mnd: string) => new Date(new Date(`${mnd}-01T00:00:00Z`).getTime() - DAG_MS);

/** Siste kalenderdag i måneden («2026-02» → «2026-02-28»). */
const mndSlutt = (mnd: string) =>
  new Date(new Date(`${flyttMnd(mnd, 1)}-01T12:00:00Z`).getTime() - DAG_MS).toISOString().slice(0, 10);

// ── Avtaler: inntekt og status ───────────────────────────────────────────────────────────

type Versjon = { orgId: string; belop: number; rabatt: number; fra: string; til: string | null };

async function hentVersjoner(db: Db, ider: string[]): Promise<Versjon[]> {
  if (ider.length === 0) return [];
  const rader = await db
    .select()
    .from(platformContractVersions)
    .where(inArray(platformContractVersions.orgId, ider));
  return rader.map((r) => ({
    orgId: r.orgId,
    belop: r.annualAmount,
    rabatt: r.discountPercent,
    fra: r.validFrom,
    til: r.validTo,
  }));
}

/** Versjonen som gjelder en kunde på dagen `dag` («2026-10-01»). */
const gjelder = (v: Versjon, dag: string) => v.fra <= dag && (v.til === null || v.til > dag);

/** Sum avtalt årssum på dagen `dag`. */
const inntektPaa = (versjoner: Versjon[], dag: string) =>
  versjoner.filter((v) => gjelder(v, dag)).reduce((n, v) => n + v.belop, 0);

/**
 * Status i dag, fra avtalehistorikken — samme kilde som inntektstallet, så «betalende» og
 * «avtalt årlig inntekt» aldri kan spriket. Demo går foran alt.
 */
function statusIDag(org: Org, versjoner: Versjon[], idag: string): { status: Kundestatus; arssum: number | null } {
  const v = versjoner.find((x) => x.orgId === org.id && gjelder(x, idag));
  if (org.demo) return { status: "Demo", arssum: v?.belop ?? null };
  if (!v) return { status: "Uten avtale", arssum: null };
  if (v.rabatt >= 100) return { status: "Pilot", arssum: v.belop };
  return { status: v.belop > 0 ? "Betalende" : "Uten avtale", arssum: v.belop };
}

// ── Registreringer ───────────────────────────────────────────────────────────────────────

/**
 * Hva som teller som en registrering, per modul: tabellen og tidspunktet raden fikk.
 * Utkvitteringer (`completions`) har ingen org_id og nås via `tasks`. Moduler uten egen
 * tabell her (økonomi, oppslagstavle, …) telles fra hendelsesloggen, men bare handlinger en
 * BRUKER gjorde — bakgrunnsjobber logger også dit, og de er ikke bruk.
 *
 * Tabell- og kolonnenavnene er faste strenger her (`sql.raw`), aldri input.
 */
const REGISTRERINGER: ReadonlyArray<{ modul: ModulNokkel; tabell: string; tid: string }> = [
  { modul: "avvik", tabell: "deviations", tid: "reported_at" },
  { modul: "driftslogg", tabell: "log_entries", tid: "created_at" },
  { modul: "kontrakter", tabell: "contracts", tid: "created_at" },
  { modul: "dokumentarkiv", tabell: "documents", tid: "uploaded_at" },
  { modul: "internkontroll", tabell: "hazards", tid: "created_at" },
  { modul: "parkering", tabell: "parking_leases", tid: "created_at" },
  { modul: "arshjul", tabell: "annual_events", tid: "created_at" },
  { modul: "vedlikehold", tabell: "building_elements", tid: "created_at" },
  { modul: "ai_radgiver", tabell: "ai_conversations", tid: "created_at" },
  { modul: "rutiner", tabell: "routines", tid: "created_at" },
  { modul: "leverandorer", tabell: "vendors", tid: "created_at" },
];

/** Modulene som har egen tabell over — de telles ikke i tillegg fra hendelsesloggen. */
const EGEN_TABELL: readonly string[] = ["tasks", ...REGISTRERINGER.map((r) => r.modul)];

function registreringsledd(ider: string[], fra: Date): SQL {
  const ledd: SQL[] = [
    sql`SELECT 'tasks'::text AS modul, t.org_id, c.completed_at AS tid
        FROM completions c JOIN tasks t ON t.id = c.task_id
        WHERE t.org_id IN ${ider} AND c.completed_at >= ${fra}`,
    ...REGISTRERINGER.map(
      (r) => sql`SELECT ${r.modul}::text AS modul, org_id, ${sql.raw(r.tid)} AS tid
        FROM ${sql.raw(r.tabell)} WHERE org_id IN ${ider} AND ${sql.raw(r.tid)} >= ${fra}`,
    ),
    sql`SELECT module AS modul, org_id, occurred_at AS tid FROM audit_events
        WHERE org_id IN ${ider} AND occurred_at >= ${fra}
          AND actor_user_id IS NOT NULL AND module <> 'org' AND module NOT IN ${EGEN_TABELL}`,
  ];
  return sql.join(ledd, sql` UNION ALL `);
}

/** Gamle modulnøkler i hendelsesloggen → dagens nøkkel. */
const ALIAS: ReadonlyMap<string, string> = new Map(
  (Object.entries(GAMLE_ALIASER) as Array<[string, readonly string[]]>).flatMap(([ny, gamle]) =>
    gamle.map((g) => [g, ny] as [string, string]),
  ),
);

type Telling = { orgId: string; modul: string; mnd: string; n: number; siste: number; forrige: number; siste30: number };

/**
 * Registreringer per kunde, modul og måned fra `fra`, pluss tellingene helsereglene og
 * «brukt siste 30 dager» trenger — én spørring.
 */
async function tellRegistreringer(db: Db, ider: string[], fra: Date, naa: Date): Promise<Telling[]> {
  if (ider.length === 0) return [];
  const v1 = new Date(naa.getTime() - AKTIVITET_VINDU_DAGER * DAG_MS);
  const v2 = new Date(naa.getTime() - 2 * AKTIVITET_VINDU_DAGER * DAG_MS);
  const v30 = new Date(naa.getTime() - BRUKT_DAGER * DAG_MS);
  const svar = await db.execute<Telling>(sql`
    SELECT r.org_id AS "orgId", r.modul,
           to_char(r.tid AT TIME ZONE 'Europe/Oslo', 'YYYY-MM') AS mnd,
           count(*)::int AS n,
           (count(*) FILTER (WHERE r.tid >= ${v1}))::int AS siste,
           (count(*) FILTER (WHERE r.tid >= ${v2} AND r.tid < ${v1}))::int AS forrige,
           (count(*) FILTER (WHERE r.tid >= ${v30}))::int AS siste30
    FROM (${registreringsledd(ider, fra)}) r
    GROUP BY 1, 2, 3`);
  return (svar.rows ?? []).map((r) => ({ ...r, modul: ALIAS.get(r.modul) ?? r.modul }));
}

// ── Kundehelse (også grunnlaget for Oversikt) ────────────────────────────────────────────

async function regnKunder(db: Db, f: Filter, naa: Date) {
  const utvalg = await hentUtvalg(db, f);
  const aktive = utvalg.filter((o) => o.aktiv);
  const ider = aktive.map((o) => o.id);
  const idag = osloDag(naa);
  const denne = osloMnd(naa);
  const aktivitetMnd = maaneder(flyttMnd(denne, -(AKTIVITET_MANEDER - 1)), denne);

  const vinduFra = new Date(naa.getTime() - 2 * AKTIVITET_VINDU_DAGER * DAG_MS);
  const fra = new Date(Math.min(vinduFra.getTime(), mndStart(aktivitetMnd[0]!).getTime()));

  const [kunder, versjoner, tellinger] = await Promise.all([
    hentKunder(db),
    hentVersjoner(db, utvalg.map((o) => o.id)),
    tellRegistreringer(db, ider, fra, naa),
  ]);
  const perKunde = new Map(kunder.map((k) => [k.id, k]));

  const rader: KundeRad[] = aktive.map((o) => {
    const k = perKunde.get(o.id);
    const { status, arssum } = statusIDag(o, versjoner, idag);
    const egne = tellinger.filter((t) => t.orgId === o.id);
    const sistAktiv = k?.sistAktiv ? new Date(k.sistAktiv) : null;
    const { helse, varsler } = vurderHelse({
      demo: o.demo,
      status,
      onboarding: k?.onboarding ?? 0,
      dagerSidenInnlogging: sistAktiv ? heleDager(sistAktiv, naa) : null,
      dagerSidenOpprettet: o.opprettet ? heleDager(o.opprettet, naa) : 0,
      registreringerSiste: egne.reduce((n, t) => n + t.siste, 0),
      registreringerForrige: egne.reduce((n, t) => n + t.forrige, 0),
    });
    return {
      id: o.id,
      navn: o.navn,
      status,
      helse,
      varsler,
      andeler: o.andeler,
      arssum,
      onboarding: k?.onboarding ?? 0,
      sistAktiv: sistAktiv?.toISOString() ?? null,
      aktivitet: aktivitetMnd.map((mnd) => ({
        mnd,
        n: egne.filter((t) => t.mnd === mnd).reduce((s, t) => s + t.n, 0),
      })),
    };
  });

  rader.sort((a, b) => HELSE_RANG[a.helse] - HELSE_RANG[b.helse] || a.navn.localeCompare(b.navn, "nb"));
  return { utvalg, aktive, versjoner, rader, tellinger };
}

/** Fane 2: «Hvilke kunder står i fare for å slutte?» */
export async function hentKundehelse(db: Db, f: Filter, naa = new Date()): Promise<Kundehelse> {
  const { rader } = await regnKunder(db, f, naa);
  return { kunder: rader };
}

// ── Oversikt ─────────────────────────────────────────────────────────────────────────────

/** Fane 1: «Vokser forretningen?» */
export async function hentOversikt(db: Db, f: Filter, naa = new Date()): Promise<Oversikt> {
  const { utvalg, versjoner, rader } = await regnKunder(db, f, naa);
  const idag = osloDag(naa);
  const forste = versjoner.length ? versjoner.map((v) => v.fra).sort()[0]!.slice(0, 7) : null;
  const mnd = periodeMaaneder(f.periode, naa, forste);
  const denne = osloMnd(naa);

  const inntektPerMnd = mnd.map((m) => inntektPaa(versjoner, m === denne ? idag : mndSlutt(m)));
  const dagenFor = mndSlutt(flyttMnd(mnd[0]!, -1));

  const betalende = rader.filter((r) => r.status === "Betalende");
  const andelerBetalende = betalende.reduce((n, r) => n + (r.andeler ?? 0), 0);

  // Fornyelser: avtalens fornyelsesdato innen FORNYELSE_MANEDER, for kundene i utvalget.
  const grense = mndSlutt(flyttMnd(denne, FORNYELSE_MANEDER));
  const ider = utvalg.map((o) => o.id);
  const avtaler = ider.length
    ? await db
        .select({ orgId: platformContracts.orgId, dato: platformContracts.renewalDate })
        .from(platformContracts)
        .where(inArray(platformContracts.orgId, ider))
    : [];
  const perRad = new Map(rader.map((r) => [r.id, r]));
  const fornyelser = avtaler
    .filter((a) => a.dato && a.dato >= idag && a.dato <= grense && perRad.has(a.orgId))
    .map((a) => {
      const r = perRad.get(a.orgId)!;
      return { id: r.id, navn: r.navn, dato: a.dato!, arssum: r.arssum, helse: r.helse };
    })
    .sort((a, b) => a.dato.localeCompare(b.dato));

  return {
    maaneder: mnd,
    inntektNaa: inntektPaa(versjoner, idag),
    inntektVedStart: inntektPaa(versjoner, dagenFor),
    inntektPerMnd,
    betalende: betalende.map((r) => r.navn),
    pilot: rader.filter((r) => r.status === "Pilot").map((r) => r.navn),
    demo: rader.filter((r) => r.status === "Demo").map((r) => r.navn),
    andeler: rader.reduce((n, r) => n + (r.andeler ?? 0), 0),
    andelerBetalende,
    arssumBetalende: betalende.reduce((n, r) => n + (r.arssum ?? 0), 0),
    oppfolging: rader
      .filter((r) => r.helse === "I faresonen" || r.helse === "Følg med")
      .map((r) => ({ navn: r.navn, helse: r.helse })),
    fornyelser,
  };
}

// ── Salg ─────────────────────────────────────────────────────────────────────────────────

const TRINN_ETIKETT: Record<string, string> = {
  ny: "Ny",
  kontaktet: "Kontaktet",
  kvalifisert: "Kvalifisert",
  konvertert: "Kunde",
};

/**
 * Fane 3: «Hvor faller leadene av?»
 *
 * Kohorten er leadene REGISTRERT i perioden. «Kom minst til» et trinn = har stått i det
 * eller et senere trinn, dagens status eller et tidligere bytte (`lead_status_changes`).
 * En avslått lead teller derfor i trinnene den nådde før avslaget.
 *
 * Leads har ingen kunde og dermed ikke noe demoflagg — demofilteret virker ikke her.
 */
export async function hentSalg(db: Db, f: Filter, naa = new Date()): Promise<Salg> {
  const forsteRad = await db.select({ t: leads.createdAt }).from(leads).orderBy(leads.createdAt).limit(1);
  const mnd = periodeMaaneder(f.periode, naa, forsteRad[0] ? osloMnd(forsteRad[0].t) : null);
  const fra = mndStart(mnd[0]!);

  const kohort = (await db
    .select({
      id: leads.id,
      status: leads.status,
      kilde: leads.source,
      grunn: leads.rejectionReason,
      opprettet: leads.createdAt,
    })
    .from(leads)
    .where(gte(leads.createdAt, fra)))
    .filter((l) => osloMnd(l.opprettet) >= mnd[0]!);

  const bytter = kohort.length
    ? await db
        .select()
        .from(leadStatusChanges)
        .where(inArray(leadStatusChanges.leadId, kohort.map((l) => l.id)))
        .orderBy(leadStatusChanges.changedAt)
    : [];

  const indeks = (s: string) => (LEADLOP as readonly string[]).indexOf(s);

  /** Når leaden første gang nådde trinn `i` eller senere; trinn 0 = registreringen. */
  const naadde = (l: (typeof kohort)[number]) => {
    const egne = bytter.filter((b) => b.leadId === l.id);
    const tider: Array<Date | null> = LEADLOP.map((_, i) =>
      i === 0 ? l.opprettet : (egne.find((b) => indeks(b.toStatus) >= i)?.changedAt ?? null),
    );
    // Dagens status teller også for hvor langt den kom — en lead uten registrerte bytter
    // (fra før tabellen) står likevel der den står. Tidspunktet er da ukjent og blir ikke
    // gjettet: en oppdiktet overgang på 0 dager ville trukket medianen ned.
    const lengst = Math.max(0, indeks(l.status), ...egne.map((b) => indeks(b.toStatus)));
    return { tider, lengst };
  };
  const per = kohort.map((l) => ({ l, ...naadde(l) }));

  const trakt = LEADLOP.map((trinn, i) => ({
    trinn,
    etikett: TRINN_ETIKETT[trinn]!,
    n: per.filter((p) => p.lengst >= i).length,
  }));

  const tidITrinn = LEADLOP.slice(0, -1).map((trinn, i) => {
    const dager = per
      .filter((p) => p.tider[i] && p.tider[i + 1] && p.tider[i + 1]! >= p.tider[i]!)
      .map((p) => (p.tider[i + 1]!.getTime() - p.tider[i]!.getTime()) / DAG_MS);
    const m = median(dager);
    return {
      fra: TRINN_ETIKETT[trinn]!,
      til: TRINN_ETIKETT[LEADLOP[i + 1]!]!,
      medianDager: m === null ? null : Math.round(m * 10) / 10,
      antall: dager.length,
    };
  });

  const kilder = [...LEADKILDER.map((k) => k.nokkel as string | null), null]
    .map((nokkel) => {
      const egne = kohort.filter((l) => l.kilde === nokkel);
      return {
        nokkel,
        etikett: kildeEtikett(nokkel) ?? "Ikke satt",
        leads: egne.length,
        kunder: egne.filter((l) => l.status === "konvertert").length,
      };
    })
    .filter((k) => k.leads > 0);

  const avslatte = kohort.filter((l) => l.status === "avslatt");
  const avslag = [...AVSLAGSGRUNNER.map((g) => g.nokkel as string | null), null]
    .map((nokkel) => ({
      nokkel,
      etikett: avslagsgrunnEtikett(nokkel) ?? "Ikke satt",
      n: avslatte.filter((l) => l.grunn === nokkel).length,
    }))
    .filter((g) => g.n > 0)
    .sort((a, b) => b.n - a.n);

  return { antall: kohort.length, trakt, tidITrinn, kilder, avslag };
}

// ── Produktbruk ──────────────────────────────────────────────────────────────────────────

/** Dashboard og Brukere er alltid på og ikke noe kunden velger — de måles ikke. */
const MALTE = ALLE_MODULER.filter((m) => m !== "dashboard" && m !== "brukere");

/** Fane 4: «Hvilke moduler brukes faktisk?» */
export async function hentProduktbruk(db: Db, f: Filter, naa = new Date()): Promise<Produktbruk> {
  const utvalg = await hentUtvalg(db, f);
  const aktive = utvalg.filter((o) => o.aktiv);
  const ider = aktive.map((o) => o.id);

  const forste = aktive
    .map((o) => o.opprettet)
    .filter((d): d is Date => d !== null)
    .sort((a, b) => a.getTime() - b.getTime())[0];
  const mnd = periodeMaaneder(f.periode, naa, forste ? osloMnd(forste) : null);
  const bruktFra = new Date(naa.getTime() - BRUKT_DAGER * DAG_MS);
  const fra = new Date(Math.min(mndStart(mnd[0]!).getTime(), bruktFra.getTime()));
  const fraDag = `${mnd[0]!}-01`;

  const [tellinger, ai] = await Promise.all([
    tellRegistreringer(db, ider, fra, naa),
    ider.length
      ? db
          .select({
            sporsmal: sql<string | null>`sum(${aiUsageDaily.questions})`,
            inn: sql<string | null>`sum(${aiUsageDaily.inputTokens})`,
            ut: sql<string | null>`sum(${aiUsageDaily.outputTokens})`,
          })
          .from(aiUsageDaily)
          .where(and(inArray(aiUsageDaily.orgId, ider), gte(aiUsageDaily.date, fraDag)))
      : Promise.resolve([]),
  ]);

  const moduler = MALTE.map((m) => {
    const pa = aktive.filter((o) => modulErAktivert(o.enabledModules, m));
    const brukt = pa.filter((o) => tellinger.some((t) => t.orgId === o.id && t.modul === m && t.siste30 > 0));
    return {
      nokkel: m as string,
      etikett: MENY[m]?.etikett ?? m,
      pa: pa.length,
      brukt: brukt.length,
      ubrukt: pa.filter((o) => !brukt.includes(o)).map((o) => o.navn),
    };
  }).sort((a, b) => b.pa - a.pa || a.etikett.localeCompare(b.etikett, "nb"));

  const perMnd = mnd.map((m) => tellinger.filter((t) => t.mnd === m).reduce((n, t) => n + t.n, 0));

  // `sum()` gir bigint, som node-postgres leverer som STRENG — gjennom Number() først.
  const a = ai[0];
  return {
    kunder: aktive.length,
    moduler,
    maaneder: mnd,
    registreringerPerMnd: perMnd,
    ai: {
      sporsmal: Number(a?.sporsmal ?? 0),
      tokens: Number(a?.inn ?? 0) + Number(a?.ut ?? 0),
      kunderMedModul: aktive.filter((o) => modulErAktivert(o.enabledModules, "ai_radgiver")).length,
    },
  };
}

// ── Support ──────────────────────────────────────────────────────────────────────────────

/** Fane 5: «Holder vi det vi lover?» */
export async function hentSupport(db: Db, f: Filter, naa = new Date()): Promise<Support> {
  const utvalg = await hentUtvalg(db, f);
  const ider = utvalg.map((o) => o.id);
  const navn = new Map(utvalg.map((o) => [o.id, o.navn]));
  if (ider.length === 0) {
    const mnd = periodeMaaneder(f.periode, naa, null);
    return {
      maaneder: mnd, innmeldinger: 0, apne: 0, eldsteApneDager: null, snittSvartid: null,
      besvarte: 0, betalende: 0, svartidPerMnd: mnd.map((m) => ({ mnd: m, snitt: null, antall: 0 })),
      apneSaker: [],
    };
  }

  const [saker, versjoner] = await Promise.all([
    db
      .select({
        id: feedbackReports.id,
        nummer: feedbackReports.number,
        orgId: feedbackReports.orgId,
        type: feedbackReports.kind,
        modul: feedbackReports.module,
        beskrivelse: feedbackReports.description,
        status: feedbackReports.status,
        opprettet: feedbackReports.createdAt,
      })
      .from(feedbackReports)
      .where(inArray(feedbackReports.orgId, ider))
      .orderBy(desc(feedbackReports.createdAt)),
    hentVersjoner(db, ider),
  ]);

  const forste = saker.length ? osloMnd(saker[saker.length - 1]!.opprettet) : null;
  const mnd = periodeMaaneder(f.periode, naa, forste);
  const iPerioden = saker.filter((s) => osloMnd(s.opprettet) >= mnd[0]!);

  // Første svar til KUNDEN per sak — interne notater er ikke et svar (samme regel som
  // Innmeldinger-siden, `hentAlleSaker`).
  const svar = iPerioden.length
    ? await db
        .select({ sakId: feedbackMessages.reportId, sendt: feedbackMessages.createdAt })
        .from(feedbackMessages)
        .where(
          and(
            inArray(feedbackMessages.reportId, iPerioden.map((s) => s.id)),
            eq(feedbackMessages.internal, false),
          ),
        )
    : [];
  const forsteSvar = new Map<string, Date>();
  for (const s of svar) {
    const har = forsteSvar.get(s.sakId);
    if (!har || s.sendt < har) forsteSvar.set(s.sakId, s.sendt);
  }

  const svartider = iPerioden
    .filter((s) => forsteSvar.has(s.id))
    .map((s) => ({ mnd: osloMnd(s.opprettet), dager: svartidArbeidsdager(s.opprettet, forsteSvar.get(s.id)!) }));
  const snitt = (xs: number[]) =>
    xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null;

  const apne = saker
    .filter((s) => s.status !== "lost")
    .sort((a, b) => a.opprettet.getTime() - b.opprettet.getTime());

  const idag = osloDag(naa);
  const betalende = utvalg.filter((o) => o.aktiv && statusIDag(o, versjoner, idag).status === "Betalende").length;

  return {
    maaneder: mnd,
    innmeldinger: iPerioden.length,
    apne: apne.length,
    eldsteApneDager: apne[0] ? heleDager(apne[0].opprettet, naa) : null,
    snittSvartid: snitt(svartider.map((s) => s.dager)),
    besvarte: svartider.length,
    betalende,
    svartidPerMnd: mnd.map((m) => {
      const egne = svartider.filter((s) => s.mnd === m).map((s) => s.dager);
      return { mnd: m, snitt: snitt(egne), antall: egne.length };
    }),
    apneSaker: apne.map((s) => ({
      id: s.id,
      nummer: s.nummer,
      type: s.type,
      modul: s.modul,
      kunde: navn.get(s.orgId) ?? "Ukjent kunde",
      beskrivelse: s.beskrivelse.length > 120 ? `${s.beskrivelse.slice(0, 117)}…` : s.beskrivelse,
      dager: heleDager(s.opprettet, naa),
    })),
  };
}
