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
ALTER TABLE "domain"."focus_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "domain"."focus_sessions" ADD CONSTRAINT "focus_session_dek" FOREIGN KEY ("tenant_id","dek_version") REFERENCES "domain"."tenant_keys"("tenant_id","version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "focus_session_active_idx" ON "domain"."focus_sessions" USING btree ("tenant_id") WHERE "domain"."focus_sessions"."active";--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."focus_sessions" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."focus_sessions"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."focus_sessions"."tenant_id" = domain.current_tenant());--> statement-breakpoint
ALTER TABLE domain.focus_sessions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON domain.focus_sessions TO feito_app;
--> statement-breakpoint
GRANT UPDATE (active, dek_version, payload_version, revision, nonce, tag, ciphertext) ON domain.focus_sessions TO feito_app;
