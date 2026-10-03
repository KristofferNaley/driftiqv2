/**
 * RLS for modultilgang og sensitive saker (BL-185). Ligger oppå tenantisolasjonen i
 * `tables.ts`: en policy er `<tenant> AND <modul> AND <sensitiv>`.
 *
 * ## Når gjelder det
 *
 * Bare når `app.user_id` er satt — `withOrg(orgId, fn, { brukerId })`, som `orgRute` alltid
 * gjør. Uten bruker (bakgrunnsjobber, skjermen, webhooks) gjelder bare org-isolasjonen,
 * som før. Plattformadmin med aktiv support-sesjon har Redigere overalt, men ser sensitive
 * saker bare hvis `SUPPORT_SER_SENSITIVE` sier det — samme konstant som tilgangsgaten.
 *
 * ## Ett oppslag per spørring
 *
 * Funksjonene er `STABLE` og kalles som skalare underspørringer — `(SELECT rls_les('avvik'))`
 * — som Postgres løfter ut til en initPlan og evaluerer ÉN gang per spørring, ikke per rad.
 * Oppslagene treffer `uq_user_org` (user_id, org_id) og primærnøklene på unntak og
 * modulnivå. `SECURITY DEFINER` fordi approllen ikke skal trenge å lese andre brukeres
 * medlemskap selv for å få svaret om sin egen tilgang.
 *
 * Utregningen er den samme som `beregnTilgang` i `lib/rettigheter.ts`: nivå → unntak →
 * sluttdato (inklusiv, norsk dato). `tests/rls-tilgang.test.ts` sammenligner de to.
 *
 * ## Skriving
 *
 * `WITH CHECK` krever tenant og sensitiv, ikke modul: en utkvittering med avvik oppretter en
 * rad i Avvik på vegne av Oppgaver, og rutegaten avgjør allerede hvem som får skrive. En
 * bruker uten «Ser sensitive» kan ikke skrive en rad som sensitiv.
 */

import { SUPPORT_SER_SENSITIVE, type Tilgangsmodul } from "../../lib/rettigheter";
import { ORG } from "./tables";

/**
 * Tabellene hver modul eier. En bruker med Ingen i modulen får null rader fra dem.
 *
 * Bevisst UTENFOR: tabeller flere moduler slår opp i som referanse — `vendors` (navnet på
 * en oppgave, kontrakt eller logglinje), `units`, `audit_events` (gates av Kontoadmin-ruta),
 * `org_webhooks` (Kontoadmin), `feedback_reports`. Å skjule leverandørnavnet på en
 * kontrakt for en revisor uten Leverandører ville gitt «—» uten forklaring. Se
 * `DELTE_TABELLER`; `tests/rls-tilgang.test.ts` krever at hver tenanttabell står i én av dem.
 */
export const MODULTABELLER: Readonly<Record<string, Tilgangsmodul>> = {
  tasks: "tasks", task_checklist_items: "tasks", completions: "tasks",
  completion_checklist_results: "tasks", completion_photos: "tasks",

  deviations: "avvik", deviation_attachments: "avvik", deviation_logs: "avvik",
  deviation_treatments: "avvik",

  log_entries: "driftslogg",

  ai_conversations: "ai_radgiver", ai_messages: "ai_radgiver", ai_usage_daily: "ai_radgiver",

  board_screens: "oppslagstavle", board_posts: "oppslagstavle", board_events: "oppslagstavle",
  board_settings: "oppslagstavle", board_contacts: "oppslagstavle", board_blocks: "oppslagstavle",
  board_placements: "oppslagstavle", board_post_pages: "oppslagstavle",
  bir_settings: "oppslagstavle", bir_pickups: "oppslagstavle",

  annual_events: "arshjul",

  building_elements: "vedlikehold", element_documents: "vedlikehold",
  element_services: "vedlikehold", unit_works: "vedlikehold", unit_work_documents: "vedlikehold",

  hms_goals: "internkontroll", hms_goal_approvals: "internkontroll",
  hms_sub_goals: "internkontroll", hazards: "internkontroll", hazard_actions: "internkontroll",
  safety_rounds: "internkontroll", safety_round_items: "internkontroll",
  safety_round_participants: "internkontroll", safety_round_checklists: "internkontroll",
  safety_round_checklist_items: "internkontroll", risk_reviews: "internkontroll",
  risk_review_items: "internkontroll", hms_responsibilities: "internkontroll",
  hms_evaluations: "internkontroll",

  routines: "rutiner", routine_versions: "rutiner", routine_steps: "rutiner",

  contracts: "kontrakter", contract_price_history: "kontrakter",

  document_folders: "dokumentarkiv", documents: "dokumentarkiv",

  parking_spots: "parkering", parking_leases: "parkering", parking_waitlist: "parkering",
  easee_settings: "parkering", easee_chargers: "parkering", easee_charger_usage: "parkering",
  easee_charger_hours: "parkering", easee_sessions: "parkering", easee_price_plans: "parkering",

  unit_owners: "okonomi", budgets: "okonomi", budget_lines: "okonomi",
  unit_fee_rates: "okonomi", fee_runs: "okonomi", fee_run_lines: "okonomi",
  supplier_invoices: "okonomi", fiken_connections: "okonomi", fiken_purchases: "okonomi",
  charging_runs: "okonomi", charging_run_lines: "okonomi",

  vendor_contacts: "leverandorer", vendor_access_items: "leverandorer",
  vendor_notes: "leverandorer", unloc_settings: "leverandorer", vendor_unloc_keys: "leverandorer",
};

