#!/bin/bash
# Backup do Feito para um bucket S3 (Cloudflare R2): o dump do PostgreSQL vai para um
# repositório Restic cifrado em restic/, e os anexos, já cifrados pelo app, são espelhados
# em attachments/current/. Objetos que saem do Garage vão para attachments/deleted/<data UTC>/,
# onde uma regra de lifecycle do bucket os remove depois do prazo de retenção.
#
#   feito-backup daemon             executa todo dia em BACKUP_TIME (padrão do contêiner)
#   feito-backup run                executa um backup agora
#   feito-backup snapshots          lista os snapshots do banco
#   feito-backup check              confere a estrutura e 5% dos dados do repositório
#   feito-backup restore SNAPSHOT   restaura banco e anexos numa instalação vazia
#   feito-backup health             healthcheck do contêiner
set -euo pipefail

# FEITO_BACKUP_STATE_DIR só existe para os testes do script; o contêiner usa o volume padrão.
readonly state_dir=${FEITO_BACKUP_STATE_DIR:-/var/lib/feito-backup}
readonly max_age_seconds=$((26 * 3600))
readonly current=attachments/current
readonly deleted=attachments/deleted

log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*"; }
fail() { log "ERROR: $*" >&2; exit 1; }

require() {
  local name
  for name in "$@"; do
    [ -n "${!name:-}" ] || fail "Set $name in the environment file."
  done
}

configure() {
  require BACKUP_S3_URL BACKUP_S3_ACCESS_KEY BACKUP_S3_SECRET_KEY \
    RESTIC_PASSWORD GARAGE_URL GARAGE_ACCESS_KEY GARAGE_SECRET_KEY PGHOST PGUSER PGPASSWORD PGDATABASE
  # A URL do bucket, como o painel do R2 mostra: https://<ACCOUNT_ID>.r2.cloudflarestorage.com/<bucket>
  local url=${BACKUP_S3_URL%/}
  [[ $url =~ ^https?://[^/]+/[^/]+$ ]] ||
    fail 'BACKUP_S3_URL must be the bucket URL, such as https://<ACCOUNT_ID>.r2.cloudflarestorage.com/feito-backup.'
  local endpoint=${url%/*} bucket=${url##*/}
  local region=${BACKUP_S3_REGION:-auto} provider=Other
  case $endpoint in
    *.r2.cloudflarestorage.com) provider=Cloudflare ;;
  esac

  export RESTIC_REPOSITORY="s3:$url/restic"
  export AWS_ACCESS_KEY_ID=$BACKUP_S3_ACCESS_KEY AWS_SECRET_ACCESS_KEY=$BACKUP_S3_SECRET_KEY
  export RESTIC_CACHE_DIR=$state_dir/cache
  restic_options=(-o "s3.region=$region")

  # Remotes do rclone só por variáveis: nenhum arquivo de configuração guarda as chaves.
  export RCLONE_CONFIG_BACKUP_TYPE=s3 RCLONE_CONFIG_BACKUP_PROVIDER=$provider
  export RCLONE_CONFIG_BACKUP_ENDPOINT=$endpoint RCLONE_CONFIG_BACKUP_REGION=$region
  export RCLONE_CONFIG_BACKUP_ACCESS_KEY_ID=$BACKUP_S3_ACCESS_KEY
  export RCLONE_CONFIG_BACKUP_SECRET_ACCESS_KEY=$BACKUP_S3_SECRET_KEY
  # Um token do R2 limitado ao bucket não pode consultar nem criar buckets.
  export RCLONE_CONFIG_BACKUP_NO_CHECK_BUCKET=true

  export RCLONE_CONFIG_GARAGE_TYPE=s3 RCLONE_CONFIG_GARAGE_PROVIDER=Other
  export RCLONE_CONFIG_GARAGE_ENDPOINT=${GARAGE_URL%/*} RCLONE_CONFIG_GARAGE_REGION=garage
  export RCLONE_CONFIG_GARAGE_ACCESS_KEY_ID=$GARAGE_ACCESS_KEY
  export RCLONE_CONFIG_GARAGE_SECRET_ACCESS_KEY=$GARAGE_SECRET_KEY
  export RCLONE_CONFIG_GARAGE_FORCE_PATH_STYLE=true

  source_bucket=garage:${GARAGE_URL##*/}
  target=backup:$bucket
  # Os objetos têm nomes únicos e nunca mudam: o tamanho basta para saber se já foram copiados.
  rclone_options=(--config "" --size-only --fast-list --stats 1h --stats-one-line --stats-log-level NOTICE)
}

lock() {
  # /tmp é um tmpfs do contêiner: um `exec` manual e o daemon disputam o mesmo lock.
  mkdir /tmp/feito-backup.lock 2>/dev/null || fail 'Another backup or restore is running.'
  locked=1
}

# Avisa um monitor externo (healthchecks.io, Uptime Kuma) quando BACKUP_PING_URL está definida.
# `notify` sinaliza sucesso; `notify start` e `notify fail` seguem o formato do healthchecks.io,
# <url>/start e <url>/fail, e ficam de fora quando a URL tem query string, como o push do Uptime Kuma.
# O aviso nunca interrompe o backup, e a URL, que carrega o token do monitor, não vai para o log.
notify() {
  local url=${BACKUP_PING_URL:-} event=${1:-}
  [ -n "$url" ] || return 0
  if [ -n "$event" ]; then
    [[ $url != *\?* ]] || return 0
    url=${url%/}/$event
  fi
  curl --fail --silent --show-error --max-time 10 --retry 2 --output /dev/null "$url" 2>/dev/null ||
    log "Could not reach the monitor${event:+ ($event)}."
}

on_exit() {
  local status=$?
  [ -z "${locked:-}" ] || rmdir /tmp/feito-backup.lock
  if [ -n "${notifying:-}" ]; then
    if [ "$status" = 0 ]; then notify; else notify fail; fi
  fi
}
trap on_exit EXIT

ensure_repository() {
  local status=0
  restic "${restic_options[@]}" cat config >/dev/null 2>&1 || status=$?
  case $status in
    0) ;;
    10) log 'Creating the Restic repository.'; restic "${restic_options[@]}" init ;;
    *) fail "Could not open the Restic repository (exit code $status)." ;;
  esac
}

