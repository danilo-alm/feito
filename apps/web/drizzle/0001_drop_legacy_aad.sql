-- Data sealed with AAD v1 can no longer be opened once the binding is gone. Refuse the upgrade
-- while any remains; the KEK rotation in docs/03-operations.md rewrites it with the current AAD.
-- FORCE ROW LEVEL SECURITY hides every row from the owner, so it is lifted only for this check,
-- inside the migration transaction.
DO $$
DECLARE
  name text;
  found boolean;
BEGIN
  ALTER TABLE domain.tenant_keys NO FORCE ROW LEVEL SECURITY;
  IF EXISTS (SELECT 1 FROM domain.tenant_keys WHERE aad_version = 1) THEN
    RAISE EXCEPTION 'Chaves com AAD v1: rode a rotação de KEK antes de atualizar.';
  END IF;
  ALTER TABLE domain.tenant_keys FORCE ROW LEVEL SECURITY;
  FOREACH name IN ARRAY ARRAY['preferences', 'projects', 'sections', 'tasks', 'labels', 'completed_occurrences',
    'task_comments', 'task_attachments', 'focus_sessions'] LOOP
    EXECUTE format('ALTER TABLE domain.%I NO FORCE ROW LEVEL SECURITY', name);
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM domain.%I WHERE payload_version = 1)', name) INTO found;
    IF found THEN
      RAISE EXCEPTION 'Dados com AAD v1 em domain.%: rode a rotação de KEK antes de atualizar.', name;
    END IF;
    EXECUTE format('ALTER TABLE domain.%I FORCE ROW LEVEL SECURITY', name);
  END LOOP;
END $$;
--> statement-breakpoint
DROP TABLE "crypto_ops"."legacy_aad" CASCADE;--> statement-breakpoint
ALTER TABLE "domain"."tenant_keys" DROP CONSTRAINT "key_aad_version";--> statement-breakpoint
ALTER TABLE "domain"."tenant_keys" DROP COLUMN "aad_version";
