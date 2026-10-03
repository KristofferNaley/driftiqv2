import {
  boolean,
  index,
  pgEnum,
  pgTable,
  primaryKey,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { MODULNIVAER, TILGANGSMODULER } from "../../lib/rettigheter";
import { organizations } from "./organizations";
import { userOrgMemberships } from "./users";

/**
 * Tilgangsnivåer og unntak (BL-185). Reglene og utregningen ligger i `lib/rettigheter.ts`;
 * dette er bare lagringen.
 *
 * Enumene speiler `TILGANGSMODULER` og `MODULNIVAER`. En ny modul er en oppføring der OG
 * `ALTER TYPE tilgangsmodulenum ADD VALUE` i en migrasjon — `tests/rettigheter.test.ts`
 * feiler hvis de to drifter (samme regel som selskapsform og fylker).
 */
export const tilgangsmodulEnum = pgEnum("tilgangsmodulenum", TILGANGSMODULER);
export const modulnivaEnum = pgEnum("modulnivaenum", MODULNIVAER);

/**
 * Et navngitt sett med nivå per modul. `org_id` NULL = standardnivå fra DriftIQ (seedes ved
 * oppstart fra `STANDARDNIVAER`, id `std-<nøkkel>`); ellers lagets eget.
 *
 * `is_admin` er bare sann for standardnivået Kontoadmin. Det er det ENESTE som gir
 * administrasjonsmodulene — et eget nivå kan aldri bli Kontoadmin, heller ikke ved kopi.
 */
export const accessLevels = pgTable(
  "access_levels",
  {
    id: varchar("id").primaryKey(),
    orgId: varchar("org_id").references(() => organizations.id, { onDelete: "cascade" }),
    name: varchar("name").notNull(),
    description: varchar("description"),
    isStandard: boolean("is_standard").notNull().default(false),
    isAdmin: boolean("is_admin").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_access_levels_org").on(t.orgId)],
);

/** Nivå per modul i ett tilgangsnivå. Mangler raden, er nivået «ingen». */
export const accessLevelModules = pgTable(
  "access_level_modules",
  {
    accessLevelId: varchar("access_level_id")
      .notNull()
      .references(() => accessLevels.id, { onDelete: "cascade" }),
    module: tilgangsmodulEnum("module").notNull(),
    level: modulnivaEnum("level").notNull(),
    seesSensitive: boolean("sees_sensitive").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.accessLevelId, t.module] })],
);

/**
 * Unntak: avvik fra tilgangsnivået for én modul på ett medlemskap. Én rad per modul.
 * Unntak beholdes når et eget nivå endres; de fjernes når brukeren bytter nivå (UI-et
 * spør først). Administrasjonsmodulene kan ikke ha unntak — avvises ved skriving og
 * ignoreres ved utregning.
 */
export const membershipOverrides = pgTable(
  "membership_overrides",
  {
    membershipId: varchar("membership_id")
      .notNull()
      .references(() => userOrgMemberships.id, { onDelete: "cascade" }),
    module: tilgangsmodulEnum("module").notNull(),
    level: modulnivaEnum("level").notNull(),
    seesSensitive: boolean("sees_sensitive").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.membershipId, t.module] })],
);

export type AccessLevel = typeof accessLevels.$inferSelect;
