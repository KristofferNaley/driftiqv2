/**
 * Sammenligner tilgang før og etter BL-185 for ALLE medlemskap i basen, rute for rute.
 *
 *   docker compose -p driftiqv2-test exec app npx tsx scripts/tilgang-sammenligning.ts
 *
 * «Før» er det gamle nivået på medlemskapet (`role`) mot kravet ruta hadde
 * (`lesing`/`redigering`/`admin`, snapshot i `tilgang-bl185-ruter.json`, hentet fra commit
 * 6f8beab). «Etter» er effektiv tilgang fra tilgangsnivå + unntak + sluttdato mot
 * rettigheten ruta har nå. Modulaktivering er lik på begge sider og tas ikke med.
 *
 * Skriver avvik per gammelt nivå og rettighet. Avslutter med kode 1 hvis noen har FÅTT
 * tilgang til noe — bortsett fra de to forventede (`avvik.meld`, `oppgaver.kvitter` for
 * Visning) — eller hvis en Kontoadmin har MISTET noe. Annen tapt tilgang listes, men feiler
 * ikke: den er villet (enhetsregisteret og Brreg-oppslaget er flyttet til Kontoadmin).
 *
 * Leser bare. Kjør mot en kopi når du vil se migreringen fra start (se docs/tilgang.md).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { lukkPooler, withoutRls } from "../src/db/client";
import { userOrgMemberships, users } from "../src/db/schema/users";
import { erRettighet, tillater, type Rettighet } from "../src/lib/rettigheter";
import { lesTilgang } from "../src/lib/tilgang";

type Rute = { rute: string; metode: string; for: "lesing" | "redigering" | "admin"; rettighet: string };

const FORVENTET_GEVINST: ReadonlySet<string> = new Set(["avvik.meld", "oppgaver.kvitter"]);

function gammelTillot(rolle: string, krav: Rute["for"]): boolean {
  if (krav === "lesing") return true;
  if (krav === "redigering") return rolle === "orgadmin" || rolle === "redigering";
  return rolle === "orgadmin";
}

async function main() {
  const ruter: Rute[] = JSON.parse(
    readFileSync(join(process.cwd(), "scripts", "tilgang-bl185-ruter.json"), "utf8"),
  );
  for (const r of ruter) {
    if (!erRettighet(r.rettighet)) throw new Error(`Ukjent rettighet i snapshot: ${r.rettighet}`);
  }

  const medlemskap = await withoutRls("migrasjon", (db) =>
    db
      .select({ m: userOrgMemberships, agent: users.isAgent })
      .from(userOrgMemberships)
      .innerJoin(users, eq(users.id, userOrgMemberships.userId)),
  );

  const perRolle = new Map<string, number>();
  const fikk = new Map<string, Set<string>>(); // "rolle rettighet" → medlemskap-id-er
  const mistet = new Map<string, Set<string>>();
  const utenNiva: string[] = [];
  const forventet = new Map<string, Set<string>>(); // rettighet → medlemskap som fikk den

  for (const { m } of medlemskap) {
    perRolle.set(m.role, (perRolle.get(m.role) ?? 0) + 1);
    if (!m.accessLevelId) utenNiva.push(m.id);
    const tilgang = await withoutRls("migrasjon", (db) => lesTilgang(db, m));

    for (const r of ruter) {
      const for_ = gammelTillot(m.role, r.for);
      const etter = tilgang ? tillater(tilgang, r.rettighet as Rettighet) : false;
      if (for_ === etter) continue;
      const nokkel = `${m.role} ${r.rettighet} (${r.metode} ${r.rute})`;
      const kart = etter ? fikk : mistet;
      if (!kart.has(nokkel)) kart.set(nokkel, new Set());
      kart.get(nokkel)!.add(m.id);
      if (etter && FORVENTET_GEVINST.has(r.rettighet)) {
        if (!forventet.has(r.rettighet)) forventet.set(r.rettighet, new Set());
        forventet.get(r.rettighet)!.add(m.id);
      }
    }
  }

  console.log(`Medlemskap: ${medlemskap.length} (${[...perRolle].map(([r, n]) => `${r}: ${n}`).join(", ")})`);
  console.log(`Agentkontoer: ${medlemskap.filter((x) => x.agent).length}`);
  console.log(`Uten tilgangsnivå etter migreringen: ${utenNiva.length}`);
  console.log(`Ruter i sammenligningen: ${ruter.length}\n`);

  const uventet = [...fikk].filter(([k]) => !FORVENTET_GEVINST.has(k.split(" ")[1]!));
  console.log(`FÅTT tilgang (uventet): ${uventet.length === 0 ? "ingen" : ""}`);
  for (const [k, ider] of uventet) console.log(`  ${k}: ${ider.size} medlemskap`);
  console.log(
    `FÅTT avvik.meld / oppgaver.kvitter (forventet for Visning): ` +
      `${forventet.get("avvik.meld")?.size ?? 0} / ${forventet.get("oppgaver.kvitter")?.size ?? 0} medlemskap`,
  );
  console.log(`\nMISTET tilgang: ${mistet.size === 0 ? "ingen" : ""}`);
  for (const [k, ider] of mistet) console.log(`  ${k}: ${ider.size} medlemskap`);

  const kontoadminMistet = [...mistet].filter(([k]) => k.startsWith("orgadmin "));
  if (uventet.length > 0 || kontoadminMistet.length > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => lukkPooler());
