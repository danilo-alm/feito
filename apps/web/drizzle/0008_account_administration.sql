CREATE TABLE "identity"."account_activity" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "identity"."account_link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"user_id" uuid,
	"email" text,
	"group_id" uuid,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"expiry_recorded" boolean DEFAULT false NOT NULL,
	CONSTRAINT "account_link_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "account_link_kind" CHECK (("identity"."account_link"."kind" = 'invite' AND "identity"."account_link"."user_id" IS NULL) OR ("identity"."account_link"."kind" = 'password' AND "identity"."account_link"."user_id" IS NOT NULL)),
	CONSTRAINT "account_link_hash_size" CHECK (octet_length("identity"."account_link"."token_hash") = 32)
);
--> statement-breakpoint
CREATE TABLE "identity"."admin_event" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "identity"."admin_event_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_kind" text NOT NULL,
	"actor" text,
	"action" text NOT NULL,
	"target_id" uuid,
	"target" text,
	"link_id" uuid,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "admin_event_actor" CHECK ("identity"."admin_event"."actor_kind" IN ('account', 'terminal', 'automatic'))
);
--> statement-breakpoint
CREATE TABLE "identity"."backup_status" (
	"id" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	CONSTRAINT "backup_status_single" CHECK ("identity"."backup_status"."id")
);
--> statement-breakpoint
CREATE TABLE "identity"."limit_group" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"attachments" boolean DEFAULT true NOT NULL,
	"storage_bytes" bigint,
	"file_bytes" bigint,
	"mcp" boolean DEFAULT true NOT NULL,
	"public_links" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "limit_group_sizes" CHECK ("identity"."limit_group"."storage_bytes" > 0 AND "identity"."limit_group"."file_bytes" > 0)
);
--> statement-breakpoint
ALTER TABLE "identity"."session" ADD COLUMN "admin_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "identity"."user" ADD COLUMN "is_admin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "identity"."user" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "identity"."user" ADD COLUMN "limit_overrides" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "identity"."user" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "identity"."user" ADD COLUMN "password_notice" jsonb;--> statement-breakpoint
ALTER TABLE "identity"."account_activity" ADD CONSTRAINT "account_activity_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."account_link" ADD CONSTRAINT "account_link_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."account_link" ADD CONSTRAINT "account_link_group_id_limit_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "identity"."limit_group"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "account_link_invite_email" ON "identity"."account_link" USING btree ("email") WHERE "identity"."account_link"."kind" = 'invite';--> statement-breakpoint
CREATE UNIQUE INDEX "account_link_password_user" ON "identity"."account_link" USING btree ("user_id") WHERE "identity"."account_link"."kind" = 'password';--> statement-breakpoint
CREATE INDEX "admin_event_at_idx" ON "identity"."admin_event" USING btree ("at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "admin_event_target_idx" ON "identity"."admin_event" USING btree ("target_id","at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "limit_group_name" ON "identity"."limit_group" USING btree (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "limit_group_default" ON "identity"."limit_group" USING btree ("is_default") WHERE "identity"."limit_group"."is_default";--> statement-breakpoint
ALTER TABLE "identity"."user" ADD CONSTRAINT "user_group_id_limit_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "identity"."limit_group"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain"."tenants" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
CREATE POLICY "usage_owner" ON "domain"."project_shares" AS PERMISSIVE FOR SELECT TO "feito_migrator" USING (true);--> statement-breakpoint
-- Every account keeps what it had: the first group sets no limit, and the sizes stay those of the server configuration.
WITH initial AS (INSERT INTO identity.limit_group (is_default) VALUES (true) RETURNING id)
UPDATE identity."user" SET group_id = initial.id FROM initial;
--> statement-breakpoint
-- The last sign-in is the best record of an earlier access.
INSERT INTO identity.account_activity (user_id, last_seen_at)
SELECT user_id, max(created_at) FROM identity.session GROUP BY user_id;
--> statement-breakpoint
GRANT SELECT ON identity.limit_group TO feito_auth;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON identity.account_activity TO feito_auth;
--> statement-breakpoint
GRANT UPDATE (password_notice) ON identity."user" TO feito_auth;
--> statement-breakpoint
GRANT UPDATE (is_admin, group_id, limit_overrides, created_by), DELETE ON identity."user" TO feito_identity_admin;
--> statement-breakpoint
GRANT UPDATE (admin_until) ON identity.session TO feito_identity_admin;
--> statement-breakpoint
GRANT INSERT, UPDATE, DELETE ON identity.limit_group TO feito_identity_admin;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.account_link TO feito_identity_admin;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (target_id, target) ON identity.admin_event TO feito_identity_admin;
--> statement-breakpoint
GRANT SELECT ON identity.backup_status TO feito_identity_admin;
--> statement-breakpoint
-- The only thing the backup role writes: when it finished.
GRANT INSERT, UPDATE (finished_at) ON identity.backup_status TO feito_backup;
--> statement-breakpoint
-- Totals of each account, without access to any row of the domain. They hold no content.
CREATE FUNCTION domain.account_usage() RETURNS TABLE (tenant_id uuid, attachment_bytes bigint, attachments bigint, public_links bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT t.id,
    coalesce((SELECT sum(a.size_bytes) FROM domain.task_attachments a WHERE a.tenant_id = t.id), 0)::bigint,
    (SELECT count(*) FROM domain.task_attachments a WHERE a.tenant_id = t.id),
    (SELECT count(*) FROM domain.project_shares s WHERE s.tenant_id = t.id)
  FROM domain.tenants t
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION domain.account_usage() FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA domain TO feito_identity_admin;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION domain.account_usage() TO feito_identity_admin;
--> statement-breakpoint
-- Deleting an account removes its rows. RLS keeps each deletion inside one account.
GRANT UPDATE (closed_at) ON domain.tenants TO feito_app;
--> statement-breakpoint
GRANT DELETE ON domain.tenants, domain.tenant_keys, domain.dek_usage, domain.preferences, domain.import_operations,
  domain.desktop_operations, domain.desktop_task_clocks, domain.desktop_preference_clocks TO feito_app;
