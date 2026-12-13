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

Then open the configured address in your browser.

## Using it in the browser

On the **Sign in** screen, sign in to your account or choose **Use in this browser without an account**, a separate workspace stored only in this browser. The browser keeps a copy of your tasks and pending changes, which sync when the connection returns. Once **Settings → Offline access** shows that preparation is complete, Feito opens without a connection. **Sign out** deletes that account's copy from the browser.

The interface follows your browser's language, falling back to English; change it in **Settings → Appearance → Language**. Task descriptions support Markdown. Use **Settings → Data** to export a backup of the open workspace.

## Attachments

Attachments are stored encrypted in a [Garage](https://garagehq.deuxfleurs.fr/) container reachable only from the internal network. `new-env.sh` already writes its credentials. Each file can have up to 50 MiB by default (`ATTACHMENT_MAX_BYTES`, in bytes, up to 200 MiB).

Attachments are not part of the JSON backup, offline copies, or desktop sync. The server backup below covers them.

## Server backup

The optional `backup` service copies the whole database, covering every account, and all attachments to a Cloudflare R2 bucket once a day. The database dump goes to an encrypted Restic repository, and the attachments, already encrypted by the app, are mirrored as they are. Restoring brings back the whole installation, never a single account. To turn it on, create the bucket and an R2 token, add `COMPOSE_PROFILES=backup` and the `BACKUP_S3_*` variables to the environment file, and follow [Backup on Cloudflare R2](../../docs/03-operations.md#backup-no-cloudflare-r2). That section also covers restoring and upgrading an existing installation.

To collect metrics with a Prometheus on the same host, add `metrics` to `COMPOSE_PROFILES` and follow [Metrics for Prometheus](../../docs/03-operations.md#métricas-para-o-prometheus).

## Update and stop

Before updating, make sure there is a recent [backup](../../docs/03-operations.md#backup-no-cloudflare-r2), for example with `docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env exec backup feito-backup run`. Then:

```sh
git pull
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env pull
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env up -d --wait --remove-orphans
```

To stop without deleting data, run the same command with `down`. See [Operations and maintenance](../../docs/03-operations.md) for key rotation, the product cache, and other CLI operations.
