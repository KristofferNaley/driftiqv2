/**
 * Statistikk i plattformpanelet (BL-182) — ingen v1-forgjenger. Erstatter testene av den
 * gamle `hentStatistikk`. Bygget fra `lib/statistikkregler.ts` (regler) og
 * `lib/statistikk.ts` (datahenting).
 *
 * To tyngdepunkt:
 * 1. Helsereglene og svartiden som rene funksjoner — grensene er konstanter, og testene
 *    låser hva de betyr (45/90 dager, halvering, pilot under 100 %, samme arbeidsdag).
 * 2. Demofilteret: ÉN port for alle fanene. Med bryteren av skal en demokunde ikke flytte et
 *    eneste tall; med den på skal den det. Før BL-182 fulgte nøkkeltallene bryteren mens
 *    grafene alltid holdt demo utenfor.
 *
 * Testbasen deles med demo-orgene, så DB-testene sammenligner FØR og ETTER egne innsettinger
 * i stedet for å anta absolutte tall, og rører bare rader de selv har laget.
 */

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { lukkPooler, withoutRls } from "../src/db/client";
import type { Aktor } from "../src/lib/aktor";
import { leadInn, oppdaterLead, registrerLead } from "../src/lib/leads";
import { hentKundehelse, hentOversikt, hentProduktbruk, hentSalg, hentSupport } from "../src/lib/statistikk";
import {
  INNLOGGING_FARE_DAGER,
  INNLOGGING_VARSEL_DAGER,
  periodeMaaneder,
  svartidArbeidsdager,
  vurderHelse,
  type Filter,
  type HelseGrunnlag,
} from "../src/lib/statistikkregler";

// ── Reglene ──────────────────────────────────────────────────────────────────────────────

const frisk: HelseGrunnlag = {
  demo: false,
  status: "Betalende",
  onboarding: 100,
  dagerSidenInnlogging: 3,
  dagerSidenOpprettet: 400,
  registreringerSiste: 10,
  registreringerForrige: 10,
};

describe("helsereglene", () => {
  it("ingen varsler gir God", () => {
    expect(vurderHelse(frisk)).toEqual({ helse: "God", varsler: [] });
  });

  it(`ett varsel gir Følg med: ingen innlogging på ${INNLOGGING_VARSEL_DAGER} dager`, () => {
    const v = vurderHelse({ ...frisk, dagerSidenInnlogging: INNLOGGING_VARSEL_DAGER });
    expect(v.helse).toBe("Følg med");
    expect(v.varsler).toEqual([`Ingen i styret har logget inn på ${INNLOGGING_VARSEL_DAGER} dager`]);
    expect(vurderHelse({ ...frisk, dagerSidenInnlogging: INNLOGGING_VARSEL_DAGER - 1 }).helse).toBe("God");
  });

  it(`${INNLOGGING_FARE_DAGER} dager uten innlogging er I faresonen alene`, () => {
    const v = vurderHelse({ ...frisk, dagerSidenInnlogging: INNLOGGING_FARE_DAGER });
    expect(v.varsler).toHaveLength(1);
    expect(v.helse).toBe("I faresonen");
  });

  it("fallende aktivitet: under halvparten av vinduet før — akkurat halvparten er ikke et fall", () => {
    expect(vurderHelse({ ...frisk, registreringerSiste: 4, registreringerForrige: 10 }).helse).toBe("Følg med");
    expect(vurderHelse({ ...frisk, registreringerSiste: 5, registreringerForrige: 10 }).helse).toBe("God");
    // Ingenting i vinduet før: ingenting å falle fra.
    expect(vurderHelse({ ...frisk, registreringerSiste: 0, registreringerForrige: 0 }).helse).toBe("God");
  });

  it("onboarding under 100 % er et varsel bare for pilot", () => {
    expect(vurderHelse({ ...frisk, status: "Pilot", onboarding: 80 }).varsler).toEqual(["Pilot med onboarding på 80 %"]);
    expect(vurderHelse({ ...frisk, status: "Betalende", onboarding: 80 }).helse).toBe("God");
  });

  it("to varsler gir I faresonen", () => {
    const v = vurderHelse({ ...frisk, status: "Pilot", onboarding: 60, registreringerSiste: 1, registreringerForrige: 8 });
    expect(v.varsler).toHaveLength(2);
    expect(v.helse).toBe("I faresonen");
  });

  it("aldri innlogget regnes fra opprettelsen — en ny kunde er ikke i fare", () => {
    expect(vurderHelse({ ...frisk, dagerSidenInnlogging: null, dagerSidenOpprettet: 10 }).helse).toBe("God");
    const gammel = vurderHelse({ ...frisk, dagerSidenInnlogging: null, dagerSidenOpprettet: 50 });
    expect(gammel.varsler[0]).toBe("Ingen i styret har logget inn ennå (kunde i 50 dager)");
  });

  it("demokunder får ikke helse", () => {
    expect(vurderHelse({ ...frisk, demo: true, dagerSidenInnlogging: 500 })).toEqual({ helse: "Demo", varsler: [] });
  });
});

