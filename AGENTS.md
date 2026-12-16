# Agent guidelines for Feito

**English** | [Português (Brasil)](AGENTS.pt-br.md)

## Project

Feito is a self-hosted personal task web app. Its interface follows the browser or system language, falls back to English, and includes Inbox, Today, Upcoming, projects in List and Board views, subtasks, labels, search, recurring tasks, and import and export. Registration is closed, and each account has its own database tenant.

The monorepo contains the web app in [apps/web](apps/web), the Tauri desktop app in [apps/desktop](apps/desktop), and the Expo/React Native mobile app in [apps/mobile](apps/mobile). The desktop and mobile apps work with a local workspace or sync with a Feito installation over HTTPS. The [@feito/core](packages/core) and [@feito/ui](packages/ui) packages are the shared source across all three apps. Read the [desktop AGENTS.md](apps/desktop/AGENTS.md) when working on Tauri or workspaces, and the [mobile AGENTS.md](apps/mobile/AGENTS.md) when working on Expo/React Native. The public landing page in [apps/landing](apps/landing) is static and reuses the desktop app's screens for its demo.

Use **Node.js 24**, **pnpm 10**, and **PostgreSQL 18**. The app uses Next.js App Router, React, and TypeScript. The API uses Zod, Better Auth, and Drizzle, with server-side envelope encryption. Tests use Vitest and Playwright. See `package.json`, `.node-version`, and `pnpm-lock.yaml` for the versions in use.

## Where to work

| Area | Path |
| --- | --- |
| Screens and navigation | [Web routes](apps/web/src/app), [shared screens](packages/ui/src/screens), [desktop entry point](apps/desktop/src/main.tsx), [mobile screens](apps/mobile/src/screens) |
| Styles, components, and animation | [globals.css](packages/ui/src/globals.css), [ui.tsx](packages/ui/src/components/ui.tsx), [motion.tsx](packages/ui/src/components/motion.tsx) |
| HTTP client, cache, and optimistic mutations | [Shared client](packages/ui/src/client), [shared types](packages/core/src/types.ts) |
| Scheduling, recurrence, and hierarchy | [Domain](packages/core/src/domain), [validation](packages/core/src/validation), [product services](packages/core/src/product) |
| HTTP routes, sessions, encryption, and web persistence | [API](apps/web/src/app/api), [server](apps/web/src/server), [migrations](apps/web/drizzle) |
| Tests, CI, and administrative tools | [Web tests](apps/web/tests), [web CI](.github/workflows/web.yml), [desktop CI](.github/workflows/desktop.yml), [landing](.github/workflows/landing.yml), [scripts](scripts) |

- Before editing, trace the flow from the screen or route through the implementation and tests. Reuse existing components, rules, and contracts. When historical documentation differs from the implementation, confirm current behavior in the code and tests.
- Keep changes within the requested scope and preserve changes already in the checkout. Prefer simple code, precise types, and clear names. Justify new dependencies with a concrete need.
- Feito is in beta and its maintainer is the only user. Do not add precautions for old installations, versions, or clients without asking first: compatibility layers, fallbacks, reading of old formats, or features made optional or off by default so that earlier setups keep working. Build for the current version and say what must change in the existing installation. This also applies to the desktop app and takes precedence over other compatibility guidance. It does not allow losing stored data: migrate it, or ask before discarding it.
- When changing a contract, update the types, callers, tests, and corresponding documentation.
- Product rules run on the server (PostgreSQL) and on the clients (SQLite) through the same `ProductPort`. Before adding a task field or a command, read the [product engine guide](docs/07-product-engine.md): it lists every place that must change, including the SQLite queries, the desktop migration list, the sync queue, and the scoped-mutation test.
- When changing shared modules, check the adapters and tests for web, desktop, and mobile. Dependencies run from `apps/web`, `apps/desktop`, and `apps/mobile` to `@feito/ui` and `@feito/core`, and from `@feito/ui` to `@feito/core`. Navigation, persistence, device storage, and ID generation are supplied through adapters. Check the `/api/v1/desktop-sync` and `/api/v1/product-events` routes and migrations when validating an integrated installation.

## Frontend

