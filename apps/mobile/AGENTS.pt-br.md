# Orientações para agentes no Feito mobile

[English](AGENTS.md) | **Português (Brasil)**

## Projeto

O Feito mobile é o aplicativo nativo em Expo / React Native do Feito, em `apps/mobile`. Assim como o desktop, ele funciona com um espaço local ou sincroniza com uma instalação Feito por HTTPS.

Ele compartilha [@feito/core](../../packages/core) e os módulos sem DOM de [@feito/ui](../../packages/ui) (`packages/ui/src/client/*` e `packages/ui/src/i18n/*`) pelo workspace pnpm. Consulte o [AGENTS.md da raiz](../../AGENTS.pt-br.md) para o web, a arquitetura compartilhada e as regras gerais do monorepo.

## Onde trabalhar

| Área | Caminho |
| --- | --- |
| Entrada, bootstrap de plataforma e shell | [index.ts](index.ts), [App.tsx](App.tsx), [src/shell.tsx](src/shell.tsx), [src/navigation.tsx](src/navigation.tsx) |
| Telas | [src/screens/](src/screens/) |
| Primitivas nativas de UI, sheets e tema | [src/ui/](src/ui/) |
| Espaço, sincronização, ajustes e adaptadores de armazenamento | [src/data/](src/data/) |
| Scripts de geração de tokens e assets | [scripts/themes.mjs](scripts/themes.mjs), [scripts/sounds.mjs](scripts/sounds.mjs), [scripts/time-zones.mjs](scripts/time-zones.mjs), [app-icons.mjs](../../scripts/app-icons.mjs) |

## Reuso com web e desktop

O React Native não renderiza componentes DOM/CSS de `packages/ui/src/components` nem `packages/ui/src/screens`, então o mobile mantém suas próprias telas nativas em `src/screens/` e `src/ui/`, compartilhando todo o restante:

- **Confira `@feito/core` e `@feito/ui/client/*` primeiro** antes de escrever helpers, constantes, formatação, agrupamento ou lógica de tarefas em `apps/mobile`. Principais módulos compartilhados:
  - Ações e opções de tarefa: `task-actions.ts`, `task-options.ts`, `task-mutations.ts`, `task-projections.ts`, `task-drafts.ts`
  - Visões, árvore e datas: `upcoming.ts`, `dates.ts`, `tree.ts`, `greeting.ts`, `store.ts`, `api.ts`
  - Aparência, ambiente e arte: `appearance.ts`, `themes.ts`, `ambience.ts`, `ambience-events.ts`, `device-storage.ts`, `mascot-art.ts`, `mascot-poses.ts`, `mascot-motion.ts`, `wallpaper-art.ts`
- **Extraia em vez de copiar:** se uma regra, lista de presets, conjunto de mensagens i18n ou fluxo de ação estiver dentro de um componente DOM em `packages/ui/src/components/` ou `packages/ui/src/screens/`, extraia o núcleo sem DOM para `packages/ui/src/client/` com uma interface de host/armazenamento injetável, em vez de duplicar em `apps/mobile`.
- **Mantenha os módulos compartilhados independentes de runtime:** nunca assuma que `window`, `document`, `localStorage` ou Web Audio existem no momento do import em `packages/ui/src/client/`. Mantenha `src/data/device-storage.ts` (`configureDeviceStorage`) e `src/data/ambience-events.ts` importados em `index.ts` antes de qualquer código compartilhado ler preferências do aparelho ou tocar sons do Ambiente.
- **Mantenha tokens e assets gerados sincronizados:**
  - As paletas vêm de `packages/ui/src/globals.css` via `pnpm --filter @feito/mobile themes` (`scripts/themes.mjs` gera `src/ui/themes.generated.ts`; `--check` valida se está em dia).
  - Os áudios WAV do Ambiente (`assets/sounds/`) seguem `playSoftTone` em `packages/ui/src/client/ambience-events.ts` via `node scripts/sounds.mjs`.

## Verificação

Execute a partir da raiz do monorepo (ou dentro de `apps/mobile` sem o `--filter`):

| Comando | Quando usar |
| --- | --- |
| `pnpm --filter @feito/mobile typecheck` | Verifica tipos do mobile e dos imports de `@feito/core` e `@feito/ui`. |
| `pnpm --filter @feito/mobile themes -- --check` | Confirma que `src/ui/themes.generated.ts` corresponde a `packages/ui/src/globals.css`. |
| `pnpm typecheck` e `pnpm test` | Ao alterar módulos compartilhados em `packages/core` ou `packages/ui` (rode também as specs pertinentes de `playwright.desktop.config.ts` em `apps/web`). |