/** Tenanttabeller som med vilje IKKE gates på modul — med grunn. */
export const DELTE_TABELLER: Readonly<Record<string, string>> = {
  vendors: "leverandørnavnet vises på oppgaver, kontrakter, logg og fakturaer",
  units: "enhetene vises i nesten alle moduler",
  audit_events: "hendelsesloggen gates av Kontoadmin-ruta; skrives fra alle moduler",
  org_webhooks: "Kontoadmin-oppsett; leses av varslingen uten bruker",
  feedback_reports: "brukerens egne innmeldinger, på tvers av moduler",
  feedback_messages: "barnetabell av feedback_reports",
};

/** Sakstabellene med `sensitive`-kolonnen, og modulen «Ser sensitive» gjelder i. */
export const SENSITIVE_TABELLER: Readonly<Record<string, Tilgangsmodul>> = {
  deviations: "avvik",
  log_entries: "driftslogg",
  hazards: "internkontroll",
  safety_rounds: "internkontroll",
  hms_evaluations: "internkontroll",
  contracts: "kontrakter",
  documents: "dokumentarkiv",
  supplier_invoices: "okonomi",
};

/**
 * Barnetabeller med EGEN `org_id` (altså ikke EXISTS mot forelderen i tables.ts) som må
 * arve forelderens sensitivitet: raden er synlig bare når forelderen er det. Policyen på
 * forelderen gjelder også inne i EXISTS, så det er nok å kreve at forelderen finnes.
 * Barnetabellene i `BARNETABELLER` arver allerede gjennom sin EXISTS.
 */
export const SENSITIVE_BARN: Readonly<Record<string, string>> = {
  deviation_attachments:
    "EXISTS (SELECT 1 FROM deviations p WHERE p.id = deviation_attachments.deviation_id)",
  hazard_actions: "EXISTS (SELECT 1 FROM hazards p WHERE p.id = hazard_actions.hazard_id)",
};

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * Funksjonene policyene kaller. Opprettes med CREATE OR REPLACE ved hver oppstart.
 *
 * `rls_modultilgang` gir (nivå 0–2, ser_sensitive) for innlogget bruker i aktiv org, eller
 * ingen rad. `rls_les`/`rls_sensitiv` er det policyene bruker; begge er sanne uten bruker.
 */