- When the user requests an interface change without specifying web or desktop, implement it in both apps. Whenever possible, use the same shared component in `packages/ui`, keeping the interface and behavior consistent across web and desktop.
- Share non-DOM logic across web, desktop, and mobile: React Native cannot render DOM/CSS components from `packages/ui/src/components` or `packages/ui/src/screens`, so keep pure domain/view-model logic, option tables, helpers, art/geometry/motion, device-storage access (`packages/ui/src/client/device-storage.ts`), and task action orchestration (`packages/ui/src/client/task-actions.ts`) in `packages/ui/src/client/` (or `packages/core`) without assuming browser globals (`window`, `document`, `localStorage`, Web Audio) at import time. Do not duplicate pure rules, presets, i18n keys, or action flows inside `apps/mobile`; extract them into `packages/ui/src/client/` with injectable hosts/storage and consume them from web, desktop, and mobile. When changing theme tokens in `packages/ui/src/globals.css`, regenerate mobile themes with `pnpm --filter @feito/mobile themes`.
- Reuse the color, typography, focus, and motion tokens in `globals.css`. Use the common components in `ui.tsx` and the presence and reordering mechanisms in `motion.tsx` for interactions that appear, disappear, or change position.
- For visual or interaction changes, check the screen in a browser at desktop and mobile widths. Consider light and dark themes, keyboard and touch navigation, and reduced motion. Preserve content and focus order during transitions and reordering.
- Use semantic controls with accessible names and visible focus. Preserve initial focus and focus restoration in dialogs and menus. Keep keyboard or menu alternatives for drag actions.
- Represent relevant loading, empty, error, and retry states. During updates, preserve data and fields being edited that are still valid. Handle out-of-order responses, route changes, and concurrent actions.
- Use `packages/ui/src/client/api.ts` and `packages/ui/src/client/store.ts` to communicate with the API and update reads. Task mutations go through `task-mutations.ts` and `task-projections.ts`. Apply the optimistic local update, send the write, reconcile using the official response, and roll back only the action that failed. Preserve revision sequencing when actions depend on each other.
- When changing tasks, check the projections actually affected, including subtasks, ordering, counts, labels, search, and scheduling. Prefer applying the canonical response over triggering global invalidation. Browser optimistic updates complement server controls. Route each action through the shared API client. Keep temporary IDs, drafts, and cached data in memory. The exception is the title and description of a task being created or edited: `client/task-drafts.ts` keeps them on the device, per account, in the same local SQLite (OPFS in the browser, SQLCipher on desktop) until save, cancel, or sign-out, and never sends them to the server. In the browser, the adapter in `apps/web/src/browser/` commits each command to SQLite in OPFS and writes the account queue in the same transaction. Preserve account isolation, cleanup on sign-out, and offline reopening. [Local storage and sync](docs/06-local-first-and-sync.md)
- Use the vocabulary of existing screens and the date helpers. Treat due dates as civil dates in `YYYY-MM-DD` format, times as local times, and completion as an instant. Use `referenceDate` and the account's time zone when a rule depends on Today, overdue tasks, or recurrence. [Motion and interaction](docs/04-motion-and-interaction.md) · [Brand](docs/05-brand.md)

## API, data, and security

