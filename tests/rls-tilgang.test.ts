/**
 * RLS for modultilgang og sensitive saker (BL-185). Ingen v1-forgjenger.
 *
 * Tyngdepunktet er at håndhevingen ligger i DATABASEN: spørringene her går rett mot
 * approllen med `app.org_id`/`app.user_id` satt — ingen rute, ingen gate, ingen
 * applikasjonsfilter. En bruker med Ingen i en modul skal få null rader, og en sensitiv sak
 * skal være borte for den som ikke har «Ser sensitive», også i barnetabellene.
 *
 * Til slutt: SQL-utregningen (`rls_modultilgang`) skal gi samme svar som `beregnTilgang`
 * for hver modul — to implementasjoner av samme regel er bare trygt hvis en test binder dem.
 */

import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Pool, type PoolClient } from "pg";
import { appPool, lukkPooler, withOrg } from "../src/db/client";
import { MODULTABELLER, DELTE_TABELLER, SENSITIVE_TABELLER } from "../src/db/rls/tilgang";
import { BARNETABELLER, DIREKTE_TABELLER } from "../src/db/rls/tables";
import { DRIFTSMODULER, standardId } from "../src/lib/rettigheter";
import { lesTilgang } from "../src/lib/tilgang";
import type { UserOrgMembership } from "../src/db/schema/users";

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
    await eier.query("DELETE FROM deviation_logs WHERE deviation_id IN (SELECT id FROM deviations WHERE org_id = $1)", [id]);
    await eier.query("DELETE FROM deviation_attachments WHERE org_id = $1", [id]);
    await eier.query("DELETE FROM deviations WHERE org_id = $1", [id]);
    await eier.query("DELETE FROM log_entries WHERE org_id = $1", [id]);
    await eier.query("DELETE FROM contracts WHERE org_id = $1", [id]);
    await eier.query("DELETE FROM vendors WHERE org_id = $1", [id]);
    await eier.query("DELETE FROM support_access_log WHERE org_id = $1", [id]);
    await eier.query("DELETE FROM user_org_memberships WHERE org_id = $1", [id]);
    await eier.query("DELETE FROM organizations WHERE id = $1", [id]);
  }
  for (const id of ryddBruker.splice(0)) {
    await eier.query("DELETE FROM users WHERE id = $1", [id]);
  }
});

async function nyOrg(): Promise<string> {
  const id = `rlstilgang-${randomUUID()}`;
  await eier.query("INSERT INTO organizations (id, name, slug, active) VALUES ($1,$2,$3,true)", [id, "RLS-laget", id]);
  ryddOrg.push(id);
  return id;
}

async function nyBruker(rolle = "member"): Promise<string> {
  const id = randomUUID();
  await eier.query(
    `INSERT INTO users (id, name, email, role, active, email_verified, created_at, updated_at)
     VALUES ($1,'RLS',$2,$3,true,true,now(),now())`,
    [id, `${id}@driftiq.test`, rolle],
  );
  ryddBruker.push(id);
  return id;
}

async function medlem(brukerId: string, orgId: string, nivaId: string, gyldigTil?: string) {
  const id = randomUUID();
  await eier.query(
    "INSERT INTO user_org_memberships (id, user_id, org_id, role, access_level_id, valid_until) VALUES ($1,$2,$3,'visning',$4,$5)",
    [id, brukerId, orgId, nivaId, gyldigTil ?? null],
  );
  return id;
}

async function unntak(medlemskapId: string, modul: string, nivaa: string, sens = false) {
  await eier.query(
    "INSERT INTO membership_overrides (membership_id, module, level, sees_sensitive) VALUES ($1,$2,$3,$4)",
    [medlemskapId, modul, nivaa, sens],
  );
}

/** To avvik (ett sensitivt, med journal og vedlegg), én logglinje og én kontrakt. */
async function saker(orgId: string) {
  const vanlig = randomUUID();
  const sensitiv = randomUUID();
  await eier.query(
    `INSERT INTO deviations (id, org_id, number, title, reported_by, sensitive)
     VALUES ($1,$3,1,'Defekt lys','Kari',false), ($2,$3,2,'Klage mellom naboer','Kari',true)`,
    [vanlig, sensitiv, orgId],
  );
  await eier.query(
    "INSERT INTO deviation_logs (id, deviation_id, changed_by, event) VALUES ($1,$2,'Kari','Meldt'), ($3,$4,'Kari','Meldt')",
    [randomUUID(), vanlig, randomUUID(), sensitiv],
  );
  await eier.query(
    `INSERT INTO deviation_attachments (id, org_id, deviation_id, filename, original_name, uploaded_by)
     VALUES ($1,$2,$3,'x.jpg','x.jpg','Kari')`,
    [randomUUID(), orgId, sensitiv],
  );
  await eier.query(
    "INSERT INTO log_entries (id, org_id, title, entry_date, created_by) VALUES ($1,$2,'Byttet pære',current_date,'Kari')",
    [randomUUID(), orgId],
  );
  const leverandor = randomUUID();
  await eier.query("INSERT INTO vendors (id, org_id, name) VALUES ($1,$2,'Heis AS')", [leverandor, orgId]);
  await eier.query("INSERT INTO contracts (id, org_id, vendor_id, title) VALUES ($1,$2,$3,'Heis')", [
    randomUUID(),
    orgId,
    leverandor,
  ]);
}