describe("svartid i arbeidsdager", () => {
  // September 2026 er sommertid: +02:00. 07.09 er mandag, 11.09 fredag, 12.09 lørdag.
  const t = (iso: string) => new Date(`${iso}+02:00`);

  it("svar samme arbeidsdag er 1", () => {
    expect(svartidArbeidsdager(t("2026-09-07T10:00:00"), t("2026-09-07T15:00:00"))).toBe(1);
  });

  it("etter kl. 16 er fristen neste arbeidsdag", () => {
    expect(svartidArbeidsdager(t("2026-09-07T17:00:00"), t("2026-09-08T09:00:00"))).toBe(1);
    expect(svartidArbeidsdager(t("2026-09-07T17:00:00"), t("2026-09-09T09:00:00"))).toBe(2);
    // Svart samme kveld: før fristen, fortsatt 1.
    expect(svartidArbeidsdager(t("2026-09-07T17:00:00"), t("2026-09-07T18:00:00"))).toBe(1);
  });

  it("fredag kveld og helg har frist mandag; helgedager teller ikke", () => {
    expect(svartidArbeidsdager(t("2026-09-11T17:00:00"), t("2026-09-14T10:00:00"))).toBe(1);
    expect(svartidArbeidsdager(t("2026-09-12T11:00:00"), t("2026-09-14T10:00:00"))).toBe(1);
    expect(svartidArbeidsdager(t("2026-09-11T10:00:00"), t("2026-09-14T10:00:00"))).toBe(2);
  });
});

describe("perioden", () => {
  const naa = new Date("2026-10-15T12:00:00Z");
  it("3 og 12 måneder slutter i inneværende måned", () => {
    expect(periodeMaaneder("3m", naa, null)).toEqual(["2026-08", "2026-09", "2026-10"]);
    const tolv = periodeMaaneder("12m", naa, null);
    expect(tolv).toHaveLength(12);
    expect(tolv[0]).toBe("2025-11");
  });

  it("«Alt» starter ved første data, men aldri med færre enn tre måneder", () => {
    expect(periodeMaaneder("alt", naa, "2024-06")[0]).toBe("2024-06");
    expect(periodeMaaneder("alt", naa, "2026-10")).toHaveLength(3);
  });
});

// ── Demofilteret mot databasen ───────────────────────────────────────────────────────────

let eierPool: Pool;
const ekteOrg = `st-ekte-${randomUUID()}`;
const demoOrg = `st-demo-${randomUUID()}`;
const brukere: string[] = [];
const leadIder: string[] = [];
const aktor: Aktor = { navn: "Statistikktest", brukerId: null };

const UTEN: Filter = { periode: "12m", medDemo: false };
const MED: Filter = { periode: "12m", medDemo: true };
const p = <T>(fn: (db: Parameters<Parameters<typeof withoutRls>[1]>[0]) => Promise<T>) =>
  withoutRls("plattformpanel", fn);

