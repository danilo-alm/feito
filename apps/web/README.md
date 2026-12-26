# Feito web: installation

**English** | [Português (Brasil)](README.pt-br.md)

Feito web runs with Docker Compose using public images from the GitHub Container Registry. The setup includes PostgreSQL 18, Garage for attachments, and Caddy for HTTPS. Run the commands below from the repository root.

## Requirements

- Docker with the Docker Compose plugin, Git, and OpenSSL.
- A `linux/amd64` host. On ARM hosts, such as Apple Silicon or Raspberry Pi, the images run through emulation and are slower.
- For a public server: a domain pointing to it and ports 80 and 443 open.

## Install

```sh
git clone https://github.com/danilo-alm/feito.git
cd feito
scripts/new-env.sh ~/.config/feito/feito.env --origin https://localhost:3000
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env up -d --wait
```

`new-env.sh` generates passwords, secrets, and encryption keys in a private file outside the repository. In `--origin`, use the HTTPS address you will open Feito at: `https://localhost:3000` on your computer, or your domain on a server, such as `https://feito.example.org`.

Compose starts the database, applies migrations, and starts the app behind Caddy:

- **With a domain**, Caddy issues the certificate automatically.
- **On `localhost`**, Caddy uses a local certificate authority. For your browser and [Feito desktop](../desktop/README.md) to trust it, export the root certificate and add it to your system's trusted authorities:

  ```sh
  docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env cp caddy:/data/caddy/pki/authorities/local/root.crt ./feito-local-ca.crt
  ```

> [!IMPORTANT]
> Keep a secure copy of `~/.config/feito/feito.env` and reuse it for every update. Without its keys, a database backup cannot be decrypted.

## Create the first account

Registration is closed, so accounts are created from the command line. The command asks for a temporary password, which Feito requires you to change on first sign-in. Language, time zone, and name are chosen in the app.

```sh
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm cli pnpm admin account:create --email you@example.org
```

The other account commands run the same way: `account:list` takes no option, and `account:reset-password`, `account:revoke-sessions`, `account:disable`, and `account:enable` take `--email`.

Then open the configured address in your browser.

## Administer from the app

To manage accounts without the terminal, let your account administer the installation:

```sh
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm cli pnpm admin account:grant-admin --email you@example.org
```

Then choose **Administration** in the menu under your name, on the web or in the desktop app. It asks for your password and stays open for 15 minutes. There you can:

- invite people with a single-use link and create links to reset a password. Feito doesn't send email: you deliver the link yourself;
- limit attachments, storage, MCP, and public links, by group or for one account;
- disable or delete accounts, and see what was done and the state of the server.

You see each account's email, last access, and storage used, never its tasks. `account:revoke-admin` removes the permission.

## Attachments

