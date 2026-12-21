# Agent guidelines for Feito mobile

**English** | [Português (Brasil)](AGENTS.pt-br.md)

## Project

Feito mobile is Feito's native Expo / React Native task app in `apps/mobile`. Like the desktop app, it works with a local workspace or syncs with a Feito installation over HTTPS.

It shares [@feito/core](../../packages/core) and the DOM-free modules of [@feito/ui](../../packages/ui) (`packages/ui/src/client/*` and `packages/ui/src/i18n/*`) through the pnpm workspace. See the [root AGENTS.md](../../AGENTS.md) for the web app, shared architecture, and general monorepo conventions.

## Where to work

| Area | Path |
| --- | --- |
| Entry point, platform bootstrap, and shell | [index.ts](index.ts), [App.tsx](App.tsx), [src/shell.tsx](src/shell.tsx), [src/navigation.tsx](src/navigation.tsx) |
| Screens | [src/screens/](src/screens/) |
| Native UI primitives, sheets, and theme | [src/ui/](src/ui/) |
| Workspace, server sync, device settings, and storage adapters | [src/data/](src/data/) |
| Asset and token generation scripts | [scripts/themes.mjs](scripts/themes.mjs), [scripts/sounds.mjs](scripts/sounds.mjs), [scripts/time-zones.mjs](scripts/time-zones.mjs), [app-icons.mjs](../../scripts/app-icons.mjs) |

## Reuse with web and desktop

React Native cannot render DOM/CSS components from `packages/ui/src/components` or `packages/ui/src/screens`, so mobile keeps its own native UI views in `src/screens/` and `src/ui/` while sharing everything else:

- **Check `@feito/core` and `@feito/ui/client/*` first** before writing helpers, constants, formatting, grouping, or task logic in `apps/mobile`. Key shared modules include:
  - Task actions & options: `task-actions.ts`, `task-options.ts`, `task-mutations.ts`, `task-projections.ts`, `task-drafts.ts`
  - Views, tree, & dates: `upcoming.ts`, `dates.ts`, `tree.ts`, `greeting.ts`, `store.ts`, `api.ts`
  - Appearance, ambience, & art: `appearance.ts`, `themes.ts`, `ambience.ts`, `ambience-events.ts`, `device-storage.ts`, `mascot-art.ts`, `mascot-poses.ts`, `mascot-motion.ts`, `wallpaper-art.ts`
- **Extract instead of copying:** if a rule, preset list, i18n message set, or action flow currently lives inside a DOM component in `packages/ui/src/components/` or `packages/ui/src/screens/`, extract the DOM-free core into `packages/ui/src/client/` with an injectable host/storage interface instead of duplicating it in `apps/mobile`.
- **Keep shared modules runtime-agnostic:** never assume `window`, `document`, `localStorage`, or Web Audio exist at import time in `packages/ui/src/client/`. Keep `src/data/device-storage.ts` (`configureDeviceStorage`) and `src/data/ambience-events.ts` imported in `index.ts` before shared code reads device choices or plays ambience cues.
- **Keep generated tokens and assets in sync:**
  - Theme palettes come from `packages/ui/src/globals.css` via `pnpm --filter @feito/mobile themes` (`scripts/themes.mjs` writes `src/ui/themes.generated.ts`; `--check` verifies it).
  - Ambience WAV assets (`assets/sounds/`) match `playSoftTone` in `packages/ui/src/client/ambience-events.ts` via `node scripts/sounds.mjs`.

## Verification

Run from the monorepo root (or inside `apps/mobile` without the `--filter`):

| Command | When to use it |
| --- | --- |
| `pnpm --filter @feito/mobile typecheck` | Typecheck the mobile app and its imports from `@feito/core` and `@feito/ui`. |
| `pnpm --filter @feito/mobile themes -- --check` | Verify `src/ui/themes.generated.ts` matches `packages/ui/src/globals.css`. |
| `pnpm typecheck` and `pnpm test` | When touching shared modules in `packages/core` or `packages/ui` (also run the relevant `playwright.desktop.config.ts` specs in `apps/web`). |
