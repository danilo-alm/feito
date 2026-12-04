CREATE TABLE "domain"."attachment_objects" (
	"tenant_id" uuid NOT NULL,
	"object_key" uuid NOT NULL,
	"not_before" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "attachment_objects_tenant_id_object_key_pk" PRIMARY KEY("tenant_id","object_key")
);
--> statement-breakpoint
ALTER TABLE "domain"."attachment_objects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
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
ALTER TABLE "domain"."task_attachments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "domain"."attachment_objects" ADD CONSTRAINT "attachment_objects_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "domain"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain"."task_attachments" ADD CONSTRAINT "task_attachment_task" FOREIGN KEY ("tenant_id","task_id") REFERENCES "domain"."tasks"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain"."task_attachments" ADD CONSTRAINT "task_attachment_dek" FOREIGN KEY ("tenant_id","dek_version") REFERENCES "domain"."tenant_keys"("tenant_id","version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachment_object_due_idx" ON "domain"."attachment_objects" USING btree ("not_before");--> statement-breakpoint
CREATE INDEX "task_attachment_task_idx" ON "domain"."task_attachments" USING btree ("tenant_id","task_id");--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."attachment_objects" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."attachment_objects"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."attachment_objects"."tenant_id" = domain.current_tenant());--> statement-breakpoint
CREATE POLICY "cleanup_owner" ON "domain"."attachment_objects" AS PERMISSIVE FOR ALL TO "feito_migrator" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "tenant_scope" ON "domain"."task_attachments" AS PERMISSIVE FOR ALL TO "feito_app" USING ("domain"."task_attachments"."tenant_id" = domain.current_tenant()) WITH CHECK ("domain"."task_attachments"."tenant_id" = domain.current_tenant());--> statement-breakpoint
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
