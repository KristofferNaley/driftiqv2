import { boolean, date, index, pgEnum, pgTable, text, timestamp, unique, varchar } from "drizzle-orm/pg-core";
import { organizations } from "./organizations";
import { accessLevels } from "./tilgang";

/**
 * PLATTFORMAKSEN — hvem brukeren er i DriftIQ, uavhengig av organisasjon.
 * Ikke det samme som hva de får lov til inne i en kunde; det er `accessLevelEnum`.
 */
export const roleEnum = pgEnum("roleenum", [
  "superadmin",
  "admin",
  "member",
  "vendor",
  "kontoansvarlig",
]);

/**
 * TILGANGSAKSEN — hva en bruker kan gjøre inne i ÉN organisasjon. Tre nivåer, stigende.
 *
 * - `orgadmin`: alt i driftsmodulene + Brukere, Innstillinger, Fakturering.
 * - `redigering`: opprette, endre og kvittere ut i driftsmodulene. Ser ikke kontosidene.
 * - `visning`: ser alt innhold og kan melde avvik, men endrer ingenting.
 */
export const accessLevelEnum = pgEnum("accesslevelenum", ["orgadmin", "redigering", "visning"]);

/**
 * Global bruker. Står i UNNTATT — innlogging skjer før org-kontekst finnes.
 *
 * `passwordHash` er borte fra v1: Better Auth eier legitimasjonen i `account`-tabellen.
 * Kolonnen gjenoppstår ikke her selv om migreringen leser den — den leses én gang, av
 * migreringsskriptet, og skrives inn i Better Auths eget skjema.
 */
export const users = pgTable("users", {
  id: varchar("id").primaryKey(),
  /** Arv fra før multi-org, nullbar. Reell tilgang styres av userOrgMemberships. */
  orgId: varchar("org_id").references(() => organizations.id),
  name: varchar("name").notNull(),
  email: varchar("email").notNull().unique(),
  phone: varchar("phone"),
  role: roleEnum("role").notNull().default("member"),
  active: boolean("active").notNull().default(true),
  /** Sist vellykkede innlogging — ETT felt, ikke en logg (BL-121). */
  lastLoginAt: timestamp("last_login_at"),
  /**
   * Agentkonto: en bruker som er medlem hos kunden for testing eller automatisering, ikke et
   * styremedlem (f.eks. `agent@driftiq.no` i demo-orgene). Teller ikke som kundens bruker i
   * onboarding, «sist aktiv» eller kundehelse — samme unntak som plattformrollene, se
   * `lib/kundebrukere.ts`. Settes fra kundens Tilgang-fane i panelet (BL-180/BL-182).
   */
  isAgent: boolean("is_agent").notNull().default(false),

  // --- Påkrevd av Better Auth. Biblioteket peker på DENNE tabellen, ikke en egen `user`. ---
  emailVerified: boolean("email_verified").notNull().default(false),
  /**
   * Profilbilde-URL. v1 lagret sti + filnavn i `avatar_path`/`avatar_name` og lekket aldri
   * stien til frontend — filnavnet var selve tilgangsnøkkelen. Den modellen kommer tilbake
   * når filhåndteringen portes; feltet her er Better Auths, ikke erstatningen.
   */
  image: text("image"),
  /** Settes av twoFactor-pluginen når brukeren har bekreftet sin første TOTP-kode. */
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * Selve tilgangstabellen. Står i UNNTATT — org-velgeren må lese medlemskap på tvers.
 *
 * `uq_user_org` er IKKE valgfri. v1 har den; jeg glemte den i porten, og resultatet var to
 * medlemskapsrader for samme person i samme org — brukeren sto to ganger i lista, med hvert
 * sitt tilgangsnivå. Applikasjonskoden sjekker for duplikat ved invitasjon, men
 * migreringsskriptet gjorde ikke det, og en sjekk i koden er uansett ikke en garanti.
 */
export const userOrgMemberships = pgTable(
  "user_org_memberships",
  {
    id: varchar("id").primaryKey(),
    userId: varchar("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orgId: varchar("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /**
     * Det gamle nivået fra før BL-185. Holdes i takt med `accessLevelId` (orgadmin ⇔
     * Kontoadmin, ellers redigering/visning etter om nivået redigerer noe) til alle lesere
     * er over på tilgangsnivået, og fjernes da i en egen migrasjon. Styrer IKKE tilgangen.
     */
    role: accessLevelEnum("role").notNull().default("visning"),
    /**
     * Tilgangsnivået (BL-185). Nullbar bare fordi kolonnen kom etter radene: oppstarten
     * fyller den fra `role` (`lib/tilgangsmigrering.ts`), og alt som oppretter medlemskap
     * setter den. Står den likevel tom, regnes nivået ut fra `role` som før.
     */
    accessLevelId: varchar("access_level_id").references(() => accessLevels.id),
    /** Siste dag tilgangen gjelder, inklusiv. NULL = løpende. */
    validUntil: date("valid_until"),
    /** Ren beskrivelse — styrer ingenting. Nivået over er det eneste som gjelder. */
    title: varchar("title"),
    /**
     * Varselinnstillinger som JSON. Fri tekst, ikke `jsonb` — v1 valgte `Text`, og
     * migreringen kopierer verdien ordrett. Les den gjennom `lesPrefs` i `lib/varsler.ts`,
     * aldri direkte: nøkler som mangler skal falle tilbake til standardene.
     */
    notificationPrefs: text("notification_prefs"),
    /**
     * Dashbordets widget-oppsett: JSON-liste `[{"key": …, "size": …}]`.
     *
     * Ligger på MEDLEMSKAPET, ikke på brukeren: samme person kan sitte i flere lag og vil
     * ha ulikt oppsett i hvert — et lag med parkering og et uten har ikke samme forside.
     *
     * NULL = ikke tilpasset ⇒ standardoppsettet, som utledes av hvilke moduler laget har.
     * Nøklene valideres mot en hviteliste ved skriving; se lib/dashbordoppsett.ts.
     */
    dashboardLayout: text("dashboard_layout"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (t) => [
    unique("uq_user_org").on(t.userId, t.orgId),
    index("idx_memberships_access_level").on(t.accessLevelId),
  ],
);

export type User = typeof users.$inferSelect;
export type UserOrgMembership = typeof userOrgMemberships.$inferSelect;
