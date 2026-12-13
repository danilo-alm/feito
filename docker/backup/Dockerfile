# Imagem do serviço de backup (perfil `backup` do compose.prod.yaml).
# Construa a partir da raiz: docker build -f docker/backup/Dockerfile .
# A base traz o pg_dump da mesma versão do servidor; restic, rclone e curl vêm dos pacotes assinados do Debian.
FROM postgres:18

RUN apt-get update \
 && apt-get install -y --no-install-recommends restic rclone jq curl ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && install -d -o postgres -g postgres -m 700 /var/lib/feito-backup

COPY scripts/postgres-maintenance.sql /usr/share/feito-backup/postgres-maintenance.sql
COPY docker/backup/feito-backup.sh /usr/local/bin/feito-backup

USER postgres
ENTRYPOINT ["feito-backup"]
CMD ["daemon"]
