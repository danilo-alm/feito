#!/bin/sh
# Creates Feito's roles in an external PostgreSQL.
set -eu

usage='Usage: scripts/init-external-db.sh FILE [--admin-user USER]'
fail() { printf '%s\n' "$@" >&2; exit 1; }

case $# in
  1) admin_user= ;;
  3)
    [ "$2" = --admin-user ] && [ -n "$3" ] || fail "$usage"
    admin_user=$3
    ;;
  *) fail "$usage" ;;
esac

case $1 in
  /*) env_file=$1 ;;
  *) env_file=./$1 ;;
esac
[ -f "$env_file" ] && [ -r "$env_file" ] || fail "Could not read $env_file."

unset MIGRATION_DATABASE_URL POSTGRES_MIGRATOR_PASSWORD POSTGRES_APP_PASSWORD \
  POSTGRES_AUTH_PASSWORD POSTGRES_IDENTITY_ADMIN_PASSWORD POSTGRES_BACKUP_PASSWORD
# Loads the private file made by new-env.sh and passes on only the role passwords.
. "$env_file"
: "${POSTGRES_MIGRATOR_PASSWORD:?Set POSTGRES_MIGRATOR_PASSWORD in the file.}"
: "${POSTGRES_APP_PASSWORD:?Set POSTGRES_APP_PASSWORD in the file.}"
: "${POSTGRES_AUTH_PASSWORD:?Set POSTGRES_AUTH_PASSWORD in the file.}"
: "${POSTGRES_IDENTITY_ADMIN_PASSWORD:?Set POSTGRES_IDENTITY_ADMIN_PASSWORD in the file.}"
: "${POSTGRES_BACKUP_PASSWORD:?Set POSTGRES_BACKUP_PASSWORD in the file.}"

case ${MIGRATION_DATABASE_URL-} in
  postgres://*|postgresql://*) migration_url=${MIGRATION_DATABASE_URL#*://} ;;
  *) fail 'Set MIGRATION_DATABASE_URL to the URL of the external PostgreSQL.' ;;
esac

# Keeps the URL's target and options, without the migrator credentials.
authority=${migration_url%%/*}
case $migration_url in
  */?*) ;;
  *) fail 'Name the target database in MIGRATION_DATABASE_URL.' ;;
esac
case $authority in
  ?*@?*) ;;
  *) fail 'Give the user and host in MIGRATION_DATABASE_URL.' ;;
esac
endpoint=${migration_url#*@}
hostport=${endpoint%%/*}
case $hostport in
  127.0.0.1|127.0.0.1:*|localhost|localhost:*)
    fail 'Set MIGRATION_DATABASE_URL to an external host that Docker can reach.' ;;
esac

if [ -z "$admin_user" ]; then
  admin_user=postgres
  case $hostport in
    *.pooler.supabase.com|*.pooler.supabase.com:*)
      migration_user=${authority%%:*}
      case $migration_user in
        feito_migrator.?*) admin_user=postgres.${migration_user#feito_migrator.} ;;
        *) fail 'Use feito_migrator.<project-ref> in MIGRATION_DATABASE_URL for the Session pooler.' ;;
      esac
      ;;
  esac
fi

script_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
export POSTGRES_MIGRATOR_PASSWORD POSTGRES_APP_PASSWORD \
  POSTGRES_AUTH_PASSWORD POSTGRES_IDENTITY_ADMIN_PASSWORD POSTGRES_BACKUP_PASSWORD
PGSSLMODE=require
export PGSSLMODE

set --
case "&${endpoint#*\?}&" in
  *'&sslrootcert=/run/config/feito-postgres-ca.crt&'*)
    : "${FEITO_POSTGRES_CA_FILE:?Set FEITO_POSTGRES_CA_FILE to the absolute path of the certificate}"
    case $FEITO_POSTGRES_CA_FILE in
      /*) ;;
      *) fail 'Use an absolute path in FEITO_POSTGRES_CA_FILE.' ;;
    esac
    [ -f "$FEITO_POSTGRES_CA_FILE" ] && [ -r "$FEITO_POSTGRES_CA_FILE" ] ||
      fail 'The certificate in FEITO_POSTGRES_CA_FILE must be a readable file.'
    set -- --mount "type=bind,source=$FEITO_POSTGRES_CA_FILE,target=/run/config/feito-postgres-ca.crt,readonly"
    ;;
esac

exec docker run --rm -it \
  -e POSTGRES_MIGRATOR_PASSWORD -e POSTGRES_APP_PASSWORD \
  -e POSTGRES_AUTH_PASSWORD -e POSTGRES_IDENTITY_ADMIN_PASSWORD -e POSTGRES_BACKUP_PASSWORD -e PGSSLMODE \
  --volume "$script_dir/postgres-init.sql:/postgres-init.sql:ro" "$@" \
  postgres:18 \
  psql -X -W --single-transaction --set=feito_external=1 \
    --username="$admin_user" --dbname="postgresql://$endpoint" \
    --file=/postgres-init.sql