Attachments are stored encrypted in a [Garage](https://garagehq.deuxfleurs.fr/) container reachable only from the internal network. `new-env.sh` already writes its credentials. Each file can have up to 50 MiB by default (`ATTACHMENT_MAX_BYTES`, in bytes, up to 200 MiB).

The JSON backup you export from the app doesn't include attachments. The server backup below does.

## Server backup

The optional `backup` service copies the whole database, covering every account, and all attachments to a Cloudflare R2 bucket once a day. The database dump goes to an encrypted Restic repository, and the attachments, already encrypted by the app, are mirrored as they are. Restoring brings back the whole installation, never a single account.

The backup holds identities, password hashes, and wrapped data keys, but not the keys that open them. Keep the environment file, with its `DATA_KEK_*` keys and `RESTIC_PASSWORD`, outside this host and outside the backup bucket: without them, the backup cannot be decrypted.

### Turn it on

1. In the Cloudflare dashboard, create an R2 bucket, for example `feito-backup`. Under **Settings → Object lifecycle rules**, add a rule that deletes objects with the `attachments/deleted/` prefix after 45 days. The period counts from the deletion and must be longer than the age of the oldest snapshot, 31 days with the default retention, because that snapshot still refers to attachments deleted after it. If you increase the retention, increase the rule by the same amount.
2. Under **R2 → Manage API tokens**, create a token with **Object Read & Write** limited to that bucket. Copy the Access Key ID and the Secret Access Key. The bucket URL is in the bucket's **Settings**, under **S3 API**.
3. In the environment file, add `COMPOSE_PROFILES=backup` and fill in `BACKUP_S3_URL`, `BACKUP_S3_ACCESS_KEY`, and `BACKUP_S3_SECRET_KEY`.
4. Register the backup's read-only key in Garage. Garage keeps keys in its own metadata, so repeat this step after restoring into new volumes.

   ```sh
   set -a; . ~/.config/feito/feito.env; set +a
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec garage \
     /garage key import --yes -n backup "$GARAGE_BACKUP_ACCESS_KEY" "$GARAGE_BACKUP_SECRET_KEY"
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec garage \
     /garage bucket allow --read feito-attachments --key backup
   ```

5. Start the services. The first backup runs as soon as the service starts, and the following ones at `BACKUP_TIME` (`03:00` UTC by default; set `BACKUP_TZ` to use another time zone).

   ```sh
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env up -d --wait --remove-orphans
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env logs -f backup
   ```

By default, it keeps 7 daily, 4 weekly, and 2 monthly snapshots (`BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY`). R2 doesn't charge for data transfer out, and the first 10 GB stored each month are free ([R2 pricing](https://developers.cloudflare.com/r2/pricing/)). The R2 token stays on the host, so whoever takes over the host can erase the bucket: to guard against that, also keep a copy the host cannot reach.

### Check it

The service turns `unhealthy` when the last finished backup is more than 26 hours old, which `docker compose ps` shows. A failure appears in the log and is retried at the next scheduled time. To run or inspect a backup now:

```sh
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec backup feito-backup run
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec backup feito-backup snapshots
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec backup feito-backup check
```

To be warned when a backup fails or stops running, create a monitor on [healthchecks.io](https://healthchecks.io/) or a **Push** monitor in Uptime Kuma, set `BACKUP_PING_URL` to its URL, and run `up -d` again. A URL without a query string follows the healthchecks.io format, with `/start` and `/fail`. A URL with a query string, such as the Uptime Kuma one, is only called on success, so set the monitor's interval slightly above 24 hours.

### Restore

Restoring starts from an installation with empty volumes, before the first `up`, and uses the same environment file, with the keys in use when the snapshot was made. It refuses a database that already has Feito tables or an attachment bucket that has objects.

```sh
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm backup-restore snapshots
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm backup-restore restore latest
```

Instead of `latest`, you can give the ID of a snapshot from the list. The command restores the database and the attachments and ends every session, so everyone signs in again. Then:

1. Repeat step 4 of [Turn it on](#turn-it-on) and run `up -d --wait`.
2. Confirm that you can sign in, read, and write before opening access. If the snapshot is older than data written afterwards with the same keys, [rotate the keys](#key-rotation) **before writing again**.

An attachment created and deleted in the few seconds between the database dump and the file copy stays listed without its file.

## Database access

PostgreSQL is published only on the server's loopback, at `127.0.0.1:5434`: you can reach it from inside the server, or from another machine through an SSH tunnel, never directly from the network. Set `POSTGRES_HOST_PORT` in the environment file if 5434 is taken.

```sh
ssh -N -L 5434:127.0.0.1:5434 user@server
```

Then connect your client to `127.0.0.1:5434`, database `feito`, user `postgres`, with the `POSTGRES_BOOTSTRAP_PASSWORD` from the environment file. This is a superuser; task content stays encrypted in the database.

## Metrics

To collect metrics with a Prometheus on the same host:

1. Create the Docker network that Prometheus also uses, if it doesn't exist: `docker network create metrics`. For another name, set `FEITO_METRICS_NETWORK`.
2. In the environment file, add `metrics` to `COMPOSE_PROFILES`, for example `COMPOSE_PROFILES=backup,metrics`. `new-env.sh` already writes `POSTGRES_MONITORING_PASSWORD`.
3. Run `up -d --wait` again. In Prometheus, add one job per path, all with the target `feito-metrics:9100`:

   ```yaml
   - job_name: feito-app
     metrics_path: /app
     static_configs: [{ targets: ["feito-metrics:9100"] }]
   ```

   Repeat for `/caddy`, `/garage`, and `/postgres`.

No metrics port is published on the host, and the metric labels carry no IDs, search text, or account content.

## Key rotation

Task data is encrypted with a data key per account, which is itself wrapped by the key in `DATA_KEK_V1`. To rotate them:

1. Make a [backup](#server-backup). In the environment file, add a new key, `DATA_KEK_V2=` followed by the output of `openssl rand -base64 32`, set `DATA_KEK_ACTIVE_VERSION=2`, and keep `DATA_KEK_V1`. Then run `up -d --wait`. Up to `DATA_KEK_V3` is accepted.
2. The first time, create the database role that rotates keys, and set its password at the prompt:

   ```sh
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec -T postgres psql -U postgres -d feito < scripts/postgres-maintenance.sql
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec postgres psql -U postgres -d feito -c "CREATE ROLE feito_rotation LOGIN IN ROLE feito_keys"
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec postgres psql -U postgres -d feito -c "\password feito_rotation"
   ```

   Then add `KEY_MAINTENANCE_DATABASE_URL=postgresql://feito_rotation:PASSWORD@postgres:5432/feito` to the environment file, with that password.
3. List each account's ID:

   ```sh
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec postgres psql -U postgres -d feito -c 'SELECT email, tenant_id FROM identity."user"'
   ```

4. For each account, set `TENANT_ID` and run:

   ```sh
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm cli pnpm keys kek:rewrap --tenant "$TENANT_ID"
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm cli pnpm keys dek:activate --tenant "$TENANT_ID"
   docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm cli pnpm keys dek:rekey --tenant "$TENANT_ID"
   ```

`kek:rewrap` rewraps the data keys with the new key, `dek:activate` creates a new data key, and `dek:rekey` encrypts the records again with it. Run `kek:rewrap` or `dek:rekey` again to resume an interrupted batch. Keep the old keys for as long as you keep snapshots that need them.

## Update and stop

Before updating, make sure there is a recent [backup](#check-it). Then:

```sh
git pull
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env pull
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env up -d --wait --remove-orphans
```

To stop without deleting data, run the same command with `down`.
