-- feito_backup reads the whole database for pg_dump: postgres-init.sql creates it with BYPASSRLS.
-- Default privileges cover the tables and sequences later migrations create.
GRANT USAGE ON SCHEMA identity, domain, crypto_ops, drizzle TO feito_backup;
--> statement-breakpoint
GRANT SELECT ON ALL TABLES IN SCHEMA identity, domain, crypto_ops, drizzle TO feito_backup;
--> statement-breakpoint
GRANT SELECT ON ALL SEQUENCES IN SCHEMA identity, domain, crypto_ops, drizzle TO feito_backup;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA identity, domain, crypto_ops, drizzle GRANT SELECT ON TABLES TO feito_backup;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA identity, domain, crypto_ops, drizzle GRANT SELECT ON SEQUENCES TO feito_backup;
