/**
 * Oppstartssteget for tilgangsnivåene (BL-185). Kjøres ved hver oppstart av
 * `scripts/oppstart.ts`, etter SQL-migrasjonene, og er idempotent:
 *
 *   1. Standardnivåene fra `STANDARDNIVAER` skrives til `access_levels` (org_id NULL, id
 *      `std-<nøkkel>`) — radene og modulnivåene byttes ut hver gang, så en endring i lista
 *      i koden er en endring for alle kunder ved neste deploy.
 *   2. Medlemskap uten tilgangsnivå får det fra det gamle nivået: orgadmin → Kontoadmin,
 *      redigering → Styremedlem, visning → Varamedlem. Rører bare rader der
 *      `access_level_id` er NULL — altså ingen etter første kjøring.
 *
 * TypeScript og ikke SQL fordi lista er definert i koden (samme grunn som tavlemigrering.ts):
 * en SQL-kopi av standardnivåene ville vært en andre kilde som kunne drevet fra den første.
 */

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { withoutRls, type Db } from "../db/client";
import { accessLevelModules, accessLevels } from "../db/schema/tilgang";
import { userOrgMemberships } from "../db/schema/users";
import {
  FRA_GAMMELT_NIVA,
  STANDARDNIVAER,
  standardId,
  type Modultilgang,
  type Tilgangsmodul,
} from "./rettigheter";

export async function seedStandardnivaer(db: Db): Promise<void> {
  for (const n of STANDARDNIVAER) {
    const id = standardId(n.nokkel);
    await db
      .insert(accessLevels)
      .values({
        id,
        orgId: null,
        name: n.navn,
        description: n.beskrivelse,
        isStandard: true,
        isAdmin: n.def.kontoadmin,
      })
      .onConflictDoUpdate({
        target: accessLevels.id,
        set: {
          name: n.navn,
          description: n.beskrivelse,
          isStandard: true,
          isAdmin: n.def.kontoadmin,
          updatedAt: sql`now()`,
        },
      });
    await db.delete(accessLevelModules).where(eq(accessLevelModules.accessLevelId, id));
    const rader = (Object.entries(n.def.moduler) as Array<[Tilgangsmodul, Modultilgang]>)
      .filter(([, t]) => t.nivaa !== "ingen")
      .map(([module, t]) => ({
        accessLevelId: id,
        module,
        level: t.nivaa,
        seesSensitive: t.serSensitive,
      }));
    if (rader.length > 0) await db.insert(accessLevelModules).values(rader);
  }
}

/** Fyller `access_level_id` fra det gamle nivået. Returnerer antall medlemskap som ble fylt. */
export async function fyllMedlemskap(db: Db): Promise<number> {
  let fylt = 0;
  for (const [gammelt, nytt] of Object.entries(FRA_GAMMELT_NIVA)) {
    const r = await db
      .update(userOrgMemberships)
      .set({ accessLevelId: standardId(nytt) })
      .where(
        and(
          isNull(userOrgMemberships.accessLevelId),
          inArray(userOrgMemberships.role, [gammelt as "orgadmin" | "redigering" | "visning"]),
        ),
      )
      .returning({ id: userOrgMemberships.id });
    fylt += r.length;
  }
  return fylt;
}

export async function kjorTilgangsmigrering(): Promise<number> {
  return withoutRls("migrasjon", async (db) => {
    await seedStandardnivaer(db);
    return fyllMedlemskap(db);
  });
}