async function nyBruker(orgId: string, sistInnlogget: string | null, agent = false) {
  const id = randomUUID();
  await eierPool.query(
    `INSERT INTO users (id, name, email, role, active, email_verified, created_at, updated_at, last_login_at, is_agent)
     VALUES ($1, 'Statistikkbruker', $2, 'member', true, true, now(), now(), $3, $4)`,
    [id, `${id}@driftiq.test`, sistInnlogget, agent],
  );
  await eierPool.query(
    "INSERT INTO user_org_memberships (id, user_id, org_id, role) VALUES ($1,$2,$3,'orgadmin')",
    [randomUUID(), id, orgId],
  );
  brukere.push(id);
}

const avvik = (orgId: string) =>
  eierPool.query("INSERT INTO deviations (id, org_id, title, reported_by) VALUES ($1,$2,'Statistikktest','Test')", [
    randomUUID(),
    orgId,
  ]);

const versjon = (orgId: string, belop: number, rabatt = 0) =>
  eierPool.query(
    `INSERT INTO platform_contract_versions (id, org_id, annual_amount, discount_percent, valid_from)
     VALUES ($1, $2, $3, $4, current_date - 400)`,
    [randomUUID(), orgId, belop, rabatt],
  );

beforeAll(async () => {
  eierPool = new Pool({ connectionString: process.env.DATABASE_URL! });
  const moduler = JSON.stringify(["tasks", "avvik"]);
  await eierPool.query(
    `INSERT INTO organizations (id, name, slug, active, demo, unit_count, enabled_modules, created_at)
     VALUES ($1, 'Statistikktest Ekte', $1, true, false, 40, $3, now() - interval '400 days'),
            ($2, 'Statistikktest Demo', $2, true, true, 80, $3, now() - interval '400 days')`,
    [ekteOrg, demoOrg, moduler],
  );
});

afterAll(async () => {
  for (const id of leadIder) await eierPool.query("DELETE FROM leads WHERE id = $1", [id]);
  for (const org of [ekteOrg, demoOrg]) {
    await eierPool.query("DELETE FROM deviations WHERE org_id = $1", [org]);
    await eierPool.query("DELETE FROM feedback_reports WHERE org_id = $1", [org]);
    await eierPool.query("DELETE FROM user_org_memberships WHERE org_id = $1", [org]);
  }
  for (const id of brukere) await eierPool.query("DELETE FROM users WHERE id = $1", [id]);
  // platform_contract_versions følger organisasjonen (CASCADE).
  await eierPool.query("DELETE FROM organizations WHERE id = ANY($1)", [[ekteOrg, demoOrg]]);
  await eierPool.end();
  await lukkPooler();
});

describe("demofilteret gjelder hver fane", () => {
  it("Oversikt: demokundens avtale flytter inntekten bare med bryteren på", async () => {
    const [uten, med] = await Promise.all([p((db) => hentOversikt(db, UTEN)), p((db) => hentOversikt(db, MED))]);
    await versjon(ekteOrg, 24_000);
    await versjon(demoOrg, 50_000);
    const [uten2, med2] = await Promise.all([p((db) => hentOversikt(db, UTEN)), p((db) => hentOversikt(db, MED))]);

    expect(uten2.inntektNaa - uten.inntektNaa).toBe(24_000);
    expect(med2.inntektNaa - med.inntektNaa).toBe(74_000);
    expect(uten2.betalende).toContain("Statistikktest Ekte");
    expect(uten2.demo).not.toContain("Statistikktest Demo");
    expect(med2.demo).toContain("Statistikktest Demo");
    // Grafen og tallet er samme kilde: siste måned er dagens inntekt.
    expect(uten2.inntektPerMnd[uten2.inntektPerMnd.length - 1]).toBe(uten2.inntektNaa);
  });

  it("Kundehelse: demokunden er bare med når bryteren er på, og da uten helse", async () => {
    const uten = await p((db) => hentKundehelse(db, UTEN));
    const med = await p((db) => hentKundehelse(db, MED));
    expect(uten.kunder.some((k) => k.id === demoOrg)).toBe(false);
    expect(med.kunder.find((k) => k.id === demoOrg)?.helse).toBe("Demo");
  });

  it("Produktbruk: et avvik hos demokunden teller bare med bryteren på", async () => {
    const brukt = (d: Awaited<ReturnType<typeof hentProduktbruk>>) => d.moduler.find((m) => m.nokkel === "avvik")?.brukt ?? 0;
    const sum = (d: Awaited<ReturnType<typeof hentProduktbruk>>) => d.registreringerPerMnd.reduce((a, b) => a + b, 0);
    const [uten, med] = await Promise.all([p((db) => hentProduktbruk(db, UTEN)), p((db) => hentProduktbruk(db, MED))]);
    await avvik(demoOrg);
    const [uten2, med2] = await Promise.all([p((db) => hentProduktbruk(db, UTEN)), p((db) => hentProduktbruk(db, MED))]);

    expect(brukt(uten2)).toBe(brukt(uten));
    expect(sum(uten2)).toBe(sum(uten));
    expect(brukt(med2)).toBe(brukt(med) + 1);
    expect(sum(med2)).toBe(sum(med) + 1);
  });

  it("Support: en innmelding fra demokunden teller bare med bryteren på", async () => {
    const [uten, med] = await Promise.all([p((db) => hentSupport(db, UTEN)), p((db) => hentSupport(db, MED))]);
    await eierPool.query(
      `INSERT INTO feedback_reports (id, org_id, kind, description, status, reported_by_name)
       VALUES ($1, $2, 'bug', 'Statistikktest', 'ny', 'Test')`,
      [randomUUID(), demoOrg],
    );
    const [uten2, med2] = await Promise.all([p((db) => hentSupport(db, UTEN)), p((db) => hentSupport(db, MED))]);
    expect(uten2.innmeldinger).toBe(uten.innmeldinger);
    expect(med2.innmeldinger).toBe(med.innmeldinger + 1);
    expect(med2.apneSaker.some((s) => s.kunde === "Statistikktest Demo")).toBe(true);
  });
});

