/**
 * Dashbordoppsettet (BL-137, ny tilpasning i BL-184). Ingen v1-forgjenger: v1 lagret
 * oppsettet uten tester.
 *
 * Tyngdepunktet er at gamle lagrede oppsett fortsatt virker, og at skjulte kort blir
 * liggende i oppsettet så de kan legges til igjen. Flyttefunksjonene testes direkte;
 * lagringen gjennom `withOrg`, slik ruten kaller den.
 */

import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Pool, type PoolClient } from "pg";
import { lukkPooler, withOrg } from "../src/db/client";
import { hentOppsett, settOppsett } from "../src/lib/dashbordoppsett";
import {
  STANDARDKORT,
  WIDGETDEFS,
  flytt,
  flyttTil,
  leggTil,
  lesOppsett,
  settBredde,
  skjul,
  standardoppsett,
  type Kortvalg,
} from "../src/lib/dashbordwidgets";

const synlige = (o: Kortvalg[]) => o.filter((k) => k.synlig).map((k) => k.nokkel);
const k = (nokkel: string, synlig = true): Kortvalg => ({ nokkel, bredde: "smal", synlig });

describe("standardoppsettet", () => {
  it("viser standardkortene og har resten skjult", () => {
    const o = standardoppsett();
    expect(synlige(o)).toEqual([...STANDARDKORT]);
    expect(o).toHaveLength(WIDGETDEFS.length);
    expect(o.find((x) => x.nokkel === "smatall")?.synlig).toBe(false);
  });
});

describe("gamle lagrede oppsett", () => {
  it("leser BL-137-formatet og mapper s/m/l til smal/halv/full", () => {
    const o = lesOppsett(
      JSON.stringify([
        { nokkel: "frister", storrelse: "l" },
        { nokkel: "kpi_avvik", storrelse: "s" },
        { nokkel: "oppgaver", storrelse: "m" },
      ]),
    )!;
    expect(o.slice(0, 3)).toEqual([
      { nokkel: "frister", bredde: "full", synlig: true },
      { nokkel: "kpi_avvik", bredde: "smal", synlig: true },
      { nokkel: "oppgaver", bredde: "halv", synlig: true },
    ]);
  });

  it("leser v1-formatet (key/size)", () => {
    const o = lesOppsett(JSON.stringify([{ key: "avvik", size: "m" }]))!;
    expect(o[0]).toEqual({ nokkel: "avvik", bredde: "halv", synlig: true });
  });

  it("legger kort som mangler til som skjulte, så nye kort ikke dukker opp hos den som har tilpasset", () => {
    const o = lesOppsett(JSON.stringify([{ nokkel: "frister", storrelse: "m" }]))!;
    expect(synlige(o)).toEqual(["frister"]);
    expect(o).toHaveLength(WIDGETDEFS.length);
    expect(new Set(o.map((x) => x.nokkel)).size).toBe(WIDGETDEFS.length);
  });

  it("siler ukjente nøkler, duplikater og ugyldige bredder", () => {
    const o = lesOppsett(
      JSON.stringify([
        { nokkel: "finnes_ikke", storrelse: "s" },
        { nokkel: "frister", storrelse: "xl" },
        { nokkel: "frister", storrelse: "s" },
      ]),
    )!;
    expect(o[0]).toEqual({ nokkel: "frister", bredde: "halv", synlig: true });
    expect(o.filter((x) => x.nokkel === "frister")).toHaveLength(1);
  });

  it("gir null for tomt, ugyldig eller bare ukjente kort", () => {
    expect(lesOppsett(null)).toBeNull();
    expect(lesOppsett("[]")).toBeNull();
    expect(lesOppsett("ikke json")).toBeNull();
    expect(lesOppsett(JSON.stringify([{ nokkel: "finnes_ikke" }]))).toBeNull();
  });

  it("beholder et oppsett der alle kort er skjult med vilje", () => {
    const alleSkjult = standardoppsett().map((x) => ({ ...x, synlig: false }));
    const o = lesOppsett(JSON.stringify(alleSkjult))!;
    expect(o).not.toBeNull();
    expect(synlige(o)).toEqual([]);
  });
});

describe("flytting", () => {
  const o = [k("a"), k("b"), k("c")];

  it("flytter opp og ned", () => {
    expect(synlige(flytt(o, "b", -1))).toEqual(["b", "a", "c"]);
    expect(synlige(flytt(o, "b", 1))).toEqual(["a", "c", "b"]);
  });

  it("gjør ingenting øverst og nederst", () => {
    expect(flytt(o, "a", -1)).toBe(o);
    expect(flytt(o, "c", 1)).toBe(o);
  });

  it("hopper over skjulte kort, som beholder plassen sin", () => {
    const m = [k("a"), k("x", false), k("b")];
    const ut = flytt(m, "b", -1);
    expect(ut.map((x) => x.nokkel)).toEqual(["b", "x", "a"]);
    expect(ut[1]!.synlig).toBe(false);
  });

  it("hopper over kort som ikke vises fordi modulen er av", () => {
    const m = [k("a"), k("av"), k("b")];
    const ut = flytt(m, "b", -1, (x) => x.synlig && x.nokkel !== "av");
    expect(ut.map((x) => x.nokkel)).toEqual(["b", "av", "a"]);
  });

  it("flytter til en plass (håndtaket)", () => {
    expect(synlige(flyttTil(o, "a", 2))).toEqual(["b", "c", "a"]);
    expect(synlige(flyttTil(o, "c", -5))).toEqual(["c", "a", "b"]);
  });
});