- Keep Route Handlers thin. Validate bodies, parameters, and queries with Zod schemas, use the helpers in `apps/web/src/server/http/` for authentication, origin checks, and errors, and keep business rules in services. Mark sensitive modules with `server-only`.
- In private routes, derive the tenant from the validated session. Use the transaction created by `withTenant` for domain queries and preserve RLS isolation. Resources belonging to another tenant must behave as if absent. For public sharing, use the token-based flow and expose only the fields allowed by the public DTO.
- Preserve `Origin` validation on private routes using write methods, temporary-password restrictions, secure cookies, and `Cache-Control: private, no-store` on API responses. Use explicit DTOs and keep search text and other personal data out of URLs and logs.
- Make related changes in the same transaction. Check entity `revision` when required by the contract and advance `productRevision` in the transaction of any write that changes product projections. Account for concurrency, rollback, and repeated requests. Preserve idempotency in flows that already provide it, such as recurring-task completion and imports.
- Preserve envelope encryption, per-account key isolation, payload integrity checks, and key usage budgets. Use the existing read, write, and rotation functions. For schema or privilege changes, use `pnpm db:generate` to add a migration in `apps/web/drizzle/`. Validate both fresh installations and upgrades where applicable, using the actual runtime roles and minimum privileges.
- Attachments live in Garage as sealed blocks, and their metadata and per-file key are in the encrypted payload. Register the object in `attachment_objects` before storing it, remove objects only through that queue, and never hold a transaction open during a transfer. The storage is required: the app does not start without its configuration. If Garage goes down while the app is running, uploads and content answer `503 ATTACHMENTS_UNAVAILABLE`, and the rest keeps working. [Attachments](docs/01-architecture-and-stack.md#anexos)
- Keep secrets and personal data out of Git, bundles, logs, and metrics. Store environment files and keys in private directories outside the checkout. Separate domain, authentication, migration, and administration credentials. [Architecture and isolation](docs/01-architecture-and-stack.md) · [HTTP contract](docs/02-backend-endpoints.md)

## Reads and performance

- Start with bounded queries, the DTOs needed by the screen, and existing pagination. Measure cold and warm reads before expanding the cache or adding infrastructure. Consider record volume, queries, decryption, and retained memory.
- The product cache lives in RAM per process. It stores navigation summaries, active projects, archived projects, and labels on demand. Explicit single-process mode also covers Today, Upcoming, and project pages. Preserve retention of up to 12 hours, per-entry and per-process limits, authorization before reads, and separation by tenant, projection, and parameters. Keep task descriptions, including excerpts, sessions, and keys out of the cache.
- In default mode, cacheable reads check `productRevision` on the primary PostgreSQL instance using the same snapshot used to rebuild the projection. In single-process mode, commits that advance the revision invalidate the account's cache. Preserve day rollover in the account's time zone for projections using the reference date. When changing the cache, test expiration, isolation, concurrent commits, and reads from different instances. [Cache and measurements](docs/03-operations.md#cache-interno-de-leituras-do-produto)

## Development and operations

- Write commit messages using [Conventional Commits](https://www.conventionalcommits.org/), in the format `<type>(<scope>): <description>`; use a scope when it adds useful context. The type decides the next release: `feat` bumps the minor version and `fix` the patch, and both appear in the changelog. Use `feat` only for something new to the person using the app and `fix` only for corrected behavior; refactors, tests, docs, CI, and tooling use `refactor`, `test`, `docs`, `ci`, `build`, or `chore`, which stay out of the changelog. A `!` or a `BREAKING CHANGE:` footer marks a breaking change.
- Start each change on a new branch from an up-to-date `main` (`git switch -c <type>/<topic> origin/main`), never on `main` itself. When it is done, push the branch and open a pull request to `main` titled as a Conventional Commit; merge it with `gh pr merge --squash --delete-branch` once the checks pass.
- When the user asks to commit, run `git add` and `git commit` with escalated permissions on the first attempt because the sandbox blocks writes to `.git`. Stage only the files for the requested change; keep unrelated working-tree changes out of the commit.
- Install dependencies from the root with `pnpm install --frozen-lockfile`. Use `pnpm dev:desktop` for the desktop app. For local development, use `compose.dev.yaml` or `pnpm dev` with HTTPS and `FEITO_ORIGIN` matching the origin accessed by the browser. `scripts/new-env.sh` generates a private environment file.
- Production uses the Next.js standalone output. `compose.prod.yaml` uses Caddy and an internal PostgreSQL instance. `compose.prod.tunnel.yaml` extends the same services, including the internal PostgreSQL instance, and replaces Caddy with `cloudflared`, which forwards to `http://app:3000` on the Compose network. Migrations run before the app. Use `GET /api/health` to check installation health.
- Use a disposable database and dedicated credentials for development and tests. `compose.yaml` starts only PostgreSQL and Garage. Consult the backup, restore, and rotation documentation before changes affecting existing installations. [Installation](apps/web/README.md) · [Operations and maintenance](docs/03-operations.md)

## CI and distribution

- Versions, the changelog, release tags, and GitHub releases come from [release-please](release-please-config.json): web and desktop always share the same `X.Y.Z`, and nobody bumps them by hand. `main` changes only through pull requests, all merged with squash. Each change gets its own short-lived branch from an up-to-date `main` (for example `fix/offline-sync`) and its own pull request; the pull request title follows Conventional Commits because it becomes the single commit on `main`, which decides the version and the changelog line. Merged pull requests accumulate in the release pull request that release-please keeps open, and merging that one creates the `vX.Y.Z` tag.
- The [web workflow](.github/workflows/web.yml) checks types, builds, Compose, unit and integration tests with PostgreSQL 18, and Playwright over HTTPS. It rehearses backup and restore with the backup image, using a second Garage bucket in place of R2, and publishes the web, tooling, and backup images to GHCR after checks pass. Pushes to `main` use the `main` image tag. Pushes of `vX.Y.Z` tags publish images with version `X.Y.Z`, move `latest` to the newest stable release (or the newest beta while there is no stable one), which `compose.prod.yaml` pulls by default, and, with the `FEITO_DEPLOY_ENABLED` variable on, deploy them to the server over SSH.
- The [desktop workflow](.github/workflows/desktop.yml) checks TypeScript and Rust across six targets. Pushes of `vX.Y.Z` tags and manual runs generate all 11 installers and store them in run artifacts. These tag pushes also publish the installers to GitHub Releases after the matrix passes, along with the signed update packages and the `latest.json` that the app's updater reads from the fixed `updater` release. [Installer matrix](apps/desktop/README.md#ci-and-releases)
- The [landing workflow](.github/workflows/landing.yml) builds [apps/landing](apps/landing/README.md) into its own image, `feito-landing` (Caddy with the static page), checks it on pull requests, and on pushes to `main` publishes it to GHCR and deploys it to the server over SSH, at `getfeito.app`. It runs only when the landing or the screens it shows change, and it captures the app photos. The page itself reads the latest stable version, or the latest beta when there is none, from GitHub when it opens, so a release needs no rebuild.
- Both workflows check pull requests and pushes to `main`, including changes to shared packages. For an official release, both use the same tag, which must match the version in `apps/desktop/src-tauri/tauri.conf.json`. [Release instructions](docs/03-operations.md#releases)

## Skills

Agent skills live in [.agents/skills](.agents/skills) using the open [Agent Skills](https://agentskills.io) format, with `.claude/skills` as a symlink for Claude Code. When the user asks for a new release, follow the [release skill](.agents/skills/release/SKILL.md).

## Tests

- When fixing a bug, add a regression test at the layer that reproduces the incorrect behavior and confirm the fix.
- For meaningful changes, run tests directly related to the changed behavior before finishing. Include other layers when affected. If adequate coverage is missing, add a test where possible.
- When touching `@feito/core`, `@feito/ui/src/client`, `@feito/ui/src/i18n`, or `packages/ui/src/globals.css`, also run `pnpm --filter @feito/mobile typecheck` (or `pnpm typecheck` across the workspace) and verify `pnpm --filter @feito/mobile themes -- --check` if theme tokens changed.
- Use synthetic data and the disposable integration PostgreSQL instance. In concurrency tests, control the order of operations. In Playwright, prefer semantic selectors and assertions about observable state over fixed waits.
- In the handoff, report which checks passed and which remain pending, with reasons. For documentation-only changes, review the diff, links, and consistency with the project's code and tools.

| Command | When to use it |
| --- | --- |
| `pnpm test` | TypeScript tests for both apps. Use `pnpm --filter @feito/web test` or `pnpm --filter @feito/desktop test` to run just one. |
| `pnpm test:integration` | HTTP contracts, isolation, persistence, concurrency, and migrations. Use disposable PostgreSQL 18 and Garage and run `pnpm db:migrate` first. |
| `pnpm --filter @feito/web exec playwright test --config playwright.desktop.config.ts [spec]` | Desktop interface in Chromium against a mocked native core, started by Playwright on the desktop Vite server. Needs no PostgreSQL, Garage, or Docker, so run the specs for any shared screen you change. |
| `pnpm test:e2e` | Web flows in Chromium, using desktop and mobile browser profiles, with a build and an HTTPS test server. [Playwright configuration](apps/web/tests/e2e/README.md) |
| `pnpm test:coverage` | Unit and integration tests with coverage, as in CI. |
| `pnpm typecheck` and `pnpm build` | Types and builds for both frontends, including generated routes and client/server boundaries. |
| `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml` | Desktop native core tests, run from the root. |
