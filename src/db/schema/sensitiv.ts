import { boolean, timestamp, varchar } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * «Sensitiv sak» (BL-185): kolonnene hver sakstabell i en modul med sensitive saker får.
 * En sensitiv rad er bare synlig for brukere med «Ser sensitive» i modulen — håndhevet i
 * RLS (`src/db/rls/tilgang.ts`), ikke bare i ruta.
 *
 * Hvem som merket, følger `Aktor`-regelen: navnet kopieres inn (historikken skal lese likt
 * etter navnebytte), id-en er søkenøkkelen og kan bli `null` når kontoen slettes. Selve
 * endringen logges også i hendelsesloggen, fra og til.
 *
 * En funksjon og ikke et objekt: hver tabell trenger sine egne kolonnebyggere.
 */
export function sensitivKolonner() {
  return {
    sensitive: boolean("sensitive").notNull().default(false),
    sensitiveSetBy: varchar("sensitive_set_by"),
    sensitiveSetByUserId: varchar("sensitive_set_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    sensitiveSetAt: timestamp("sensitive_set_at", { withTimezone: true }),
  };
}
