CREATE SCHEMA "crypto_ops";
--> statement-breakpoint
CREATE SCHEMA "domain";
--> statement-breakpoint
CREATE SCHEMA "identity";
--> statement-breakpoint
CREATE TABLE "identity"."account" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "domain"."attachment_objects" (
	"tenant_id" uuid NOT NULL,
	"object_key" uuid NOT NULL,
	"not_before" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "attachment_objects_tenant_id_object_key_pk" PRIMARY KEY("tenant_id","object_key")
);
--> statement-breakpoint
ALTER TABLE "domain"."attachment_objects" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."completed_occurrences" (
	"tenant_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"occurrence_id" uuid NOT NULL,
	"dek_version" integer NOT NULL,
	"payload_version" integer NOT NULL,
	"revision" integer NOT NULL,
	"nonce" "bytea" NOT NULL,
	"tag" "bytea" NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	CONSTRAINT "completed_occurrences_tenant_id_task_id_occurrence_id_pk" PRIMARY KEY("tenant_id","task_id","occurrence_id")
);
--> statement-breakpoint
ALTER TABLE "domain"."completed_occurrences" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."dek_usage" (
	"tenant_id" uuid NOT NULL,
	"dek_version" integer NOT NULL,
	"invocations" integer NOT NULL,
	CONSTRAINT "dek_usage_tenant_id_dek_version_pk" PRIMARY KEY("tenant_id","dek_version"),
	CONSTRAINT "dek_usage_budget" CHECK ("domain"."dek_usage"."invocations" >= 0 AND "domain"."dek_usage"."invocations" < 16777216)
);
--> statement-breakpoint
ALTER TABLE "domain"."dek_usage" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."desktop_journal" (
	"tenant_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"references" jsonb NOT NULL,
	CONSTRAINT "desktop_journal_tenant_id_revision_pk" PRIMARY KEY("tenant_id","revision")
);
--> statement-breakpoint
ALTER TABLE "domain"."desktop_journal" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."desktop_operations" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"fingerprint" "bytea" NOT NULL,
	"ignored_reason" text,
	CONSTRAINT "desktop_operations_tenant_id_id_pk" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "desktop_fingerprint_size" CHECK (octet_length("domain"."desktop_operations"."fingerprint") = 32)
);
--> statement-breakpoint
ALTER TABLE "domain"."desktop_operations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."desktop_preference_clocks" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"clocks" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "domain"."desktop_preference_clocks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."desktop_task_clocks" (
	"tenant_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"clocks" jsonb NOT NULL,
	CONSTRAINT "desktop_task_clocks_tenant_id_task_id_pk" PRIMARY KEY("tenant_id","task_id")
);
--> statement-breakpoint
ALTER TABLE "domain"."desktop_task_clocks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."focus_sessions" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"active" boolean NOT NULL,
	"dek_version" integer NOT NULL,
	"payload_version" integer NOT NULL,
	"revision" integer NOT NULL,
	"nonce" "bytea" NOT NULL,
	"tag" "bytea" NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	CONSTRAINT "focus_sessions_tenant_id_id_pk" PRIMARY KEY("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "domain"."focus_sessions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."import_operations" (
	"tenant_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"fingerprint" "bytea" NOT NULL,
	"summary" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_operations_tenant_id_operation_id_pk" PRIMARY KEY("tenant_id","operation_id"),
	CONSTRAINT "import_fingerprint_size" CHECK (octet_length("domain"."import_operations"."fingerprint") = 32)
);
--> statement-breakpoint
ALTER TABLE "domain"."import_operations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "crypto_ops"."kek_usage" (
	"version" integer PRIMARY KEY NOT NULL,
	"invocations" integer NOT NULL,
	CONSTRAINT "kek_usage_budget" CHECK ("crypto_ops"."kek_usage"."version" > 0 AND "crypto_ops"."kek_usage"."invocations" >= 0 AND "crypto_ops"."kek_usage"."invocations" < 16777216)
);
--> statement-breakpoint
CREATE TABLE "domain"."labels" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"dek_version" integer NOT NULL,
	"payload_version" integer NOT NULL,
	"revision" integer NOT NULL,
	"nonce" "bytea" NOT NULL,
	"tag" "bytea" NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	CONSTRAINT "labels_tenant_id_id_pk" PRIMARY KEY("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "domain"."labels" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "crypto_ops"."legacy_aad" (
	"singleton" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"binding" uuid NOT NULL,
	CONSTRAINT "legacy_aad_singleton" CHECK ("crypto_ops"."legacy_aad"."singleton")
);
--> statement-breakpoint
CREATE TABLE "identity"."login_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"attempts" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "identity"."mcp_key" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"secret_hash" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "mcp_key_secret_hash_unique" UNIQUE("secret_hash"),
	CONSTRAINT "mcp_key_hash_size" CHECK (octet_length("identity"."mcp_key"."secret_hash") = 32)
);
--> statement-breakpoint
CREATE TABLE "domain"."preferences" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"dek_version" integer NOT NULL,
	"payload_version" integer NOT NULL,
	"revision" integer NOT NULL,
	"nonce" "bytea" NOT NULL,
	"tag" "bytea" NOT NULL,
	"ciphertext" "bytea" NOT NULL
);
--> statement-breakpoint
ALTER TABLE "domain"."preferences" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."project_shares" (
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"token" uuid NOT NULL,
	CONSTRAINT "project_shares_tenant_id_project_id_pk" PRIMARY KEY("tenant_id","project_id"),
	CONSTRAINT "project_shares_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "domain"."project_shares" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."projects" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"is_inbox" boolean NOT NULL,
	"dek_version" integer NOT NULL,
	"payload_version" integer NOT NULL,
	"revision" integer NOT NULL,
	"nonce" "bytea" NOT NULL,
	"tag" "bytea" NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	CONSTRAINT "projects_tenant_id_id_pk" PRIMARY KEY("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "domain"."projects" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."sections" (
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"dek_version" integer NOT NULL,
	"payload_version" integer NOT NULL,
	"revision" integer NOT NULL,
	"nonce" "bytea" NOT NULL,
	"tag" "bytea" NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	CONSTRAINT "sections_tenant_id_id_pk" PRIMARY KEY("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "domain"."sections" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "identity"."session" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "domain"."task_attachments" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"object_key" uuid NOT NULL,
	"dek_version" integer NOT NULL,
	"payload_version" integer NOT NULL,
	"revision" integer NOT NULL,
	"nonce" "bytea" NOT NULL,
	"tag" "bytea" NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	CONSTRAINT "task_attachments_tenant_id_id_pk" PRIMARY KEY("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "domain"."task_attachments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."task_comments" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"dek_version" integer NOT NULL,
	"payload_version" integer NOT NULL,
	"revision" integer NOT NULL,
	"nonce" "bytea" NOT NULL,
	"tag" "bytea" NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	CONSTRAINT "task_comments_tenant_id_id_pk" PRIMARY KEY("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "domain"."task_comments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."task_labels" (
	"tenant_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"label_id" uuid NOT NULL,
	CONSTRAINT "task_labels_tenant_id_task_id_label_id_pk" PRIMARY KEY("tenant_id","task_id","label_id")
);
--> statement-breakpoint
ALTER TABLE "domain"."task_labels" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."tasks" (
	"tenant_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"dek_version" integer NOT NULL,
	"payload_version" integer NOT NULL,
	"revision" integer NOT NULL,
	"nonce" "bytea" NOT NULL,
	"tag" "bytea" NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	"section_id" uuid,
	"parent_id" uuid,
	"occurrence_id" uuid,
	CONSTRAINT "tasks_tenant_id_id_pk" PRIMARY KEY("tenant_id","id"),
	CONSTRAINT "task_not_own_parent" CHECK ("domain"."tasks"."parent_id" IS DISTINCT FROM "domain"."tasks"."id")
);
--> statement-breakpoint
ALTER TABLE "domain"."tasks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."tenant_keys" (
	"tenant_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"kek_version" integer NOT NULL,
	"nonce" "bytea" NOT NULL,
	"tag" "bytea" NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	"aad_version" integer DEFAULT 2 NOT NULL,
	CONSTRAINT "tenant_keys_tenant_id_version_pk" PRIMARY KEY("tenant_id","version"),
	CONSTRAINT "key_versions_positive" CHECK ("domain"."tenant_keys"."version" > 0 AND "domain"."tenant_keys"."kek_version" > 0),
	CONSTRAINT "key_aad_version" CHECK ("domain"."tenant_keys"."aad_version" IN (1, 2)),
	CONSTRAINT "wrapped_key_lengths" CHECK (octet_length("domain"."tenant_keys"."nonce") = 12 AND octet_length("domain"."tenant_keys"."tag") = 16 AND octet_length("domain"."tenant_keys"."ciphertext") = 32)
);
--> statement-breakpoint
ALTER TABLE "domain"."tenant_keys" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "domain"."tenants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"active_dek_version" integer DEFAULT 1 NOT NULL,
	"product_revision" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "domain"."tenants" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE "identity"."user" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"must_change_password" boolean DEFAULT true NOT NULL,
	"credential_revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"initial_locale" text DEFAULT 'en' NOT NULL,
	"initial_timezone" text DEFAULT 'America/Maceio' NOT NULL,
	CONSTRAINT "user_tenant_id_unique" UNIQUE("tenant_id"),
	CONSTRAINT "user_email_unique" UNIQUE("email"),
	CONSTRAINT "canonical_email" CHECK ("identity"."user"."email" = lower(btrim("identity"."user"."email")))
);
--> statement-breakpoint
CREATE TABLE "identity"."verification" (
	"id" uuid PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "account_credential_unique" ON "identity"."account" USING btree ("user_id","provider_id");
--> statement-breakpoint
CREATE INDEX "attachment_object_due_idx" ON "domain"."attachment_objects" USING btree ("not_before");
--> statement-breakpoint
CREATE INDEX "focus_session_active_idx" ON "domain"."focus_sessions" USING btree ("tenant_id") WHERE "domain"."focus_sessions"."active";
--> statement-breakpoint
CREATE INDEX "login_limits_expiry_idx" ON "identity"."login_limits" USING btree ("expires_at");
--> statement-breakpoint
CREATE INDEX "mcp_key_user_idx" ON "identity"."mcp_key" USING btree ("user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "project_inbox_unique" ON "domain"."projects" USING btree ("tenant_id") WHERE "domain"."projects"."is_inbox";
--> statement-breakpoint
CREATE UNIQUE INDEX "section_project_identity" ON "domain"."sections" USING btree ("tenant_id","project_id","id");
--> statement-breakpoint
CREATE INDEX "session_user_idx" ON "identity"."session" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "task_attachment_task_idx" ON "domain"."task_attachments" USING btree ("tenant_id","task_id");
--> statement-breakpoint
CREATE INDEX "task_comment_task_idx" ON "domain"."task_comments" USING btree ("tenant_id","task_id");
--> statement-breakpoint
CREATE INDEX "task_label_idx" ON "domain"."task_labels" USING btree ("tenant_id","label_id","task_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "task_project_identity" ON "domain"."tasks" USING btree ("tenant_id","project_id","id");
--> statement-breakpoint
CREATE INDEX "task_parent_idx" ON "domain"."tasks" USING btree ("tenant_id","parent_id");
--> statement-breakpoint
CREATE INDEX "task_section_idx" ON "domain"."tasks" USING btree ("tenant_id","project_id","section_id");
--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "identity"."verification" USING btree ("identifier");
--> statement-breakpoint
ALTER TABLE "identity"."account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."attachment_objects" ADD CONSTRAINT "attachment_objects_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "domain"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."completed_occurrences" ADD CONSTRAINT "occurrence_task" FOREIGN KEY ("tenant_id","task_id") REFERENCES "domain"."tasks"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."completed_occurrences" ADD CONSTRAINT "occurrence_dek" FOREIGN KEY ("tenant_id","dek_version") REFERENCES "domain"."tenant_keys"("tenant_id","version") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."dek_usage" ADD CONSTRAINT "dek_usage_tenant_id_dek_version_tenant_keys_tenant_id_version_fk" FOREIGN KEY ("tenant_id","dek_version") REFERENCES "domain"."tenant_keys"("tenant_id","version") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."desktop_journal" ADD CONSTRAINT "desktop_journal_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "domain"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."desktop_operations" ADD CONSTRAINT "desktop_operations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "domain"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."desktop_preference_clocks" ADD CONSTRAINT "desktop_preference_clocks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "domain"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."desktop_task_clocks" ADD CONSTRAINT "desktop_task_clocks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "domain"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."focus_sessions" ADD CONSTRAINT "focus_session_dek" FOREIGN KEY ("tenant_id","dek_version") REFERENCES "domain"."tenant_keys"("tenant_id","version") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."import_operations" ADD CONSTRAINT "import_operations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "domain"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."labels" ADD CONSTRAINT "labels_tenant_id_dek_version_tenant_keys_tenant_id_version_fk" FOREIGN KEY ("tenant_id","dek_version") REFERENCES "domain"."tenant_keys"("tenant_id","version") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "identity"."mcp_key" ADD CONSTRAINT "mcp_key_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."preferences" ADD CONSTRAINT "preferences_tenant_id_dek_version_tenant_keys_tenant_id_version_fk" FOREIGN KEY ("tenant_id","dek_version") REFERENCES "domain"."tenant_keys"("tenant_id","version") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."project_shares" ADD CONSTRAINT "project_shares_tenant_id_project_id_projects_tenant_id_id_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "domain"."projects"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."projects" ADD CONSTRAINT "projects_tenant_id_dek_version_tenant_keys_tenant_id_version_fk" FOREIGN KEY ("tenant_id","dek_version") REFERENCES "domain"."tenant_keys"("tenant_id","version") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."sections" ADD CONSTRAINT "sections_tenant_id_project_id_projects_tenant_id_id_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "domain"."projects"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."sections" ADD CONSTRAINT "sections_tenant_id_dek_version_tenant_keys_tenant_id_version_fk" FOREIGN KEY ("tenant_id","dek_version") REFERENCES "domain"."tenant_keys"("tenant_id","version") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "identity"."session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."task_attachments" ADD CONSTRAINT "task_attachment_task" FOREIGN KEY ("tenant_id","task_id") REFERENCES "domain"."tasks"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."task_attachments" ADD CONSTRAINT "task_attachment_dek" FOREIGN KEY ("tenant_id","dek_version") REFERENCES "domain"."tenant_keys"("tenant_id","version") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."task_comments" ADD CONSTRAINT "task_comment_task" FOREIGN KEY ("tenant_id","task_id") REFERENCES "domain"."tasks"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."task_comments" ADD CONSTRAINT "task_comment_dek" FOREIGN KEY ("tenant_id","dek_version") REFERENCES "domain"."tenant_keys"("tenant_id","version") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."task_labels" ADD CONSTRAINT "task_labels_tenant_id_task_id_tasks_tenant_id_id_fk" FOREIGN KEY ("tenant_id","task_id") REFERENCES "domain"."tasks"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."task_labels" ADD CONSTRAINT "task_labels_tenant_id_label_id_labels_tenant_id_id_fk" FOREIGN KEY ("tenant_id","label_id") REFERENCES "domain"."labels"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."tasks" ADD CONSTRAINT "tasks_tenant_id_project_id_projects_tenant_id_id_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "domain"."projects"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."tasks" ADD CONSTRAINT "tasks_tenant_id_project_id_section_id_sections_tenant_id_project_id_id_fk" FOREIGN KEY ("tenant_id","project_id","section_id") REFERENCES "domain"."sections"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."tasks" ADD CONSTRAINT "task_parent_in_project" FOREIGN KEY ("tenant_id","project_id","parent_id") REFERENCES "domain"."tasks"("tenant_id","project_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."tasks" ADD CONSTRAINT "tasks_tenant_id_dek_version_tenant_keys_tenant_id_version_fk" FOREIGN KEY ("tenant_id","dek_version") REFERENCES "domain"."tenant_keys"("tenant_id","version") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "domain"."tenant_keys" ADD CONSTRAINT "tenant_keys_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "domain"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- A missing, reset or malformed pool context fails closed.
CREATE FUNCTION domain.current_tenant() RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT CASE
    WHEN current_setting('feito.tenant_id', true) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN current_setting('feito.tenant_id', true)::uuid
  END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION domain.current_tenant() FROM PUBLIC;
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."attachment_objects" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."attachment_objects"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."attachment_objects"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "cleanup_owner" ON "domain"."attachment_objects" AS PERMISSIVE FOR ALL TO "feito_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."completed_occurrences" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."completed_occurrences"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."completed_occurrences"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."dek_usage" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."dek_usage"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."dek_usage"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."desktop_journal" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."desktop_journal"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."desktop_journal"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."desktop_operations" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."desktop_operations"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."desktop_operations"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."desktop_preference_clocks" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."desktop_preference_clocks"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."desktop_preference_clocks"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."desktop_task_clocks" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."desktop_task_clocks"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."desktop_task_clocks"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."focus_sessions" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."focus_sessions"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."focus_sessions"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."import_operations" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."import_operations"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."import_operations"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."labels" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."labels"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."labels"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."preferences" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."preferences"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."preferences"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."project_shares" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."project_shares"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."project_shares"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "public_link" ON "domain"."project_shares" AS PERMISSIVE FOR SELECT TO "feito_app" USING (domain.current_tenant() IS NULL AND "domain"."project_shares"."token"::text = current_setting('feito.project_share_token', true));
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."projects" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."projects"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."projects"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."sections" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."sections"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."sections"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."task_attachments" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."task_attachments"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."task_attachments"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."task_comments" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."task_comments"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."task_comments"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."task_labels" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."task_labels"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."task_labels"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."tasks" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."tasks"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."tasks"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."tenant_keys" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."tenant_keys"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."tenant_keys"."tenant_id" = domain.current_tenant());
--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."tenants" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."tenants"."id" = domain.current_tenant()) WITH CHECK ("domain"."tenants"."id" = domain.current_tenant());
--> statement-breakpoint
ALTER TABLE domain.tenants ADD CONSTRAINT tenants_active_dek_fk
  FOREIGN KEY (id, active_dek_version) REFERENCES domain.tenant_keys (tenant_id, version)
  DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
ALTER TABLE domain.tenants FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain.tenant_keys FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain.dek_usage FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain.preferences FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain.projects FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain.tasks FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT USAGE ON SCHEMA domain, crypto_ops TO feito_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION domain.current_tenant() TO feito_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON domain.tenants, domain.tenant_keys, domain.dek_usage,
  domain.preferences, domain.projects, domain.tasks TO feito_app;
--> statement-breakpoint
GRANT UPDATE (active_dek_version) ON domain.tenants TO feito_app;
--> statement-breakpoint
GRANT UPDATE (invocations) ON domain.dek_usage TO feito_app;
--> statement-breakpoint
GRANT UPDATE (dek_version, payload_version, revision, nonce, tag, ciphertext)
  ON domain.preferences TO feito_app;
--> statement-breakpoint
-- The global KEK counter is operational. Runtime may reserve one invocation
-- atomically, with no table access or permission to reset the counter.
CREATE FUNCTION crypto_ops.reserve_kek_invocation(key_version integer) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH reservation AS (
    INSERT INTO crypto_ops.kek_usage AS usage (version, invocations) VALUES (key_version, 1)
    ON CONFLICT (version) DO UPDATE SET invocations = usage.invocations + 1
      WHERE usage.invocations < 16777215
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM reservation)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION crypto_ops.reserve_kek_invocation(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION crypto_ops.reserve_kek_invocation(integer) TO feito_app;
--> statement-breakpoint
GRANT USAGE ON SCHEMA identity TO feito_auth;
--> statement-breakpoint
GRANT SELECT ON identity."user", identity.account TO feito_auth;
--> statement-breakpoint
GRANT UPDATE (must_change_password, credential_revision, updated_at) ON identity."user" TO feito_auth;
--> statement-breakpoint
GRANT UPDATE (password, updated_at) ON identity.account TO feito_auth;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON identity.session TO feito_auth;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.login_limits TO feito_auth;
--> statement-breakpoint
GRANT INSERT ON identity."user", identity.account TO feito_identity_admin;
--> statement-breakpoint
GRANT UPDATE (enabled) ON identity."user" TO feito_identity_admin;
--> statement-breakpoint
GRANT SELECT ON crypto_ops.legacy_aad TO feito_app;
--> statement-breakpoint
-- Moving a root and its children may change both sides of this key.
ALTER TABLE domain.tasks ALTER CONSTRAINT task_parent_in_project DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
ALTER TABLE domain.sections FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain.labels FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain.task_labels FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON domain.sections, domain.labels, domain.task_labels TO feito_app;
--> statement-breakpoint
GRANT DELETE ON domain.projects, domain.tasks TO feito_app;
--> statement-breakpoint
GRANT UPDATE (product_revision) ON domain.tenants TO feito_app;
--> statement-breakpoint
GRANT UPDATE (dek_version, payload_version, revision, nonce, tag, ciphertext)
  ON domain.projects, domain.sections, domain.labels TO feito_app;
--> statement-breakpoint
GRANT UPDATE (project_id, section_id, parent_id, occurrence_id, dek_version, payload_version, revision, nonce, tag, ciphertext)
  ON domain.tasks TO feito_app;
--> statement-breakpoint
ALTER TABLE domain.completed_occurrences FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON domain.completed_occurrences TO feito_app;
--> statement-breakpoint
ALTER TABLE domain.import_operations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON domain.import_operations TO feito_app;
--> statement-breakpoint
ALTER TABLE domain.project_shares FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON domain.project_shares TO feito_app;
--> statement-breakpoint
-- Undo removes only the selected occurrence, under the existing tenant RLS policy.
GRANT DELETE ON domain.completed_occurrences TO feito_app;
--> statement-breakpoint
ALTER TABLE domain.desktop_operations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain.desktop_task_clocks FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON domain.desktop_operations TO feito_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON domain.desktop_task_clocks TO feito_app;
--> statement-breakpoint
GRANT UPDATE (clocks) ON domain.desktop_task_clocks TO feito_app;
--> statement-breakpoint
ALTER TABLE domain.desktop_preference_clocks FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON domain.desktop_preference_clocks TO feito_app;
--> statement-breakpoint
GRANT UPDATE (clocks) ON domain.desktop_preference_clocks TO feito_app;
--> statement-breakpoint
ALTER TABLE domain.desktop_journal FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON domain.desktop_journal TO feito_app;
--> statement-breakpoint
ALTER TABLE domain.task_comments FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON domain.task_comments TO feito_app;
--> statement-breakpoint
GRANT UPDATE (dek_version, payload_version, revision, nonce, tag, ciphertext) ON domain.task_comments TO feito_app;
--> statement-breakpoint
ALTER TABLE domain.task_attachments FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE domain.attachment_objects FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON domain.task_attachments, domain.attachment_objects TO feito_app;
--> statement-breakpoint
GRANT UPDATE (dek_version, payload_version, revision, nonce, tag, ciphertext) ON domain.task_attachments TO feito_app;
--> statement-breakpoint
GRANT UPDATE (not_before, attempts) ON domain.attachment_objects TO feito_app;
--> statement-breakpoint
-- Deleting an attachment, directly or by the cascade of its task, schedules the removal of its
-- object in the same transaction. Cascades run as the table owner, hence the definer.
CREATE FUNCTION domain.enqueue_attachment_object() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO domain.attachment_objects (tenant_id, object_key) VALUES (OLD.tenant_id, OLD.object_key);
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION domain.enqueue_attachment_object() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER task_attachment_deleted AFTER DELETE ON domain.task_attachments
FOR EACH ROW EXECUTE FUNCTION domain.enqueue_attachment_object();
--> statement-breakpoint
-- The cleanup works on one account at a time, under RLS. This only tells which ones have due objects.
CREATE FUNCTION domain.attachment_cleanup_tenants() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT DISTINCT tenant_id FROM domain.attachment_objects WHERE not_before <= now() LIMIT 100
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION domain.attachment_cleanup_tenants() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION domain.attachment_cleanup_tenants() TO feito_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON identity.mcp_key TO feito_auth;
--> statement-breakpoint
GRANT UPDATE (last_used_at) ON identity.mcp_key TO feito_auth;
--> statement-breakpoint
ALTER TABLE domain.focus_sessions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON domain.focus_sessions TO feito_app;
--> statement-breakpoint
GRANT UPDATE (active, dek_version, payload_version, revision, nonce, tag, ciphertext) ON domain.focus_sessions TO feito_app;