describe("skjul og legg til", () => {
  it("skjul setter synlig=false og lar kortet ligge med bredden sin", () => {
    const o = settBredde([k("a"), k("b")], "a", "full");
    const ut = skjul(o, "a");
    expect(ut[0]).toEqual({ nokkel: "a", bredde: "full", synlig: false });
    expect(ut).toHaveLength(2);
  });

  it("legg til setter kortet nederst blant de synlige", () => {
    const o = [k("x", false), k("a"), k("y", false), k("b"), k("z", false)];
    const ut = leggTil(o, "x");
    expect(synlige(ut)).toEqual(["a", "b", "x"]);
    expect(ut.map((x) => x.nokkel)).toEqual(["a", "y", "b", "x", "z"]);
  });

  it("legg til når alt er skjult, gir kortet øverst", () => {
    const ut = leggTil([k("x", false), k("y", false)], "y");
    expect(ut.map((x) => x.nokkel)).toEqual(["y", "x"]);
    expect(synlige(ut)).toEqual(["y"]);
  });
});

// --- Lagring -------------------------------------------------------------------------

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
    await eier.query("DELETE FROM user_org_memberships WHERE org_id = $1", [id]);
    await eier.query("DELETE FROM organizations WHERE id = $1", [id]);
  }
  for (const id of ryddBruker.splice(0)) {
    await eier.query("DELETE FROM users WHERE id = $1", [id]);
  }
});

async function nyttMedlemskap(): Promise<{ orgId: string; brukerId: string }> {
  const orgId = `dashbord-${randomUUID()}`;
  await eier.query("INSERT INTO organizations (id, name, slug, active) VALUES ($1,$2,$3,true)", [
    orgId, "Dashbordlaget", orgId,
  ]);
  ryddOrg.push(orgId);
  const brukerId = randomUUID();
  await eier.query(
    `INSERT INTO users (id, name, email, role, active, email_verified, created_at, updated_at)
     VALUES ($1,'Dina',$2,'member',true,true,now(),now())`,
    [brukerId, `${brukerId}@driftiq.test`],
  );
  ryddBruker.push(brukerId);
  await eier.query(
    "INSERT INTO user_org_memberships (id, user_id, org_id, role) VALUES ($1,$2,$3,'visning')",
    [randomUUID(), brukerId, orgId],
  );
  return { orgId, brukerId };
}

describe("lagring", () => {
  it("lagrer skjulte kort og leser dem tilbake", async () => {
    const { orgId, brukerId } = await nyttMedlemskap();
    const o = skjul(standardoppsett(), "frister");
    await withOrg(orgId, (db) => settOppsett(db, orgId, brukerId, o));
    const lest = await withOrg(orgId, (db) => hentOppsett(db, orgId, brukerId));
    expect(lest).toEqual(o);
    expect(lest!.find((x) => x.nokkel === "frister")?.synlig).toBe(false);
  });

  it("tar imot det gamle formatet fra en fane som sto åpen over utrullingen", async () => {
    const { orgId, brukerId } = await nyttMedlemskap();
    await withOrg(orgId, (db) =>
      settOppsett(db, orgId, brukerId, [{ nokkel: "avvik", storrelse: "l" }]),
    );
    const lest = await withOrg(orgId, (db) => hentOppsett(db, orgId, brukerId));
    expect(lest![0]).toEqual({ nokkel: "avvik", bredde: "full", synlig: true });
  });

  it("leser et oppsett lagret i BL-137-formatet", async () => {
    const { orgId, brukerId } = await nyttMedlemskap();
    await eier.query(
      "UPDATE user_org_memberships SET dashboard_layout = $1 WHERE org_id = $2 AND user_id = $3",
      [JSON.stringify([{ nokkel: "oppgaver", storrelse: "m" }]), orgId, brukerId],
    );
    const lest = await withOrg(orgId, (db) => hentOppsett(db, orgId, brukerId));
    expect(synlige(lest!)).toEqual(["oppgaver"]);
  });

  it("null tilbakestiller til standard", async () => {
    const { orgId, brukerId } = await nyttMedlemskap();
    await withOrg(orgId, (db) => settOppsett(db, orgId, brukerId, standardoppsett()));
    await withOrg(orgId, (db) => settOppsett(db, orgId, brukerId, null));
    expect(await withOrg(orgId, (db) => hentOppsett(db, orgId, brukerId))).toBeNull();
  });
});
