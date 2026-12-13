\set ON_ERROR_STOP on

-- A leitura para backup fica com feito_backup, criada no bootstrap e liberada pelas migrações.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'feito_keys') THEN
    CREATE ROLE feito_keys NOLOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS;
  END IF;
END
$$;

GRANT feito_app TO feito_keys;
SELECT format('GRANT CONNECT ON DATABASE %I TO feito_keys', current_database())
\gexec
\if :{?roles_only}
  \quit
\endif

GRANT UPDATE (kek_version, nonce, tag, ciphertext) ON domain.tenant_keys TO feito_keys;
GRANT UPDATE (dek_version, payload_version, nonce, tag, ciphertext) ON domain.completed_occurrences TO feito_keys;