export const RLS_FUNKSJONER: readonly string[] = [
  `CREATE OR REPLACE FUNCTION rls_modultilgang(p_modul text)
   RETURNS TABLE (nivaa int, ser_sensitive boolean)
   LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
     WITH ktx AS (
       SELECT nullif(current_setting('app.user_id', true), '') AS uid,
              ${ORG} AS org,
              (now() AT TIME ZONE 'Europe/Oslo')::date AS idag
     ),
     medlem AS (
       SELECT m.id,
              coalesce(m.access_level_id, 'std-' || CASE m.role
                WHEN 'orgadmin' THEN 'kontoadmin'
                WHEN 'redigering' THEN 'styremedlem'
                ELSE 'varamedlem' END) AS niva_id
       FROM ktx
       JOIN user_org_memberships m ON m.user_id = ktx.uid AND m.org_id = ktx.org
       JOIN users u ON u.id = m.user_id
       WHERE u.role <> 'superadmin'
         AND (m.valid_until IS NULL OR m.valid_until >= ktx.idag)
     ),
     eff AS (
       SELECT coalesce(o.level, l.level, 'ingen') AS niva,
              coalesce(o.sees_sensitive, l.sees_sensitive, false) AS sens
       FROM medlem
       LEFT JOIN membership_overrides o
         ON o.membership_id = medlem.id AND o.module::text = p_modul
       LEFT JOIN access_level_modules l
         ON l.access_level_id = medlem.niva_id AND l.module::text = p_modul
     )
     SELECT CASE niva WHEN 'redigere' THEN 2 WHEN 'lese' THEN 1 ELSE 0 END,
            sens AND niva <> 'ingen'
     FROM eff
     UNION ALL
     SELECT 2, ${SUPPORT_SER_SENSITIVE ? "true" : "false"}
     FROM ktx JOIN users u ON u.id = ktx.uid
     WHERE u.role = 'superadmin'
       AND EXISTS (
         SELECT 1 FROM support_access_log s
         WHERE s.superadmin_id = u.id AND s.org_id = ktx.org
           AND s.ended_at IS NULL AND s.expires_at > now()
       )
     LIMIT 1
   $$`,
  `CREATE OR REPLACE FUNCTION rls_uten_bruker() RETURNS boolean
   LANGUAGE sql STABLE AS $$
     SELECT coalesce(current_setting('app.user_id', true), '') = ''
   $$`,
  `CREATE OR REPLACE FUNCTION rls_les(p_modul text) RETURNS boolean
   LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
     SELECT rls_uten_bruker()
         OR coalesce((SELECT nivaa >= 1 FROM rls_modultilgang(p_modul)), false)
   $$`,
  `CREATE OR REPLACE FUNCTION rls_sensitiv(p_modul text) RETURNS boolean
   LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
     SELECT rls_uten_bruker()
         OR coalesce((SELECT ser_sensitive FROM rls_modultilgang(p_modul)), false)
   $$`,
  /**
   * Antall sensitive saker i tabellen som innlogget bruker IKKE ser — til «N saker er skjult
   * fordi de er sensitive». Bare et tall: ingen tittel eller innhold forlater funksjonen.
   * Tabellnavnet sjekkes mot en hviteliste før det settes inn i SQL.
   */
  `CREATE OR REPLACE FUNCTION rls_skjulte_sensitive(p_tabell text) RETURNS integer
   LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
   DECLARE
     modul text;
     antall integer;
   BEGIN
     modul := CASE p_tabell
       ${Object.entries(SENSITIVE_TABELLER)
         .map(([t, m]) => `WHEN ${lit(t)} THEN ${lit(m)}`)
         .join("\n       ")}
     END;
     IF modul IS NULL THEN
       RAISE EXCEPTION 'rls_skjulte_sensitive: ukjent tabell %', p_tabell;
     END IF;
     IF rls_sensitiv(modul) OR NOT rls_les(modul) THEN
       RETURN 0;
     END IF;
     EXECUTE format('SELECT count(*) FROM %I WHERE org_id = $1 AND sensitive', p_tabell)
       INTO antall USING ${ORG};
     RETURN antall;
   END
   $$`,
];

/** Modul- og sensitivdelen av policyen for én tabell, eller null hvis tabellen er delt. */
export function tilgangsvilkar(tabell: string): { lese: string; skrive: string } | null {
  const modul = MODULTABELLER[tabell];
  if (!modul) return null;
  const deler = [`(SELECT rls_les(${lit(modul)}))`];
  const skrive: string[] = [];
  const sensModul = SENSITIVE_TABELLER[tabell];
  if (sensModul) {
    const s = `(NOT sensitive OR (SELECT rls_sensitiv(${lit(sensModul)})))`;
    deler.push(s);
    skrive.push(s);
  }
  const barn = SENSITIVE_BARN[tabell];
  if (barn) deler.push(barn);
  return { lese: deler.join(" AND "), skrive: skrive.join(" AND ") };
}