run() {
  notify start
  notifying=1
  configure
  lock
  ensure_repository
  local today
  today=$(date -u +%F)

  # 1. Copia os objetos novos antes do dump, para que quase todos os que ele cita já estejam no bucket.
  log 'Copying new attachments.'
  rclone copy "$source_bucket" "$target/$current" "${rclone_options[@]}"

  # 2. Snapshot consistente do banco, sem parar o app. O Restic descarta o snapshot se o pg_dump falhar.
  # Sem compressão no pg_dump, o Restic deduplica entre os dias e comprime por conta própria.
  log 'Sending the PostgreSQL dump.'
  restic "${restic_options[@]}" backup --host feito --tag feito --stdin-from-command --stdin-filename feito.dump -- \
    pg_dump --format=custom --compress=0 --no-password

  # 3. Espelha o Garage. O que saiu dele vai para deleted/<hoje> em vez de ser apagado.
  log 'Mirroring attachments.'
  rclone sync "$source_bucket" "$target/$current" --backup-dir "$target/$deleted/$today" "${rclone_options[@]}"

  # 4. Retenção. O prune e a leitura de amostra rodam uma vez por semana, no domingo.
  log 'Applying retention.'
  local forget=(forget --tag feito --keep-daily "${BACKUP_KEEP_DAILY:-7}"
    --keep-weekly "${BACKUP_KEEP_WEEKLY:-4}" --keep-monthly "${BACKUP_KEEP_MONTHLY:-2}")
  if [ "$(date +%u)" = 7 ]; then
    restic "${restic_options[@]}" "${forget[@]}" --prune
    restic "${restic_options[@]}" check --read-data-subset=5%
  else
    restic "${restic_options[@]}" "${forget[@]}"
  fi

  date +%s > "$state_dir/last-success"
  # A página Instalação da administração mostra este instante. Uma falha aqui não invalida o backup.
  psql -XAtq -c 'INSERT INTO identity.backup_status (finished_at) VALUES (now())
    ON CONFLICT (id) DO UPDATE SET finished_at = excluded.finished_at' >/dev/null 2>&1 ||
    log 'Could not record the backup in the database.'
  log 'Backup finished.'
}

