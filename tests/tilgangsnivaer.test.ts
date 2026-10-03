/**
 * Tilgangsnivåer, unntak, sluttdato og kontoadmin-regelen (BL-185). Ingen v1-forgjenger —
 * v1 hadde tre faste nivåer per medlemskap.
 *
 * Tyngdepunktet er at laget aldri kan ende uten en kontoadmin som er et menneske — verken
 * ved nivåbytte, sluttdato, fjerning eller agentmerking — og at effektiv tilgang regnes fra
 * databasen slik `beregnTilgang` sier: nivå, så unntak, så sluttdato.
 */

import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Pool, type PoolClient } from "pg";
import { lukkPooler, withOrg, withoutRls } from "../src/db/client";
import type { User } from "../src/db/schema/users";
import { anonymAktor } from "../src/lib/aktor";
import { endreMedlemskap, fjernFraOrg, inviterBruker } from "../src/lib/brukere";
import { settAgentkonto } from "../src/lib/plattform";
import { standardId, tillater } from "../src/lib/rettigheter";
import { hentTilgang, Tilgangsfeil } from "../src/lib/tilgang";
import { fyllMedlemskap } from "../src/lib/tilgangsmigrering";
import {
  KONTOADMIN_REGEL,
  endreNiva,
  hentTilgangsnivaer,
  opprettNiva,
  slettNiva,
} from "../src/lib/tilgangsnivaer";

let eierPool: Pool;
let eier: PoolClient;
const ryddOrg: string[] = [];
const ryddBruker: string[] = [];

beforeAll(async () => {
  eierPool = new Pool({ connectionString: process.env.DATABASE_URL! });
  eier = await eierPool.connect();
});

afterAll(async () => {
  eier.release();
  await eierPool.end();
  await lukkPooler();
});

afterEach(async () => {
  for (const id of ryddOrg.splice(0)) {
    await eier.query("DELETE FROM audit_events WHERE org_id = $1", [id]);
    await eier.query("DELETE FROM user_org_memberships WHERE org_id = $1", [id]);
    await eier.query("DELETE FROM access_levels WHERE org_id = $1", [id]);
    await eier.query("DELETE FROM organizations WHERE id = $1", [id]);
  }
  for (const id of ryddBruker.splice(0)) {
    await eier.query("DELETE FROM user_org_memberships WHERE user_id = $1", [id]);
    await eier.query("DELETE FROM users WHERE id = $1", [id]);
  }
});

async function nyOrg(): Promise<string> {
  const id = `tilgangsniva-${randomUUID()}`;
  await eier.query("INSERT INTO organizations (id, name, slug, active) VALUES ($1,$2,$3,true)", [
    id,
    "Nivålaget",
    id,
  ]);
  ryddOrg.push(id);
  return id;
}

async function nyBruker(opts: { agent?: boolean } = {}): Promise<User> {
  const id = randomUUID();
  await eier.query(
    `INSERT INTO users (id, name, email, role, active, is_agent, email_verified, created_at, updated_at)
     VALUES ($1,$2,$3,'member',true,$4,true,now(),now())`,
    [id, `Bruker ${id.slice(0, 4)}`, `${id}@driftiq.test`, opts.agent ?? false],
  );
  ryddBruker.push(id);
  const { rows } = await eier.query<User>("SELECT * FROM users WHERE id = $1", [id]);
  return rows[0]!;
}

