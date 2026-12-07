-- Replicas now receive the attachment count of each task, which earlier revisions did not carry.
-- Advancing every account past its desktop journal leaves a gap, so the next pull of each replica
-- is a full base with the counts. FORCE ROW LEVEL SECURITY hides every row from the owner, so it
-- is lifted only for this update, inside the migration transaction.
ALTER TABLE domain.tenants NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE domain.tenants SET product_revision = product_revision + 1;--> statement-breakpoint
ALTER TABLE domain.tenants FORCE ROW LEVEL SECURITY;
