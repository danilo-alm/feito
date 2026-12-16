# Feito landing page

A static page at `getfeito.app`, served from its own image by the [landing workflow](../../.github/workflows/landing.yml). It has no cookies; it counts visits and clicks anonymously with the server's Umami.

- **HTML.** `scripts/prerender.mjs` renders [`src/page.tsx`](src/page.tsx) once per language with React on the server. [`src/main.ts`](src/main.ts) wires up the controls and loads React for the app's shared language picker as the footer approaches the viewport.
- **Before first paint.** A short script in `<head>` ([`src/head.ts`](src/head.ts)) applies the saved theme, or the system one (`prefers-color-scheme`, light as the fallback); the style (cozy by default); and the detected system for the Download button. On the root page, which is in English, it also sends visitors to the page in their browser's language when one exists. Choices stay in `localStorage` only.
- **Styles.** [`src/landing.css`](src/landing.css) uses only the tokens of `packages/ui/src/globals.css`. The page loads the Feito Light and Dark themes, the mascot and the wallpaper from that same file through `app-css.ts`, not the whole app stylesheet.
- **Mascot.** The hero uses the app's shared [mascot controller](../../packages/ui/src/client/mascot-motion.ts) for walking, dragging and throwing. It walks faster across the wider landing lane, which also bounds throws horizontally. Reduced motion disables autonomous walking.
- **Latest version.** The browser reads the GitHub releases list when the page opens ([`src/release.ts`](src/release.ts)) and offers the newest stable release with installers or, when there's none, the newest prerelease. A new release needs no rebuild. Until the answer arrives, the download links are greyed out and point to the GitHub releases page; if the request fails, they stay there and the page shows an error.
- **Demo.** It loads only on request, in a same-origin iframe (`demo.html`). The iframe runs the desktop app's screens over the desktop's in-memory bridge, with in-memory storage, and generates the sample tasks from [`scripts/preview-data/backup.mjs`](../../scripts/preview-data/backup.mjs) for the visitor's day and time zone. "Start over" reloads the iframe.
- **Use in the browser.** "Use in your browser" opens the web app at `app.getfeito.app/local` ([`WEB_APP_URL`](src/page.tsx)), which goes straight into a space without an account, stored in that browser. A visitor who already has a space there, or is signed in, goes back to it.
- **Analytics.** The pages load Umami from the same domain (`/u/script.js`), only when the build gets `LANDING_UMAMI_WEBSITE_ID`, and only count visits to the public address. Events ([`src/analytics.ts`](src/analytics.ts)) carry fixed page identifiers, never anything a visitor types: `download` (installer, place), `open_web` (place), `self_host_docs`, `github` (target), `demo_open`, `demo_engaged` (first interaction inside the demo), `section_view` (section, once per visit), `face_pick`, `language_change` and `release_check_failed`. The demo and the app load no analytics.
- **App photos.** `pnpm shots` takes them from the real app: desktop-vite with the in-memory bridge, the sample backup restored through the regular flow, and the clock frozen on Monday, 14 Dec 2026, at 10:40 in São Paulo. Each screen comes in 2 languages × light and dark × cozy and classic, saved as WebP in `public/shots/` along with the Open Graph images. Neither is committed: CI captures them before every build.
- **Photo resolution.** Desktop shots and detail crops are exported at their original capture size and at a smaller width. The browser chooses between them using `srcset` and `sizes`, and the desktop hero preload uses the same candidates as the image. The mobile hero and demo poster use a separate portrait capture.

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