async function medlem(
  b: User,
  orgId: string,
  nivaId: string | null,
  ekstra: { gyldigTil?: string; rolle?: string } = {},
): Promise<string> {
  const id = randomUUID();
  await eier.query(
    `INSERT INTO user_org_memberships (id, user_id, org_id, role, access_level_id, valid_until)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [id, b.id, orgId, ekstra.rolle ?? "visning", nivaId, ekstra.gyldigTil ?? null],
  );
  return id;
}

const KARI = (b: User) => ({ navn: b.name, brukerId: b.id });

async function feilmelding(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

describe("effektiv tilgang fra databasen", () => {
  it("standardnivåene er seedet", async () => {
    const org = await nyOrg();
    const nivaer = await withOrg(org, (db) => hentTilgangsnivaer(db, org));
    expect(nivaer.filter((n) => n.standard).map((n) => n.navn)).toEqual([
      "Kontoadmin", "Styremedlem", "Varamedlem", "Vaktmester", "Forretningsfører", "Revisor",
    ]);
    expect(nivaer.find((n) => n.navn === "Kontoadmin")?.kontoadmin).toBe(true);
  });

  it("nivå og unntak gir effektiv tilgang", async () => {
    const org = await nyOrg();
    const b = await nyBruker();
    const m = await medlem(b, org, standardId("vaktmester"));
    await eier.query(
      "INSERT INTO membership_overrides (membership_id, module, level, sees_sensitive) VALUES ($1,'okonomi','lese',true)",
      [m],
    );
    const t = await withOrg(org, (db) => hentTilgang(db, org, b));
    expect(tillater(t, "oppgaver.kvitter_manuelt")).toBe(true);
    expect(tillater(t, "kontrakter.se")).toBe(false);
    expect(tillater(t, "okonomi.se", { sensitiv: true })).toBe(true);
    expect(tillater(t, "brukere.endre")).toBe(false);
  });

  it("etter sluttdatoen er tilgangen borte, med forklaring", async () => {
    const org = await nyOrg();
    const b = await nyBruker();
    await medlem(b, org, standardId("revisor"), { gyldigTil: "2020-01-31" });
    const feil = await withOrg(org, (db) => hentTilgang(db, org, b)).catch((e) => e);
    expect(feil).toBeInstanceOf(Tilgangsfeil);
    expect((feil as Error).message).toMatch(/gjaldt til 31\.01\.2020/);
  });

  it("medlemskap uten tilgangsnivå følger det gamle nivået, og migreringen fyller det", async () => {
    const org = await nyOrg();
    const a = await nyBruker();
    const r = await nyBruker();
    const v = await nyBruker();
    await medlem(a, org, null, { rolle: "orgadmin" });
    await medlem(r, org, null, { rolle: "redigering" });
    await medlem(v, org, null, { rolle: "visning" });

    const for_ = await withOrg(org, async (db) => ({
      a: await hentTilgang(db, org, a),
      r: await hentTilgang(db, org, r),
      v: await hentTilgang(db, org, v),
    }));

    await withoutRls("migrasjon", (db) => fyllMedlemskap(db));
    const { rows } = await eier.query(
      "SELECT user_id, access_level_id FROM user_org_memberships WHERE org_id = $1",
      [org],
    );
    const nivaFor = (id: string) => rows.find((x) => x.user_id === id)?.access_level_id;
    expect(nivaFor(a.id)).toBe(standardId("kontoadmin"));
    expect(nivaFor(r.id)).toBe(standardId("styremedlem"));
    expect(nivaFor(v.id)).toBe(standardId("varamedlem"));

    // Samme effektive tilgang før og etter.
    const etter = await withOrg(org, async (db) => ({
      a: await hentTilgang(db, org, a),
      r: await hentTilgang(db, org, r),
      v: await hentTilgang(db, org, v),
    }));
    expect(etter).toEqual(for_);
  });
});

describe("kontoadmin-regelen", () => {
  async function lagMedEnAdmin() {
    const org = await nyOrg();
    const admin = await nyBruker();
    const annen = await nyBruker();
    const agent = await nyBruker({ agent: true });
    await medlem(admin, org, standardId("kontoadmin"), { rolle: "orgadmin" });
    await medlem(annen, org, standardId("kontoadmin"), { rolle: "orgadmin" });
    await medlem(agent, org, standardId("kontoadmin"), { rolle: "orgadmin" });
    return { org, admin, annen, agent };
  }

  it("den siste menneskelige kontoadminen kan ikke få et annet nivå", async () => {
    const { org, admin, annen } = await lagMedEnAdmin();
    await withOrg(org, (db) =>
      endreMedlemskap(db, org, annen.id, { tilgangsnivaId: standardId("styremedlem") }, KARI(admin)),
    );
    // Nå er bare `admin` igjen (agenten teller ikke).
    const feil = await feilmelding(
      withOrg(org, (db) =>
        endreMedlemskap(db, org, admin.id, { tilgangsnivaId: standardId("styremedlem") }, KARI(annen)),
      ),
    );
    expect(feil).toBe(KONTOADMIN_REGEL);
  });

  it("den siste kan heller ikke få sluttdato eller fjernes", async () => {
    const { org, admin, annen } = await lagMedEnAdmin();
    await withOrg(org, (db) => fjernFraOrg(db, org, annen.id, KARI(admin)));
    const agentFjerner = anonymAktor("Noen andre");
    expect(
      await feilmelding(
        withOrg(org, (db) => endreMedlemskap(db, org, admin.id, { gyldigTil: "2030-01-01" }, agentFjerner)),
      ),
    ).toBe(KONTOADMIN_REGEL);
    expect(await feilmelding(withOrg(org, (db) => fjernFraOrg(db, org, admin.id, agentFjerner)))).toBe(
      KONTOADMIN_REGEL,
    );
  });

  it("med to menneskelige kontoadmins går endringen gjennom, og den logges", async () => {
    const { org, admin, annen } = await lagMedEnAdmin();
    await withOrg(org, (db) =>
      endreMedlemskap(
        db,
        org,
        annen.id,
        { tilgangsnivaId: standardId("vaktmester"), gyldigTil: "2030-06-30" },
        KARI(admin),
      ),
    );
    const { rows } = await eier.query("SELECT event FROM audit_events WHERE org_id = $1", [org]);
    expect(rows.map((r) => r.event).join("\n")).toMatch(
      /Endret tilgang for .*: tilgangsnivå «Kontoadmin» → «Vaktmester».*sluttdato ingen → 30\.06\.2030/,
    );
  });

  it("agentmerking av den siste menneskelige kontoadminen avvises", async () => {
    const { org, admin, annen } = await lagMedEnAdmin();
    await withOrg(org, (db) => fjernFraOrg(db, org, annen.id, KARI(admin)));
    const feil = await feilmelding(withoutRls("plattformpanel", (db) => settAgentkonto(db, admin.id, true)));
    expect(feil).toBe(KONTOADMIN_REGEL);
    const { rows } = await eier.query("SELECT is_agent FROM users WHERE id = $1", [admin.id]);
    expect(rows[0].is_agent).toBe(false);
  });

  it("ingen kan endre sin egen tilgang", async () => {
    const { org, admin } = await lagMedEnAdmin();
    expect(
      await feilmelding(
        withOrg(org, (db) => endreMedlemskap(db, org, admin.id, { unntak: {} }, KARI(admin))),
      ),
    ).toMatch(/din egen tilgang/);
  });

  it("unntak lagres bare der de avviker, og nivåbytte fjerner dem", async () => {
    const { org, admin, annen } = await lagMedEnAdmin();
    const b = await nyBruker();
    await withOrg(org, (db) =>
      inviterBruker(
        db,
        org,
        {
          name: b.name,
          email: b.email,
          tilgangsnivaId: standardId("varamedlem"),
          unntak: {
            avvik: { nivaa: "redigere", serSensitive: false },
            tasks: { nivaa: "lese", serSensitive: false }, // lik nivået — ikke et unntak
          },
        },
        KARI(admin),
      ),
    );
    const unntak = async () =>
      (
        await eier.query(
          `SELECT o.module FROM membership_overrides o JOIN user_org_memberships m ON m.id = o.membership_id
           WHERE m.user_id = $1 AND m.org_id = $2`,
          [b.id, org],
        )
      ).rows.map((r) => r.module);
    expect(await unntak()).toEqual(["avvik"]);

    await withOrg(org, (db) =>
      endreMedlemskap(db, org, b.id, { tilgangsnivaId: standardId("revisor") }, KARI(annen)),
    );
    expect(await unntak()).toEqual([]);
  });

  it("unntak på administrasjonsmodulene avvises", async () => {
    const { org, admin, annen } = await lagMedEnAdmin();
    expect(
      await feilmelding(
        withOrg(org, (db) =>
          endreMedlemskap(
            db,
            org,
            annen.id,
            { unntak: { brukere: { nivaa: "redigere", serSensitive: false } } },
            KARI(admin),
          ),
        ),
      ),
    ).toMatch(/følger Kontoadmin/);
  });
});

describe("lagets egne tilgangsnivåer", () => {
  it("kan opprettes, endres og gjelder alle som har dem — unntak beholdes", async () => {
    const org = await nyOrg();
    const admin = await nyBruker();
    await medlem(admin, org, standardId("kontoadmin"), { rolle: "orgadmin" });
    const av = KARI(admin);

    const { id } = await withOrg(org, (db) =>
      opprettNiva(
        db,
        org,
        { navn: "Brannvernleder", moduler: { internkontroll: { nivaa: "redigere", serSensitive: false } } },
        av,
      ),
    );
    const b = await nyBruker();
    const m = await medlem(b, org, id);
    await eier.query(
      "INSERT INTO membership_overrides (membership_id, module, level) VALUES ($1,'avvik','lese')",
      [m],
    );

    await withOrg(org, (db) =>
      endreNiva(db, org, id, { moduler: { internkontroll: { nivaa: "lese", serSensitive: true } } }, av),
    );
    const t = await withOrg(org, (db) => hentTilgang(db, org, b));
    expect(t.moduler.internkontroll).toEqual({ nivaa: "lese", serSensitive: true });
    expect(t.moduler.avvik.nivaa).toBe("lese");

    const { rows } = await eier.query("SELECT event FROM audit_events WHERE org_id = $1", [org]);
    expect(rows.map((r) => r.event).join("\n")).toMatch(
      /Internkontroll: Redigere → Lese \(ser sensitive\)/,
    );

    // I bruk ⇒ kan ikke slettes.
    expect(await feilmelding(withOrg(org, (db) => slettNiva(db, org, id, av)))).toMatch(/brukes av 1 bruker/);
    expect((await withOrg(org, (db) => hentTilgangsnivaer(db, org))).find((n) => n.id === id)?.antallBrukere).toBe(1);
  });

  it("standardnivåene kan ikke endres eller slettes", async () => {
    const org = await nyOrg();
    const av = anonymAktor("Kari");
    expect(
      await feilmelding(withOrg(org, (db) => endreNiva(db, org, standardId("varamedlem"), { navn: "X" }, av))),
    ).toMatch(/kan ikke endres/);
    expect(await feilmelding(withOrg(org, (db) => slettNiva(db, org, standardId("revisor"), av)))).toMatch(
      /kan ikke endres/,
    );
  });

  it("et annet lags nivå finnes ikke", async () => {
    const a = await nyOrg();
    const b = await nyOrg();
    const av = anonymAktor("Kari");
    const { id } = await withOrg(a, (db) => opprettNiva(db, a, { navn: "Bare A", moduler: {} }, av));
    expect(await feilmelding(withOrg(b, (db) => endreNiva(db, b, id, { navn: "Kapret" }, av)))).toMatch(
      /ikke funnet/,
    );
    expect((await withOrg(b, (db) => hentTilgangsnivaer(db, b))).some((n) => n.id === id)).toBe(false);
  });

  it("Ser sensitive uten Lese og administrasjonsmoduler avvises", async () => {
    const org = await nyOrg();
    const av = anonymAktor("Kari");
    expect(
      await feilmelding(
        withOrg(org, (db) =>
          opprettNiva(db, org, { navn: "X", moduler: { avvik: { nivaa: "ingen", serSensitive: true } } }, av),
        ),
      ),
    ).toMatch(/krever minst Lese/);
    expect(
      await feilmelding(
        withOrg(org, (db) =>
          opprettNiva(db, org, { navn: "X", moduler: { innstillinger: { nivaa: "redigere", serSensitive: false } } }, av),
        ),
      ),
    ).toMatch(/følger Kontoadmin/);
  });
});

describe("enumene i databasen", () => {
  it("tilgangsmodulenum og modulnivaenum er like listene i rettigheter.ts", async () => {
    const { TILGANGSMODULER, MODULNIVAER } = await import("../src/lib/rettigheter");
    const verdier = async (type: string) =>
      (await eier.query(`SELECT unnest(enum_range(NULL::${type}))::text AS v`)).rows.map((r) => r.v);
    expect(await verdier("tilgangsmodulenum")).toEqual([...TILGANGSMODULER]);
    expect(await verdier("modulnivaenum")).toEqual([...MODULNIVAER]);
  });
});
