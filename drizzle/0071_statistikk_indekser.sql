-- BL-182: indekser med org_id først for Statistikk (og RLS-policyene, som filtrerer på
-- org_id i hver spørring). Før dette hadde ingen av modultabellene en btree på org_id —
-- bare fulltekstindeksene for søket — så hver telling ble seq scan på tvers av alle kunder.
--
-- Statistikk teller rader per kunde og tidspunkt (`lib/statistikk.ts`, REGISTRERINGER) med
-- `org_id = ANY(utvalget) AND tid >= fra`. (org_id, tid) dekker begge ledd. Håndskrevet SQL,
-- ikke skjemafiler, som indeksene i 0055: dette er ytelse, ikke modell.
-- `completions` har ingen org_id; den nås via tasks, så den får (task_id, completed_at).
CREATE INDEX IF NOT EXISTS "idx_deviations_org_tid" ON "deviations" ("org_id", "reported_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_tasks_org" ON "tasks" ("org_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_completions_task_tid" ON "completions" ("task_id", "completed_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_log_entries_org_tid" ON "log_entries" ("org_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_contracts_org_tid" ON "contracts" ("org_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_documents_org_tid" ON "documents" ("org_id", "uploaded_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_hazards_org_tid" ON "hazards" ("org_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_parking_leases_org_tid" ON "parking_leases" ("org_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_annual_events_org_tid" ON "annual_events" ("org_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_building_elements_org_tid" ON "building_elements" ("org_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ai_conversations_org_tid" ON "ai_conversations" ("org_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_routines_org_tid" ON "routines" ("org_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_vendors_org_tid" ON "vendors" ("org_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_feedback_reports_org_tid" ON "feedback_reports" ("org_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_user_org_memberships_org" ON "user_org_memberships" ("org_id");
