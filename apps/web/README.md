# Feito web: installation

**English** | [Português (Brasil)](README.pt-br.md)

Feito web runs with Docker Compose using public images from the GitHub Container Registry. Both setups include PostgreSQL. Choose one:

| Setup | When to use it | What you need |
| --- | --- | --- |
| [A. Caddy](#a-caddy) | Try it on your computer or deploy to a server with a public IP | Ports 80 and 443 open for public deployments |
| [B. Cloudflare Tunnel](#b-cloudflare-tunnel) | A server with no open ports | A domain on Cloudflare |

The commands below work in Bash, Zsh, and Fish and must be run from the repository root.

## Browser usage

The interface opens in the language of your browser when Feito supports it, or in English otherwise. A new local workspace uses that language too, and asks you to choose one if yours isn't available (closing the list picks English). Its time zone comes from your device. A server account opens in the language and time zone set when it was created. Change it in **Settings → Appearance → Language**. Previously selected languages are preserved. The labels below include the Brazilian Portuguese equivalents.

Task descriptions support Markdown: headings, bold, italics, lists, links, blockquotes, code, and tables. Click a description to edit its source; when you leave the field, the formatted text reappears. In the detail view, the description is saved when you leave the field; when creating a task or editing inline, submit the form. Checklists are displayed as part of the text; click the description to change their markers. Formatting also appears in the desktop app and shared project details.

On the **Sign in** (Entrar) screen, choose **Use in this browser without an account** (Usar neste navegador, sem conta) or sign in to your Feito account. The workspace without an account is separate from the account's synced copy. Once **Settings → Offline access** (Ajustes → Acesso offline) indicates that preparation is complete, Feito can be reopened without a connection. Initial preparation requires a network connection and works in the production build.

The browser stores its copy and pending changes in SQLite in OPFS. The first opening on the same origin copies a previous IndexedDB workspace and its queue into SQLite. For accounts, changes sync when the connection returns. An expired session prompts you to sign in again and preserves the queue. **Sign out** (Sair) deletes that account's copy and asks for confirmation if there are pending changes. Use **Settings → Data** (Ajustes → Dados) to export a backup of the open workspace. [Browser workspace implementation](../../docs/06-browser-local-first-implementation.md#implementa%C3%A7%C3%A3o).

## Requirements

- Docker with the Docker Compose plugin, Git, and OpenSSL.
- A `linux/amd64` host. On ARM hosts, such as Apple Silicon or Raspberry Pi, the images run through emulation and are slower.

## Download and configure

```sh
git clone https://github.com/danilo-alm/feito.git
cd feito
```

The `new-env.sh` script generates passwords, secrets, and encryption keys in a private file outside the repository. Provide the HTTPS address you will use to open Feito:

- On your computer: `https://localhost:3000`.
- On a server: your domain, for example `https://feito.example.org`.

The generated file includes `FEITO_PRODUCT_CACHE_MODE=single-process`, which enables the RAM cache for Today, Upcoming, and projects in installations running a single Feito process. If more than one process serves the installation or writes Feito data, use `FEITO_PRODUCT_CACHE_MODE=revision`. To enable the cache in an existing single-process installation, add `FEITO_PRODUCT_CACHE_MODE=single-process` to the environment file and repeat the `up -d --wait` command for your chosen setup. See the [cache guide](../../docs/03-operations.md#cache-interno-de-leituras-do-produto) for operating conditions and the procedure after administrative changes.

> [!IMPORTANT]
> Keep a secure copy of `~/.config/feito/feito.env`. Without the keys in this file, a database backup cannot be decrypted. Reuse the same file for every update.

## A. Caddy

```sh
scripts/new-env.sh ~/.config/feito/feito.env --origin https://localhost:3000
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env up -d --wait
```

Compose starts PostgreSQL 18, applies migrations, and places Caddy in front of the app to handle HTTPS.

- **With a domain**: point DNS to the server and make ports 80 and 443 accessible. Caddy issues the certificate automatically.
- **On `localhost`**: Caddy uses a local certificate authority. To make your browser and [Feito desktop](../desktop/README.md) trust it, export the root certificate and add it to your system's trusted authorities:

  ```sh
  docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env cp caddy:/data/caddy/pki/authorities/local/root.crt ./feito-local-ca.crt
  ```

Continue to [Create the first account](#create-the-first-account).

## B. Cloudflare Tunnel

This setup runs the same services as setup A, including PostgreSQL 18 in Docker, with `cloudflared` in place of Caddy. It carries traffic from Cloudflare to the app, and no container exposes ports.

**Generate the configuration** with your public domain:

```sh
scripts/new-env.sh ~/.config/feito/feito.env --origin https://feito.example.org
```

**Tunnel token.** In the Cloudflare Zero Trust dashboard, open **Networks → Tunnels**, select the tunnel, and copy the value after `--token` in the connector installation command.

```sh
printf 'CLOUDFLARE_TUNNEL_TOKEN=%s\n' 'PASTE_TOKEN_HERE' >> ~/.config/feito/feito.env
```

Under **Public Hostname**, point the domain to the `HTTP` service with URL `app:3000`. Keep only this connector in the tunnel and enable **Always Use HTTPS** for the zone.

**Start the app.**

```sh
docker compose -f compose.prod.tunnel.yaml --env-file ~/.config/feito/feito.env up -d --wait --remove-orphans
```

To confirm public access, `curl -sS https://feito.example.org/api/health` should return `{"status":"ok"}`. See [Operations](../../docs/03-operations.md#produção-com-cloudflare-tunnel) for troubleshooting `502` errors.

## Create the first account

Registration is closed: each account is created from the command line. Use the same Compose file as your chosen setup. The command prompts for a temporary password, and Feito requires a password change on first sign-in.

```sh
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env run --rm cli pnpm admin account:create --email you@example.org
```

The command also asks for the language and time zone of the account. Type to filter the list, move with the arrow keys, and press Enter. To skip the lists, pass both, as in `--language en --timezone Europe/London`.

For setup B, replace `compose.prod.yaml` with `compose.prod.tunnel.yaml` in this and the following commands. Then open the configured address in your browser.

## Attachments

Task attachments are stored, encrypted, in a [Garage](https://garagehq.deuxfleurs.fr/) container that only the internal network can reach. It is required, and `new-env.sh` already writes its credentials. If your environment file does not have them, [add them](../../docs/03-operations.md#anexos-no-garage) before updating. Files can have up to 50 MiB each by default (`ATTACHMENT_MAX_BYTES`, in bytes, up to 200 MiB).

Attachments are not part of the JSON backup, offline copies, desktop sync, public links, or duplicated tasks. Back up the Garage volumes [together with the database](../../docs/03-operations.md#backup-dos-anexos).

## Update and stop

Before updating, create a [backup](../../docs/03-operations.md#backup-e-restauração-isolada). To download new images and restart, update the repository and run `up` again:

```sh
git pull
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env pull
docker compose -f compose.prod.yaml --env-file ~/.config/feito/feito.env up -d --wait --remove-orphans
```

To stop without deleting data, use `down` instead of `up -d --wait`. See [Operations and maintenance](../../docs/03-operations.md) for key rotation, other CLI operations, and running without Docker.