snapshots() {
  configure
  restic "${restic_options[@]}" snapshots --tag feito
}

check() {
  configure
  restic "${restic_options[@]}" check --read-data-subset=5%
}

restore() {
  local snapshot=${1:-}
  [ -n "$snapshot" ] || fail 'Give a snapshot: feito-backup restore latest, or an ID from feito-backup snapshots.'
  configure
  lock

  local tables
  tables=$(psql -XAtq -c "SELECT count(*) FROM information_schema.tables WHERE table_schema IN ('identity', 'domain', 'crypto_ops')")
  [ "$tables" = 0 ] || fail 'The target database already has Feito tables. Restore into an installation with empty volumes.'
  [ -z "$(rclone lsf "$source_bucket" --max-depth 1 --config "" | head -n 1)" ] ||
    fail 'The target attachment bucket is not empty. Restore into an installation with empty volumes.'

  local json id time day
  json=$(restic "${restic_options[@]}" snapshots --tag feito --json "$snapshot")
  id=$(jq -er '.[-1].short_id' <<< "$json") || fail "Snapshot $snapshot not found."
  time=$(jq -er '.[-1].time' <<< "$json")
  day=$(date -u -d "$time" +%F)
  log "Restoring snapshot $id, from $time."

  psql -XAtq -v roles_only=1 -f /usr/share/feito-backup/postgres-maintenance.sql >/dev/null
  restic "${restic_options[@]}" dump "$id" feito.dump |
    pg_restore --exit-on-error --single-transaction --dbname="$PGDATABASE"
  # Sessões do snapshot não voltam a valer: todos entram de novo.
  psql -XAtq -c 'DELETE FROM identity.session' >/dev/null

  # current/ tem tudo o que ainda existia no último backup. Os objetos que o snapshot cita e
  # que saíram depois estão nas pastas deleted/ do dia do snapshot em diante.
  log 'Copying attachments.'
  rclone copy "$target/$current" "$source_bucket" "${rclone_options[@]}"
  local folder
  while IFS= read -r folder; do
    folder=${folder%/}
    if [[ ! $folder < $day ]]; then
      rclone copy "$target/$deleted/$folder" "$source_bucket" "${rclone_options[@]}"
    fi
  done < <(rclone lsf "$target/$deleted" --dirs-only --config "")

  log 'Restore finished. Before opening access, follow the next steps in apps/web/README.md.'
}

health() {
  local reference
  if [ -f "$state_dir/last-success" ]; then
    reference=$(cat "$state_dir/last-success")
  else
    reference=$(cat "$state_dir/started" 2>/dev/null || echo 0)
  fi
  [ $(( $(date +%s) - reference )) -lt "$max_age_seconds" ]
}

seconds_until() {
  local now next
  now=$(date +%s)
  next=$(date -d "today $1" +%s)
  [ "$next" -gt "$now" ] || next=$(date -d "tomorrow $1" +%s)
  echo $((next - now))
}

daemon() {
  local at=${BACKUP_TIME:-03:00}
  [[ $at =~ ^([01][0-9]|2[0-3]):[0-5][0-9]$ ]] || fail "BACKUP_TIME must be in HH:MM format ($at)."
  configure
  [ -f "$state_dir/started" ] || date +%s > "$state_dir/started"
  # O primeiro backup não espera o horário: ativar o perfil já deixa uma cópia.
  if [ ! -f "$state_dir/last-success" ]; then
    "$0" run || log 'The backup failed; it will run again at the next scheduled time.'
  fi
  while true; do
    log "Next backup at $at (${TZ:-UTC})."
    sleep "$(seconds_until "$at")"
    # Um processo próprio: dentro de `( run ) ||` o Bash ignoraria o `set -e` e seguiria depois de um erro.
    "$0" run || log 'The backup failed; it will run again at the next scheduled time.'
  done
}

case ${1:-} in
  daemon) daemon ;;
  run) run ;;
  snapshots) snapshots ;;
  check) check ;;
  restore) shift; restore "$@" ;;
  health) health ;;
  *) fail 'Usage: feito-backup daemon | run | snapshots | check | restore SNAPSHOT | health' ;;
esac