/** Antall rader approllen ser, rett i databasen — ingen rute, ingen applikasjonsfilter. */
async function ser(orgId: string, brukerId: string | null, sql: string): Promise<number> {
  const c = await appPool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT set_config('app.org_id', $1, true)", [orgId]);
    if (brukerId) await c.query("SELECT set_config('app.user_id', $1, true)", [brukerId]);
    const { rows } = await c.query(sql);
    await c.query("COMMIT");
    return Number(rows[0].n);
  } finally {
    c.release();
  }
}

const AVVIK = "SELECT count(*) AS n FROM deviations";

describe("modultilgang i RLS", () => {
  it("Ingen i en modul gir null rader ved direkte spørring", async () => {
    const org = await nyOrg();
    await saker(org);
    const b = await nyBruker();
    await medlem(b, org, standardId("revisor")); // Lese i Økonomi, Dokumentarkiv, Kontrakter

    expect(await ser(org, b, AVVIK)).toBe(0);
    expect(await ser(org, b, "SELECT count(*) AS n FROM deviation_logs")).toBe(0);
    expect(await ser(org, b, "SELECT count(*) AS n FROM log_entries")).toBe(0);
    expect(await ser(org, b, "SELECT count(*) AS n FROM contracts")).toBe(1);
  });

  it("et unntak åpner eller stenger én modul", async () => {
    const org = await nyOrg();
    await saker(org);
    const b = await nyBruker();
    const m = await medlem(b, org, standardId("revisor"));
    await unntak(m, "avvik", "lese");
    await unntak(m, "kontrakter", "ingen");
    expect(await ser(org, b, AVVIK)).toBe(1); // det sensitive er skjult
    expect(await ser(org, b, "SELECT count(*) AS n FROM contracts")).toBe(0);
  });

  it("etter sluttdatoen ser brukeren ingenting", async () => {
    const org = await nyOrg();
    await saker(org);
    const b = await nyBruker();
    await medlem(b, org, standardId("styremedlem"), "2020-01-01");
    expect(await ser(org, b, AVVIK)).toBe(0);
  });

  it("uten bruker i konteksten gjelder bare org-isolasjonen (jobber, skjerm)", async () => {
    const org = await nyOrg();
    await saker(org);
    expect(await ser(org, null, AVVIK)).toBe(2);
  });

  it("en bruker som ikke er medlem ser ingenting, selv med org satt", async () => {
    const org = await nyOrg();
    await saker(org);
    const fremmed = await nyBruker();
    expect(await ser(org, fremmed, AVVIK)).toBe(0);
  });
});