describe("kundehelse mot databasen", () => {
  it("agentkontoens innlogging teller ikke — kunden står som ikke innlogget på 50 dager", async () => {
    await nyBruker(ekteOrg, new Date(Date.now() - 50 * 86_400_000).toISOString());
    await nyBruker(ekteOrg, new Date().toISOString(), true);

    const rad = (await p((db) => hentKundehelse(db, UTEN))).kunder.find((k) => k.id === ekteOrg)!;
    expect(rad.status).toBe("Betalende");
    expect(rad.helse).toBe("Følg med");
    expect(rad.varsler).toEqual(["Ingen i styret har logget inn på 50 dager"]);
    expect(rad.aktivitet).toHaveLength(12);
  });
});

describe("salg", () => {
  it("trakten teller hvor langt hver lead kom — også en som ble avslått etterpå", async () => {
    const for_ = await p((db) => hentSalg(db, UTEN));
    for (const steg of [[], ["kontaktet"], ["kontaktet", "avslatt"]] as const) {
      const lead = await p(async (db) => {
        const r = await registrerLead(db, leadInn.parse({ name: "Traktlead", email: `${randomUUID()}@driftiq.test` }));
        if (!r.lagret) throw new Error("uventet: honningkrukka slo til");
        for (const status of steg) {
          await oppdaterLead(db, r.lead.id, status === "avslatt" ? { status, avslagsgrunn: "pris" } : { status }, aktor);
        }
        return r.lead;
      });
      leadIder.push(lead.id);
    }
    const etter = await p((db) => hentSalg(db, UTEN));
    const n = (s: typeof etter, trinn: string) => s.trakt.find((t) => t.trinn === trinn)!.n;

    expect(etter.antall).toBe(for_.antall + 3);
    expect(n(etter, "ny")).toBe(n(for_, "ny") + 3);
    expect(n(etter, "kontaktet")).toBe(n(for_, "kontaktet") + 2);
    expect(n(etter, "kvalifisert")).toBe(n(for_, "kvalifisert"));
    expect(etter.avslag.find((g) => g.nokkel === "pris")?.n ?? 0).toBe((for_.avslag.find((g) => g.nokkel === "pris")?.n ?? 0) + 1);
    expect(etter.kilder.find((k) => k.nokkel === "nettsiden")!.leads).toBeGreaterThanOrEqual(3);
    // Ny til kontaktet er målt for de to som gikk videre.
    expect(etter.tidITrinn[0]!.antall).toBeGreaterThanOrEqual(2);
  });
});
