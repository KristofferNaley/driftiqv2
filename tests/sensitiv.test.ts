/**
 * Sensitive saker gjennom lib-funksjonene (BL-185). Ingen v1-forgjenger.
 *
 * `tests/rls-tilgang.test.ts` viser at databasen skjuler radene. Her er resten av kjeden,
 * kjørt slik et endepunkt gjør det (`withOrg` MED bruker): merkingen logges uten tittel,
 * lister og søk ser dem ikke, antallet skjulte kommer uten innhold, og varsler om en
 * sensitiv sak går bare til den som ser den.
 */

import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Pool, type PoolClient } from "pg";
import { lukkPooler, withOrg } from "../src/db/client";
import { anonymAktor } from "../src/lib/aktor";
import { hentAvvik, opprettAvvik } from "../src/lib/avvik";
import { standardId } from "../src/lib/rettigheter";
import { settSensitiv, skjulteSensitive } from "../src/lib/sensitiv";
import { hentGlobaltSok } from "../src/lib/sok";
import { mottakere } from "../src/lib/varsler";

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
    await eier.query("DELETE FROM deviation_logs WHERE deviation_id IN (SELECT id FROM deviations WHERE org_id = $1)", [id]);
    await eier.query("DELETE FROM deviations WHERE org_id = $1", [id]);
    await eier.query("DELETE FROM user_org_memberships WHERE org_id = $1", [id]);
    await eier.query("DELETE FROM organizations WHERE id = $1", [id]);
  }
  for (const id of ryddBruker.splice(0)) await eier.query("DELETE FROM users WHERE id = $1", [id]);
});

async function oppsett() {
  const org = `sensitiv-${randomUUID()}`;
  await eier.query("INSERT INTO organizations (id, name, slug, active) VALUES ($1,'Sensitivlaget',$1,true)", [org]);
  ryddOrg.push(org);
  const bruker = async (niva: string, varsel = false) => {
    const id = randomUUID();
    await eier.query(
      `INSERT INTO users (id, name, email, role, active, email_verified, created_at, updated_at)
       VALUES ($1,$2,$3,'member',true,true,now(),now())`,
      [id, `Bruker ${niva}`, `${id}@driftiq.test`],
    );
    ryddBruker.push(id);
    await eier.query(
      `INSERT INTO user_org_memberships (id, user_id, org_id, role, access_level_id, notification_prefs)
       VALUES ($1,$2,$3,'visning',$4,$5)`,
      [randomUUID(), id, org, standardId(niva as "styremedlem"), varsel ? JSON.stringify({ contract_expiring: true }) : null],
    );
    return { navn: `Bruker ${niva}`, brukerId: id };
  };
  return { org, styre: await bruker("styremedlem", true), vara: await bruker("varamedlem", true), revisor: await bruker("revisor", true) };
}

describe("sensitive saker gjennom lib-laget", () => {
  it("merking skjuler saken for den uten tilgang, også i søk, og logges uten tittel", async () => {
    const { org, styre, vara } = await oppsett();
    const avvik = await withOrg(org, (db) =>
      opprettAvvik(db, org, anonymAktor("Kari"), { title: "Klage på støy fra leil. 204" }),
    );
    await withOrg(org, (db) => settSensitiv(db, org, "avvik", avvik.id, true, styre), {
      brukerId: styre.brukerId!,
    });

    const somVara = <T>(fn: Parameters<typeof withOrg<T>>[1]) => withOrg(org, fn, { brukerId: vara.brukerId! });
    const somStyre = <T>(fn: Parameters<typeof withOrg<T>>[1]) => withOrg(org, fn, { brukerId: styre.brukerId! });

    const liste = await somVara((db) => hentAvvik(db, org, {}));
    expect(JSON.stringify(liste)).not.toMatch(/støy/);
    expect(await somVara((db) => skjulteSensitive(db, "avvik"))).toBe(1);
    expect(JSON.stringify(await somVara((db) => hentGlobaltSok(db, org, "støy")))).not.toMatch(/204/);

    expect(JSON.stringify(await somStyre((db) => hentAvvik(db, org, {})))).toMatch(/støy/);
    expect(await somStyre((db) => skjulteSensitive(db, "avvik"))).toBe(0);

    const { rows } = await eier.query("SELECT event FROM audit_events WHERE org_id = $1", [org]);
    const logg = rows.map((r) => r.event).join("\n");
    expect(logg).toMatch(/Merket avvik #\d+ som sensitiv/);
    expect(logg).not.toMatch(/støy/);
  });

  it("en sak man ikke ser, kan heller ikke avmerkes", async () => {
    const { org, styre, vara } = await oppsett();
    const avvik = await withOrg(org, (db) => opprettAvvik(db, org, anonymAktor("Kari"), { title: "Skadesak" }));
    await withOrg(org, (db) => settSensitiv(db, org, "avvik", avvik.id, true, styre), { brukerId: styre.brukerId! });
    await expect(
      withOrg(org, (db) => settSensitiv(db, org, "avvik", avvik.id, false, vara), { brukerId: vara.brukerId! }),
    ).rejects.toThrow(/ikke funnet/);
  });

  it("varsler går bare til dem med tilgang til modulen", async () => {
    const { org, styre, vara, revisor } = await oppsett();
    const til = await withOrg(org, (db) => mottakere(db, org, "contract_expiring", "kontrakter.se"));
    const ider = til.map((m) => m.id).sort();
    expect(ider).toEqual([styre.brukerId, vara.brukerId, revisor.brukerId].sort());
    // Revisor har ikke Ser sensitive i Kontrakter; styret har.
    expect(til.find((m) => m.id === revisor.brukerId)?.tilgang?.moduler.kontrakter.serSensitive).toBe(false);
    expect(til.find((m) => m.id === styre.brukerId)?.tilgang?.moduler.kontrakter.serSensitive).toBe(true);

    const oppgaver = await withOrg(org, (db) => mottakere(db, org, "contract_expiring", "oppgaver.se"));
    expect(oppgaver.map((m) => m.id)).not.toContain(revisor.brukerId);
  });
});
