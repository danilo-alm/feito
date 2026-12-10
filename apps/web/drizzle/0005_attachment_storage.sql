ALTER TABLE "domain"."task_attachments" ADD COLUMN "size_bytes" bigint;--> statement-breakpoint
ALTER TABLE "domain"."tenants" ADD COLUMN "attachment_retention_days" smallint;--> statement-breakpoint
ALTER TABLE "domain"."tenants" ADD CONSTRAINT "tenant_attachment_retention" CHECK ("domain"."tenants"."attachment_retention_days" IN (30, 90, 180, 365));--> statement-breakpoint
CREATE POLICY "storage_owner" ON "domain"."task_attachments" AS PERMISSIVE FOR SELECT TO "feito_migrator" USING (true);--> statement-breakpoint
CREATE POLICY "storage_owner" ON "domain"."tenants" AS PERMISSIVE FOR SELECT TO "feito_migrator" USING (true);--> statement-breakpoint
-- Attachments sent before this column get their size from the storage, filled by the app.
GRANT UPDATE (size_bytes) ON domain.task_attachments TO feito_app;
--> statement-breakpoint
GRANT UPDATE (attachment_retention_days) ON domain.tenants TO feito_app;
--> statement-breakpoint
-- The storage jobs work on one account at a time, under RLS. This only tells which accounts have
-- attachments without a size or a rule to remove them.
CREATE FUNCTION domain.attachment_storage_tenants() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT t.id FROM domain.tenants t
  WHERE EXISTS (
    SELECT 1 FROM domain.task_attachments a
    WHERE a.tenant_id = t.id AND (a.size_bytes IS NULL OR t.attachment_retention_days IS NOT NULL)
  )
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION domain.attachment_storage_tenants() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION domain.attachment_storage_tenants() TO feito_app;
