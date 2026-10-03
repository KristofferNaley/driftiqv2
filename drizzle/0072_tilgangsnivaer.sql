CREATE TYPE "public"."modulnivaenum" AS ENUM('ingen', 'lese', 'redigere');--> statement-breakpoint
CREATE TYPE "public"."tilgangsmodulenum" AS ENUM('tasks', 'avvik', 'driftslogg', 'ai_radgiver', 'oppslagstavle', 'arshjul', 'vedlikehold', 'internkontroll', 'rutiner', 'kontrakter', 'dokumentarkiv', 'parkering', 'okonomi', 'leverandorer', 'brukere', 'innstillinger', 'fakturering');--> statement-breakpoint
CREATE TABLE "access_level_modules" (
	"access_level_id" varchar NOT NULL,
	"module" "tilgangsmodulenum" NOT NULL,
	"level" "modulnivaenum" NOT NULL,
	"sees_sensitive" boolean DEFAULT false NOT NULL,
	CONSTRAINT "access_level_modules_access_level_id_module_pk" PRIMARY KEY("access_level_id","module")
);
--> statement-breakpoint
CREATE TABLE "access_levels" (
	"id" varchar PRIMARY KEY NOT NULL,
	"org_id" varchar,
	"name" varchar NOT NULL,
	"description" varchar,
	"is_standard" boolean DEFAULT false NOT NULL,
	"is_admin" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "membership_overrides" (
	"membership_id" varchar NOT NULL,
	"module" "tilgangsmodulenum" NOT NULL,
	"level" "modulnivaenum" NOT NULL,
	"sees_sensitive" boolean DEFAULT false NOT NULL,
	CONSTRAINT "membership_overrides_membership_id_module_pk" PRIMARY KEY("membership_id","module")
);
--> statement-breakpoint
ALTER TABLE "user_org_memberships" ADD COLUMN "access_level_id" varchar;--> statement-breakpoint
ALTER TABLE "user_org_memberships" ADD COLUMN "valid_until" date;--> statement-breakpoint
ALTER TABLE "log_entries" ADD COLUMN "sensitive" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "log_entries" ADD COLUMN "sensitive_set_by" varchar;--> statement-breakpoint
ALTER TABLE "log_entries" ADD COLUMN "sensitive_set_by_user_id" varchar;--> statement-breakpoint
ALTER TABLE "log_entries" ADD COLUMN "sensitive_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deviations" ADD COLUMN "sensitive" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "deviations" ADD COLUMN "sensitive_set_by" varchar;--> statement-breakpoint
ALTER TABLE "deviations" ADD COLUMN "sensitive_set_by_user_id" varchar;--> statement-breakpoint
ALTER TABLE "deviations" ADD COLUMN "sensitive_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "sensitive" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "sensitive_set_by" varchar;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "sensitive_set_by_user_id" varchar;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "sensitive_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "sensitive" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "sensitive_set_by" varchar;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "sensitive_set_by_user_id" varchar;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "sensitive_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hazards" ADD COLUMN "sensitive" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "hazards" ADD COLUMN "sensitive_set_by" varchar;--> statement-breakpoint
ALTER TABLE "hazards" ADD COLUMN "sensitive_set_by_user_id" varchar;--> statement-breakpoint
ALTER TABLE "hazards" ADD COLUMN "sensitive_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hms_evaluations" ADD COLUMN "sensitive" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "hms_evaluations" ADD COLUMN "sensitive_set_by" varchar;--> statement-breakpoint
ALTER TABLE "hms_evaluations" ADD COLUMN "sensitive_set_by_user_id" varchar;--> statement-breakpoint
ALTER TABLE "hms_evaluations" ADD COLUMN "sensitive_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "safety_rounds" ADD COLUMN "sensitive" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "safety_rounds" ADD COLUMN "sensitive_set_by" varchar;--> statement-breakpoint
ALTER TABLE "safety_rounds" ADD COLUMN "sensitive_set_by_user_id" varchar;--> statement-breakpoint
ALTER TABLE "safety_rounds" ADD COLUMN "sensitive_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD COLUMN "sensitive" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD COLUMN "sensitive_set_by" varchar;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD COLUMN "sensitive_set_by_user_id" varchar;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD COLUMN "sensitive_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "access_level_modules" ADD CONSTRAINT "access_level_modules_access_level_id_access_levels_id_fk" FOREIGN KEY ("access_level_id") REFERENCES "public"."access_levels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_levels" ADD CONSTRAINT "access_levels_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_overrides" ADD CONSTRAINT "membership_overrides_membership_id_user_org_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."user_org_memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_access_levels_org" ON "access_levels" USING btree ("org_id");--> statement-breakpoint
ALTER TABLE "user_org_memberships" ADD CONSTRAINT "user_org_memberships_access_level_id_access_levels_id_fk" FOREIGN KEY ("access_level_id") REFERENCES "public"."access_levels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "log_entries" ADD CONSTRAINT "log_entries_sensitive_set_by_user_id_users_id_fk" FOREIGN KEY ("sensitive_set_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deviations" ADD CONSTRAINT "deviations_sensitive_set_by_user_id_users_id_fk" FOREIGN KEY ("sensitive_set_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_sensitive_set_by_user_id_users_id_fk" FOREIGN KEY ("sensitive_set_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_sensitive_set_by_user_id_users_id_fk" FOREIGN KEY ("sensitive_set_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hazards" ADD CONSTRAINT "hazards_sensitive_set_by_user_id_users_id_fk" FOREIGN KEY ("sensitive_set_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hms_evaluations" ADD CONSTRAINT "hms_evaluations_sensitive_set_by_user_id_users_id_fk" FOREIGN KEY ("sensitive_set_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_rounds" ADD CONSTRAINT "safety_rounds_sensitive_set_by_user_id_users_id_fk" FOREIGN KEY ("sensitive_set_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_sensitive_set_by_user_id_users_id_fk" FOREIGN KEY ("sensitive_set_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_memberships_access_level" ON "user_org_memberships" USING btree ("access_level_id");