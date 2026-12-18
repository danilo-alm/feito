#!/bin/sh
# Generates a configuration file with all of Feito's secrets.
#
#   scripts/new-env.sh ~/.config/feito/dev.env
#   scripts/new-env.sh ~/.config/feito/prod.env --origin https://feito.example.org --supabase
#
# Keep the file outside the project: Next.js loads any .env at the root and
# would hand every password to the HTTP server.
set -eu

usage='Usage: scripts/new-env.sh FILE [--origin HTTPS_ORIGIN]
  [--supabase | --supabase-direct] [--project-ref REF] [--pooler-host HOST]

--supabase         Use the Supabase Session pooler (IPv4).
--supabase-direct  Use the direct Supabase connection.
--project-ref      Give the project reference without a prompt.
--pooler-host      Give the Session pooler host without a prompt.'

fail() { printf '%s\n' "$@" >&2; exit 1; }

if [ "${1-}" = --help ]; then
  printf '%s\n' "$usage"
  exit 0
fi
file=${1:?$usage}
shift

origin=https://localhost:3000
supabase_mode=
project_ref=
pooler_host=

# The origin may also be the second argument.
if [ "$#" -gt 0 ]; then
  case $1 in
    -*) ;;
    *) origin=${1:-$origin}; shift ;;
  esac
fi

while [ "$#" -gt 0 ]; do
  case $1 in
    --supabase) supabase_mode=session ;;
    --supabase-direct) supabase_mode=direct ;;
    --origin|--project-ref|--pooler-host)
      case ${2-} in
        ''|-*) fail "Give a value for $1." ;;
      esac
      case $1 in
        --origin) origin=$2 ;;
        --project-ref) project_ref=$2 ;;
        --pooler-host) pooler_host=$2 ;;
      esac
      shift
      ;;
    *) fail "Unknown argument: $1" "$usage" ;;
  esac
  shift
done

case $origin in
  https://*) ;;
  *) fail "The origin must start with https:// ($origin)." ;;
esac

if [ -e "$file" ]; then
  fail "$file already exists; it will not be overwritten."
fi

if [ -n "$pooler_host" ] && [ "$supabase_mode" != session ]; then
  fail 'Use --pooler-host with --supabase.'
fi
if [ -n "$project_ref" ] && [ -z "$supabase_mode" ]; then
  fail 'Use --project-ref with --supabase or --supabase-direct.'
fi

db_port=5432
db_endpoint="127.0.0.1:$db_port/feito"
db_user_suffix=
if [ -n "$supabase_mode" ]; then
  if [ -z "$project_ref" ]; then
    printf 'Supabase project reference: ' >&2
    IFS= read -r project_ref || fail 'Give the reference with --project-ref.'
  fi
  case $project_ref in
    ''|*[!abcdefghijklmnopqrstuvwxyz0123456789]*)
      fail 'Give only the Supabase project reference, with lowercase letters and digits.' ;;
  esac

  db_host="db.$project_ref.supabase.co"
  if [ "$supabase_mode" = session ]; then
    if [ -z "$pooler_host" ]; then
      printf 'Session pooler host (Connect → Session pooler → View parameters → host): ' >&2
      IFS= read -r pooler_host || fail 'Give the host with --pooler-host.'
    fi
    pooler_label=${pooler_host%.pooler.supabase.com}
    case $pooler_label in
      ''|-*|*-|*[!abcdefghijklmnopqrstuvwxyz0123456789-]*)
        fail 'Give only the Session pooler host, for example aws-0-region.pooler.supabase.com.' ;;
    esac
    [ "$pooler_host" = "$pooler_label.pooler.supabase.com" ] ||
      fail 'The Session pooler host must end with .pooler.supabase.com.'
    db_host=$pooler_host
    db_user_suffix=.$project_ref
  fi
  db_endpoint="$db_host:$db_port/postgres?sslmode=verify-full&sslrootcert=/run/config/feito-postgres-ca.crt"
fi

hostport=${origin#https://}
case $hostport in
  *:*) https_port=${hostport##*:} ;;
  *) https_port=443 ;;
esac

hex() { openssl rand -hex 32; }
app=$(hex) auth=$(hex) migrator=$(hex) identity_admin=$(hex)

umask 077
mkdir -p "$(dirname "$file")"
cat > "$file" <<EOF
# App and HTTPS
FEITO_ORIGIN=$origin
FEITO_HTTPS_PORT=$https_port
FEITO_PRODUCT_CACHE_MODE=single-process

# App secrets
BETTER_AUTH_SECRET=$(hex)
IMPORT_PREVIEW_SECRET=$(hex)

# Data encryption
DATA_KEK_ACTIVE_VERSION=1
DATA_KEK_V1=$(openssl rand -base64 32)

# Attachments in Garage
ATTACHMENT_ACCESS_KEY=GK$(openssl rand -hex 16)
ATTACHMENT_SECRET_KEY=$(hex)
GARAGE_RPC_SECRET=$(hex)

# PostgreSQL and role credentials
POSTGRES_PORT=$db_port
POSTGRES_BOOTSTRAP_PASSWORD=$(hex)
POSTGRES_MIGRATOR_PASSWORD=$migrator
POSTGRES_APP_PASSWORD=$app
POSTGRES_AUTH_PASSWORD=$auth
POSTGRES_IDENTITY_ADMIN_PASSWORD=$identity_admin
POSTGRES_BACKUP_PASSWORD=$(hex)

# Backup to R2: turn on with COMPOSE_PROFILES=backup and fill in the destination
GARAGE_BACKUP_ACCESS_KEY=GK$(openssl rand -hex 16)
GARAGE_BACKUP_SECRET_KEY=$(hex)
RESTIC_PASSWORD=$(hex)
BACKUP_S3_URL=
BACKUP_S3_ACCESS_KEY=
BACKUP_S3_SECRET_KEY=
BACKUP_PING_URL=

# Metrics for a Prometheus on the same host: turn on with COMPOSE_PROFILES=metrics
POSTGRES_MONITORING_PASSWORD=$(hex)

# Garage address for running without Docker
GARAGE_PORT=3900
ATTACHMENT_STORAGE_URL=http://127.0.0.1:3900/feito-attachments

# PostgreSQL URLs for running without Docker
DOMAIN_DATABASE_URL='postgresql://feito_app$db_user_suffix:$app@$db_endpoint'
AUTH_DATABASE_URL='postgresql://feito_auth$db_user_suffix:$auth@$db_endpoint'
MIGRATION_DATABASE_URL='postgresql://feito_migrator$db_user_suffix:$migrator@$db_endpoint'
IDENTITY_ADMIN_DATABASE_URL='postgresql://feito_identity_admin$db_user_suffix:$identity_admin@$db_endpoint'
EOF
echo "Created $file"
