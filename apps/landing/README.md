# Feito landing page

A static page at `getfeito.app`, served from its own image by the [landing workflow](../../.github/workflows/landing.yml). It has no cookies; it counts visits and clicks anonymously with the server's Umami.

```bash
pnpm dev:landing                                # from the repository root, http://127.0.0.1:1440
pnpm --filter @feito/landing exec playwright install chromium
pnpm --filter @feito/landing shots               # photos and Open Graph images
LANDING_URL=https://feito.example pnpm --filter @feito/landing build
pnpm --filter @feito/landing preview             # serve the build at http://127.0.0.1:1441
pnpm --filter @feito/landing test:e2e            # run against the built pages in Chromium
```

To add a language, add its copy to `src/copy/`, list it in [`src/locales.ts`](src/locales.ts) and add its capture to `scripts/shots.mjs`.

## Production

The workflow builds `dist/` with `LANDING_URL=https://getfeito.app`, packs it with [`docker/Caddyfile`](docker/Caddyfile) into `ghcr.io/danilo-alm/feito-landing` (tags `main` and `sha-<commit>`) and, on `main`, applies [`compose.yaml`](compose.yaml) on the server with the image of that commit. It uses the same `FEITO_DEPLOY_*` secrets and `production` environment as the app deploy, and the repository variable `LANDING_UMAMI_WEBSITE_ID`.

On the server, the container listens on `127.0.0.1:3003`, and the edge proxy sends `getfeito.app` there. It joins the external Docker network `analytics`, where Umami answers as `umami:3000`, and serves it under `/u/`. The edge proxy and the Umami setup live in the server's infrastructure repository.
