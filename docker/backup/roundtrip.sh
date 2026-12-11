#!/bin/bash
# Ensaio de backup e restauração com a imagem feito-backup, sem credenciais do R2.
# Um segundo bucket no Garage do projeto de origem faz o papel do R2, e um projeto Compose
# novo, com volumes vazios, recebe a restauração.
#
#   docker/backup/roundtrip.sh ARQUIVO_ENV IMAGEM [PROJETO_ORIGEM]
#
# O projeto de origem (padrão feito-test) já deve estar no ar e migrado com o compose.yaml.
set -euo pipefail

env_file=${1:?Uso: docker/backup/roundtrip.sh ARQUIVO_ENV IMAGEM [PROJETO_ORIGEM]}
image=${2:?Informe a imagem do backup}
source_project=${3:-feito-test}
restore_project=$source_project-restore
root=$(CDPATH='' cd -- "$(dirname -- "$0")/../.." && pwd)
set -a; . "$env_file"; set +a

stand_in=feito-backup-roundtrip
work=$(mktemp -d)
cleanup() {
  docker rm -f "$restore_project-run" >/dev/null 2>&1 || true
  POSTGRES_PORT=0 GARAGE_PORT=0 docker compose -p "$restore_project" -f "$root/compose.yaml" \
    --env-file "$env_file" down -v >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

source_compose=(docker compose -p "$source_project" -f "$root/compose.yaml" --env-file "$env_file")
restore_compose=(docker compose -p "$restore_project" -f "$root/compose.yaml" --env-file "$env_file")
garage() { "${source_compose[@]}" exec -T garage /garage "$@" >/dev/null 2>&1; }

# O bucket que faz o papel do R2 e a chave de leitura do backup, como na instalação.
garage bucket create "$stand_in" || true
garage key import --yes -n backup "$GARAGE_BACKUP_ACCESS_KEY" "$GARAGE_BACKUP_SECRET_KEY" || true
garage bucket allow --read feito-attachments --key backup
garage bucket allow --read --write "$stand_in" --key "$ATTACHMENT_ACCESS_KEY"

common=(
  -e BACKUP_S3_ENDPOINT=http://garage:3900 -e BACKUP_S3_BUCKET="$stand_in" -e BACKUP_S3_REGION=garage
  -e BACKUP_S3_ACCESS_KEY="$ATTACHMENT_ACCESS_KEY" -e BACKUP_S3_SECRET_KEY="$ATTACHMENT_SECRET_KEY"
  -e RESTIC_PASSWORD -e GARAGE_URL=http://garage:3900/feito-attachments -e PGHOST=postgres -e PGDATABASE=feito
)
backup() {
  docker run --rm --network "${source_project}_default" --read-only --tmpfs /tmp \
    --tmpfs /var/lib/feito-backup:uid=999,gid=999 "${common[@]}" \
    -e GARAGE_ACCESS_KEY="$GARAGE_BACKUP_ACCESS_KEY" -e GARAGE_SECRET_KEY="$GARAGE_BACKUP_SECRET_KEY" \
    -e PGUSER=feito_backup -e PGPASSWORD="$POSTGRES_BACKUP_PASSWORD" "$image" "$@"
}
rclone_garage() {
  docker run --rm -i --network "${source_project}_default" --entrypoint rclone \
    -e RCLONE_CONFIG_G_TYPE=s3 -e RCLONE_CONFIG_G_PROVIDER=Other -e RCLONE_CONFIG_G_REGION=garage \
    -e RCLONE_CONFIG_G_ENDPOINT=http://garage:3900 -e RCLONE_CONFIG_G_FORCE_PATH_STYLE=true \
    -e RCLONE_CONFIG_G_ACCESS_KEY_ID="$ATTACHMENT_ACCESS_KEY" -e RCLONE_CONFIG_G_SECRET_ACCESS_KEY="$ATTACHMENT_SECRET_KEY" \
    "$image" --config "" "$@"
}
counts() {
  "$@" exec -T postgres psql -XAtq -U postgres -d feito -c "
    SELECT string_agg(format('%s.%s=%s', schemaname, relname, n), ' ' ORDER BY schemaname, relname)
    FROM (SELECT schemaname, relname,
      (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I.%I', schemaname, relname), false, true, '')))[1]::text AS n
      FROM pg_stat_user_tables WHERE schemaname IN ('identity', 'domain', 'crypto_ops', 'drizzle') AND relname <> 'session') t"
}

# Dois objetos de teste: um continua, o outro é apagado entre os dois backups.
kept=$(uuidgen | tr 'A-Z' 'a-z') removed=$(uuidgen | tr 'A-Z' 'a-z')
echo "objeto mantido" | rclone_garage rcat "g:feito-attachments/$kept"
echo "objeto removido" | rclone_garage rcat "g:feito-attachments/$removed"

backup run
before=$(counts "${source_compose[@]}")
rclone_garage deletefile "g:feito-attachments/$removed"
backup run

rclone_garage lsf -R "g:$stand_in/attachments" > "$work/stand-in"
grep -qx "current/$kept" "$work/stand-in" || { echo "Faltou current/$kept"; exit 1; }
grep -q "^deleted/[0-9-]*/$removed\$" "$work/stand-in" || { echo "Faltou deleted/*/$removed"; exit 1; }
! grep -qx "current/$removed" "$work/stand-in" || { echo "current/ manteve o objeto apagado"; exit 1; }
rclone_garage lsf "g:feito-attachments" | sort > "$work/source-objects"

# Instalação nova, com volumes vazios e as mesmas credenciais.
POSTGRES_PORT=0 GARAGE_PORT=0 "${restore_compose[@]}" up -d --wait postgres garage
docker create --name "$restore_project-run" --network "${restore_project}_default" --read-only --tmpfs /tmp \
  --tmpfs /var/lib/feito-backup:uid=999,gid=999 "${common[@]}" \
  -e GARAGE_ACCESS_KEY="$ATTACHMENT_ACCESS_KEY" -e GARAGE_SECRET_KEY="$ATTACHMENT_SECRET_KEY" \
  -e PGUSER=postgres -e PGPASSWORD="$POSTGRES_BOOTSTRAP_PASSWORD" \
  -e BACKUP_S3_ENDPOINT="http://$source_project-garage-1:3900" \
  -e GARAGE_URL="http://$restore_project-garage-1:3900/feito-attachments" -e PGHOST="$restore_project-postgres-1" \
  "$image" restore latest >/dev/null
# O "R2" fica na rede do projeto de origem, e o destino na do projeto restaurado: as duas redes
# têm um `garage`, por isso o contêiner usa os nomes completos.
docker network connect "${source_project}_default" "$restore_project-run"
docker start -a "$restore_project-run"

after=$(POSTGRES_PORT=0 GARAGE_PORT=0 counts "${restore_compose[@]}")
[ "$before" = "$after" ] || { printf 'Contagens diferentes\nantes:  %s\ndepois: %s\n' "$before" "$after"; exit 1; }

docker run --rm --network "${restore_project}_default" --entrypoint rclone \
  -e RCLONE_CONFIG_G_TYPE=s3 -e RCLONE_CONFIG_G_PROVIDER=Other -e RCLONE_CONFIG_G_REGION=garage \
  -e RCLONE_CONFIG_G_ENDPOINT=http://garage:3900 -e RCLONE_CONFIG_G_FORCE_PATH_STYLE=true \
  -e RCLONE_CONFIG_G_ACCESS_KEY_ID="$ATTACHMENT_ACCESS_KEY" -e RCLONE_CONFIG_G_SECRET_ACCESS_KEY="$ATTACHMENT_SECRET_KEY" \
  "$image" --config "" lsf "g:feito-attachments" | sort > "$work/restored-objects"
# O objeto apagado depois do primeiro snapshot volta, porque o snapshot mais recente é do mesmo dia.
grep -qx "$removed" "$work/restored-objects" || { echo "A restauração não trouxe $removed"; exit 1; }
comm -23 "$work/source-objects" "$work/restored-objects" | grep . && { echo 'Objetos faltando na restauração'; exit 1; }

echo "Ensaio de backup e restauração concluído: $(wc -l < "$work/restored-objects" | tr -d ' ') objetos."