describe("sensitive saker i RLS", () => {
  it("er usynlige uten Ser sensitive — også journal og vedlegg", async () => {
    const org = await nyOrg();
    await saker(org);
    const vara = await nyBruker();
    const styre = await nyBruker();
    await medlem(vara, org, standardId("varamedlem"));
    await medlem(styre, org, standardId("styremedlem"));

    expect(await ser(org, vara, AVVIK)).toBe(1);
    expect(await ser(org, vara, "SELECT count(*) AS n FROM deviation_logs")).toBe(1);
    expect(await ser(org, vara, "SELECT count(*) AS n FROM deviation_attachments")).toBe(0);
    expect(await ser(org, vara, "SELECT count(*) AS n FROM deviations WHERE title ILIKE '%naboer%'")).toBe(0);

    expect(await ser(org, styre, AVVIK)).toBe(2);
    expect(await ser(org, styre, "SELECT count(*) AS n FROM deviation_attachments")).toBe(1);
  });

  it("antallet skjulte gis uten innhold, og bare til den som ikke ser dem", async () => {
    const org = await nyOrg();
    await saker(org);
    const vara = await nyBruker();
    const styre = await nyBruker();
    const revisor = await nyBruker();
    await medlem(vara, org, standardId("varamedlem"));
    await medlem(styre, org, standardId("styremedlem"));
    await medlem(revisor, org, standardId("revisor"));
    const skjulte = "SELECT rls_skjulte_sensitive('deviations') AS n";
    expect(await ser(org, vara, skjulte)).toBe(1);
    expect(await ser(org, styre, skjulte)).toBe(0);
    expect(await ser(org, revisor, skjulte)).toBe(0); // ser ikke modulen i det hele tatt
  });

  it("uten Ser sensitive kan en sak verken merkes sensitiv eller endres når den er det", async () => {
    const org = await nyOrg();
    await saker(org);
    const vara = await nyBruker();
    const m = await medlem(vara, org, standardId("varamedlem"));
    await unntak(m, "avvik", "redigere");
    const c = await appPool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.org_id', $1, true)", [org]);
      await c.query("SELECT set_config('app.user_id', $1, true)", [vara]);
      // Den sensitive raden er usynlig — UPDATE treffer null rader.
      const r = await c.query("UPDATE deviations SET title = 'x' WHERE sensitive");
      expect(r.rowCount).toBe(0);
      // Å merke en synlig sak sensitiv bryter WITH CHECK.
      await expect(c.query("UPDATE deviations SET sensitive = true")).rejects.toThrow(/row-level security/);
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  });

  it("plattformadmin i support-modus ser modulene, men ikke sensitive saker", async () => {
    const org = await nyOrg();
    await saker(org);
    const pa = await nyBruker("superadmin");
    await eier.query(
      `INSERT INTO support_access_log (id, superadmin_id, org_id, reason, started_at, expires_at)
       VALUES ($1,$2,$3,'test',now(), now() + interval '1 hour')`,
      [randomUUID(), pa, org],
    );
    expect(await ser(org, pa, AVVIK)).toBe(1);
    expect(await ser(org, pa, "SELECT count(*) AS n FROM contracts")).toBe(1);
  });
});

describe("registeret", () => {
  it("hver tenanttabell er enten modultabell eller delt med grunn", () => {
    const alle = [...DIREKTE_TABELLER, ...Object.keys(BARNETABELLER)];
    const udekket = alle.filter((t) => !(t in MODULTABELLER) && !(t in DELTE_TABELLER));
    expect(udekket).toEqual([]);
  });

  it("hver sensitiv tabell har kolonnen og er en modultabell i samme modul", async () => {
    for (const [t, modul] of Object.entries(SENSITIVE_TABELLER)) {
      expect(MODULTABELLER[t], t).toBe(modul);
      const { rows } = await eier.query(
        "SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = 'sensitive'",
        [t],
      );
      expect(rows.length, t).toBe(1);
    }
  });
});

describe("SQL og TypeScript regner likt", () => {
  it("rls_modultilgang = beregnTilgang for nivå, unntak og sluttdato", async () => {
    const org = await nyOrg();
    const tilfeller: Array<{ niva: string; unntak?: [string, string, boolean][]; gyldigTil?: string }> = [
      { niva: "kontoadmin" },
      { niva: "styremedlem" },
      { niva: "varamedlem" },
      { niva: "vaktmester", unntak: [["okonomi", "lese", true], ["avvik", "lese", false]] },
      { niva: "forretningsforer", unntak: [["dokumentarkiv", "ingen", false]] },
      { niva: "revisor", gyldigTil: "2099-12-31" },
      { niva: "styremedlem", gyldigTil: "2020-01-01" },
    ];
    for (const t of tilfeller) {
      const b = await nyBruker();
      const m = await medlem(b, org, standardId(t.niva as "kontoadmin"), t.gyldigTil);
      for (const [modul, nivaa, sens] of t.unntak ?? []) await unntak(m, modul, nivaa, sens);

      const { rows } = await eier.query<UserOrgMembership>(
        `SELECT id, user_id AS "userId", org_id AS "orgId", role, access_level_id AS "accessLevelId",
                valid_until::text AS "validUntil" FROM user_org_memberships WHERE id = $1`,
        [m],
      );
      const ts = await withOrg(org, (db) => lesTilgang(db, rows[0]!));

      for (const modul of DRIFTSMODULER) {
        const c = await appPool.connect();
        try {
          await c.query("BEGIN");
          await c.query("SELECT set_config('app.org_id', $1, true)", [org]);
          await c.query("SELECT set_config('app.user_id', $1, true)", [b]);
          const { rows: sql } = await c.query("SELECT * FROM rls_modultilgang($1)", [modul]);
          await c.query("COMMIT");
          const forventet = ts?.moduler[modul] ?? { nivaa: "ingen", serSensitive: false };
          const fra = sql[0] ?? { nivaa: 0, ser_sensitive: false };
          expect(
            { nivaa: ["ingen", "lese", "redigere"][fra.nivaa], serSensitive: fra.ser_sensitive },
            `${t.niva} ${modul}`,
          ).toEqual(forventet);
        } finally {
          c.release();
        }
      }
    }
  });
});
