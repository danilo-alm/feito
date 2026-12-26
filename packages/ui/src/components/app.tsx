"use client";
import { defaultLocale } from "@feito/core/domain/preferences";
import { LanguageLoadError, LanguageProvider, useLocale, useT } from "./language";

import { createContext, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "../navigation";
import { setLocale } from "../client/locale";
import { useShowScrollbars } from "../client/device-preferences";
import { api, ApiFailure, configureApi, errorMessage } from "../client/api";
import { registerTagOrder } from "../client/colors";
import { dismissFailedDrafts, useFailedDrafts, type FailedDraft } from "../client/composer";
import { leaveScreen, openEditor, takeParkedEditor, type InsertDefaults } from "../client/editor-store";
import { cacheScope, clearCache, invalidate, refreshLabels, refreshProjects, type Revalidate, useQuery } from "../client/store";
import { useScrollMemory } from "../client/scroll-memory";
import { UploadNotices } from "./attachments";
import { SyncStatus } from "./sync-status";
import { watchAmbience } from "../client/ambience";
import { deviceOnboarded, markDeviceOnboarded } from "../client/onboarding";
import { TaskCarryLayer } from "./task-carry";
import { AmbienceLayer } from "./ambience-layer";
import { watchAppearance } from "../client/appearance";
import { isTemporaryTask, type MutationContext } from "../client/task-mutations";
import type { Me, Navigation, Session, TimeFormat } from "@feito/core/types";
import { motionEasing, motionMs, useFlip, useReadReveal } from "./motion";
import { lazyScreen } from "./lazy-screen";
import { TooltipLayer } from "./tooltip";
import { useWebSidebarRoot } from "./sidebar-toggle";
import { onlyProjectShortcutKey, projectShortcutKeyHeld, useProjectShortcutKey, type ProjectShortcutKey } from "../client/project-shortcuts";
import { FocusAlerts, FocusStartDialog, type FocusDefaults } from "./focus";
import { DailySummaryNotifier } from "./daily-summary";
import { RouteSkeleton, SearchPanelSkeleton, WorkspaceSkeleton } from "../screens/skeletons";
import { ContextMenusProvider, Dialog, ToastProvider, useToast, type ToastAction } from "./ui";

// ---------- Contexto ----------

export type QuickAddDefaults = InsertDefaults;
export const PROJECT_SHORTCUT_KEYS = "123456789";
const PROJECT_SHORTCUT_DELAY_MS = 200;
const SearchPanel = lazyScreen(() => import("./search-dialog"), SearchPanelSkeleton);
const Onboarding = lazyScreen(() => import("./onboarding"), () => <div className="onb-screen" />);

/**
 * Menu do nome, no canto de baixo da barra lateral e no topo da aba Navegar. O último item muda com o app:
 * a conta no web, os espaços de trabalho no desktop. Sair só existe quando há uma sessão para encerrar.
 */
export type AccountMenu = {
  href: string;
  label: string;
  kind: "account" | "spaces";
  /** Segunda linha do botão: o espaço em uso, no desktop. */
  hint?: string;
  /** Estado da sincronização, quando o espaço sincroniza com um servidor. */
  sync?: SyncIndicator;
  /** O servidor da conta aberta, quando dá para falar com ele. `here` diz onde o app está. */
  server?: { origin: string; here: "browser" | "computer"; changePassword: () => void };
  signOut?: (tools: { confirm: AppContextValue["confirm"] }) => Promise<void>;
};

/**
 * Bolinha de sincronização: no menu do nome em telas largas, no canto da barra do topo no celular
 * e, com a barra lateral recolhida, no canto de baixo da tela. Abrir mostra as alterações pendentes.
 */
export type SyncIndicator = { state: string; label: string; onOpen: () => void };

type ConfirmOptions = {
  title: string; body?: ReactNode; confirmLabel: string; danger?: boolean;
  /** A milder way out, shown between Cancel and the confirm button; picking it answers false. */
  alternative?: { label: string; onSelect: () => void };
};
type PromptOptions = { title: string; label: string; initial?: string; confirmLabel: string };
type SuccessNotice = string | { message: string; action?: ToastAction };
type RunOptions<T> = { success?: string | ((value: T) => SuccessNotice); silent?: boolean };

export { refreshLabels, refreshProjects };

type AppContextValue = {
  me: Me;
  account: AccountMenu;
  nav: Navigation | undefined;
  navRead: { error: unknown; loading: boolean; onRetry: () => void };
  showProjectShortcuts: boolean;
  projectShortcutKey: ProjectShortcutKey;
  browserTools: boolean;
  reference: string;
  timezone: string;
  timeFormat: TimeFormat;
  taskContext: MutationContext;
  refresh: () => Promise<unknown>;
  openSearch: () => void;
  advancedSearchText: string | undefined;
  openAdvancedSearch: (text: string) => void;
  openQuickAdd: (defaults?: QuickAddDefaults) => void;
  openTask: (id: string, order?: readonly string[]) => void;
  /** “Começar foco”, filled with a task or a project. */
  openFocus: (defaults?: FocusDefaults) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  prompt: (options: PromptOptions) => Promise<string | null>;
  run: <T>(action: () => Promise<T>, options?: RunOptions<T> & { revalidate?: Revalidate }) => Promise<T | undefined>;
};

const AppContext = createContext<AppContextValue | null>(null);

/** A sessão no servidor: quem administra, os limites da conta e o aviso de senha trocada. Vazia fora do app ou sem servidor. */
export function useAccountSession() {
  return useQuery<Session>(useContext(AppContext)?.account.server ? "session" : null, api.auth.session);
}

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp fora do AppShell");
  return value;
}

/** Sincronização do espaço aberto; nada fora do app ou sem sincronização. */
export function useSyncIndicator() {
  return useContext(AppContext)?.account.sync;
}

/** O que Calendário e Tabela leem do app. A página pública fornece o seu, sem sessão nem edição. */
export type TaskView = Pick<AppContextValue, "reference" | "openTask" | "openQuickAdd"> & {
  /** Ausente na página pública: o fuso do dono não é exposto, e o Calendário não marca a hora atual. */
  timezone?: string;
  timeFormat?: TimeFormat;
};

const TaskViewContext = createContext<TaskView | null>(null);
export const TaskViewProvider = TaskViewContext.Provider;

export function useTaskView(): TaskView {
  const app = useContext(AppContext);
  const value = useContext(TaskViewContext) ?? app;
  if (!value) throw new Error("useTaskView fora do AppShell ou do TaskViewProvider");
  return value;
}

/** Arraste em curso ou seção pousando: o layout está no meio de uma animação e o FLIP não deve fotografá-lo. */
export const isDragging = () => !!document.querySelector(".drag-overlay, [data-section-landing]");

export type TaskSelection = { id: string; order: readonly string[] };

type Overlay = {
  quickAdd: QuickAddDefaults | null;
  task: TaskSelection | null;
};

function visibleTaskOrder(id: string) {
  const ids = new Set<string>();
  for (const row of document.querySelectorAll<HTMLElement>("#conteudo [data-task-id]")) {
    const taskId = row.dataset.taskId!;
    if (!isTemporaryTask(taskId) && row.getClientRects().length && !row.closest("[inert]")) ids.add(taskId);
  }
  return ids.has(id) ? [...ids] : [];
}

export function AppProviders({ children, contextMenus = false }: { children: ReactNode; contextMenus?: boolean }) {
  const showScrollbars = useShowScrollbars();
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute("data-show-scrollbars", showScrollbars);
  }, [showScrollbars]);
  useLayoutEffect(watchAppearance, []);
  useLayoutEffect(watchAmbience, []);

  return (
    <LanguageProvider wait><ContextMenusProvider value={contextMenus}>
      <ToastProvider>{children}</ToastProvider>
      <TooltipLayer />
    </ContextMenusProvider></LanguageProvider>
  );
}

export function AppShell({
  children, renderOverlays, renderChrome, account, browserTools = true, manageAuthentication = true, pageEntrance,
}: {
  children: ReactNode;
  account: AccountMenu;
  browserTools?: boolean;
  manageAuthentication?: boolean;
  pageEntrance?: () => Keyframe[] | undefined;
  renderOverlays: (state: Overlay, close: (key: keyof Overlay) => void) => ReactNode;
  renderChrome: (nav: Navigation | undefined) => ReactNode;
}) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();

  useEffect(() => {
    if (!manageAuthentication) return;
    configureApi({
      onAuthFailure: (code) => {
        clearCache();
        const returnTo = pathname + window.location.search;
        router.replace(code === "PASSWORD_CHANGE_REQUIRED" ? "/change-password" : `/sign-in?next=${encodeURIComponent(returnTo)}`);
      },
    });
  }, [router, pathname, manageAuthentication]);

  const me = useQuery<Me>("me", api.me);
  const nav = useQuery<Navigation>(me.data ? "nav" : null, api.navigation);
  if (nav.data) registerTagOrder(nav.data.projects, nav.data.labels.map((label) => label.id));
  useWebSidebarRoot();
  const locale = useLocale();
  const workspaceLocale = me.data?.preferences.locale ?? defaultLocale;
  const languageInitialized = useRef(false);
  const [languageError, setLanguageError] = useState(false);
  const [languageAttempt, setLanguageAttempt] = useState(0);
  useEffect(() => {
    if (!me.data) return;
    let active = true;
    setLanguageError(false);
    void setLocale(workspaceLocale).catch(() => {
      if (!active) return;
      if (languageInitialized.current) {
        toast(t("Não foi possível carregar o Feito."), {
          bad: true, action: { label: t("Tentar de novo"), onClick: () => setLanguageAttempt((value) => value + 1) },
        });
      } else setLanguageError(true);
    });
    return () => { active = false; };
  }, [workspaceLocale, !!me.data, languageAttempt, toast, t]);

  useEffect(() => {
    if (me.data?.mustChangePassword) router.replace("/change-password");
  }, [me.data, router]);

  // Revalida ao voltar para a aba e periodicamente, para acompanhar a virada do dia.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void invalidate();
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => void invalidate(), 5 * 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, []);

  // O editor em linha pertence à tela em que foi aberto: uma criação em andamento fica guardada e volta com a tela.
  const previousPath = useRef(pathname);
  useEffect(() => {
    leaveScreen(previousPath.current);
    previousPath.current = pathname;
    const parked = takeParkedEditor(pathname);
    if (parked) openEditor(parked);
  }, [pathname]);

  const [overlay, setOverlay] = useState<Overlay>({ quickAdd: null, task: null });
  const close = useCallback((key: keyof Overlay) => setOverlay((current) => ({ ...current, [key]: null })), []);
  const [searchOpen, setSearchOpen] = useState(false);
  const [focusDefaults, setFocusDefaults] = useState<FocusDefaults | null>(null);
  const closeFocus = useCallback(() => setFocusDefaults(null), []);
  const searchPanel = useRef<HTMLDivElement>(null);
  const [advancedSearchText, setAdvancedSearchText] = useState<string>();
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  useEffect(() => {
    closeSearch();
    if (pathname !== "/search") setAdvancedSearchText(undefined);
  }, [pathname, closeSearch]);

  const [showProjectShortcuts, setShowProjectShortcuts] = useState(false);
  const shortcutKey = useProjectShortcutKey(browserTools);
  const switchProject = useEffectEvent((event: KeyboardEvent) => {
    // Pelo código da tecla: com Alt (⌥ no Mac) ou em teclados AZERTY, `event.key` não é o número.
    const digit = /^Digit([1-9])$/.exec(event.code)?.[1];
    if (!digit) return;
    const project = nav.data?.projects[PROJECT_SHORTCUT_KEYS.indexOf(digit)];
    if (!project) return;
    event.preventDefault();
    if (!event.repeat && pathname !== `/projects/${project.id}`) router.push(`/projects/${project.id}`);
  });

  // Atalhos globais: Q cria, / busca, F começa uma sessão de foco.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable=true], [role=dialog], .t-editor")) return;
      if (event.key === "q" || event.key === "Q") {
        event.preventDefault();
        setOverlay((current) => ({ ...current, quickAdd: current.quickAdd ?? {} }));
      } else if (event.key === "/") {
        event.preventDefault();
        if (!event.repeat) setSearchOpen(true);
      } else if (event.key === "f" || event.key === "F") {
        event.preventDefault();
        if (!event.repeat) setFocusDefaults((current) => current ?? {});
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // A tecla escolhida neste aparelho + número navega imediatamente. Segurá-la revela os atalhos.
  useEffect(() => {
    let timer: number | undefined;
    const hideShortcuts = () => {
      window.clearTimeout(timer);
      timer = undefined;
      setShowProjectShortcuts(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !onlyProjectShortcutKey(event, shortcutKey)) return;
      if (event.key === shortcutKey) {
        if (!event.repeat && timer === undefined) {
          timer = window.setTimeout(() => setShowProjectShortcuts(true), PROJECT_SHORTCUT_DELAY_MS);
        }
        return;
      }
      // Alt + número escreve símbolos nos campos de texto do Mac e de alguns teclados.
      if (shortcutKey === "Alt" && (event.target as HTMLElement).closest?.("input, textarea, select, [contenteditable=true]")) return;
      switchProject(event);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (!projectShortcutKeyHeld(event, shortcutKey) && timer !== undefined) hideShortcuts();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    document.addEventListener("visibilitychange", hideShortcuts);
    window.addEventListener("blur", hideShortcuts);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("visibilitychange", hideShortcuts);
      window.removeEventListener("blur", hideShortcuts);
    };
  }, [shortcutKey]);

  // Confirmação e campo de texto em diálogo.
  const [confirmState, setConfirmState] = useState<(ConfirmOptions & { resolve: (value: boolean) => void }) | null>(null);
  const [promptState, setPromptState] = useState<(PromptOptions & { resolve: (value: string | null) => void }) | null>(null);
  const confirm = useCallback((options: ConfirmOptions) => new Promise<boolean>((resolve) => setConfirmState({ ...options, resolve })), []);
  const prompt = useCallback((options: PromptOptions) => new Promise<string | null>((resolve) => setPromptState({ ...options, resolve })), []);

  const scope = cacheScope();
  const run = useCallback(async <T,>(action: () => Promise<T>, options: RunOptions<T> & { revalidate?: Revalidate } = {}) => {
    if (scope !== cacheScope()) return undefined;
    try {
      const value = await action();
      if (scope !== cacheScope()) return undefined;
      const notice = typeof options.success === "function" ? options.success(value) : options.success;
      if (typeof notice === "string") {
        if (notice) toast(notice);
      } else if (notice?.message) {
        toast(notice.message, { action: notice.action });
      }
      return value;
    } catch (error) {
      if (scope !== cacheScope() || (error instanceof ApiFailure && ["UNAUTHENTICATED", "PASSWORD_CHANGE_REQUIRED", "WORKSPACE_CHANGED"].includes(error.code))) return undefined;
      if (error instanceof ApiFailure && error.code === "REVISION_CONFLICT") {
        toast(t("Este item mudou em outra aba. A tela foi atualizada."), { bad: true });
      } else if (!options.silent) {
        toast(errorMessage(error), { bad: true });
      }
      return undefined;
    } finally {
      if (scope === cacheScope() && options.revalidate) void invalidate(options.revalidate);
    }
  }, [toast, scope, t]);

  const value = useMemo<AppContextValue | null>(() => me.data ? {
    me: me.data,
    account,
    nav: nav.data,
    navRead: { error: nav.error, loading: nav.loading, onRetry: nav.reload },
    showProjectShortcuts,
    projectShortcutKey: shortcutKey,
    browserTools,
    reference: nav.data?.referenceDate ?? me.data.referenceDate,
    timezone: me.data.preferences.timezone,
    timeFormat: me.data.preferences.timeFormat ?? "24h",
    taskContext: { reference: nav.data?.referenceDate ?? me.data.referenceDate, inboxId: me.data.inboxProjectId },
    refresh: () => invalidate(),
    openSearch: () => setSearchOpen(true),
    advancedSearchText,
    openAdvancedSearch: (text) => {
      setAdvancedSearchText(text);
      router.push("/search");
    },
    openQuickAdd: (defaults = {}) => setOverlay((current) => ({ ...current, quickAdd: defaults })),
    openTask: (id, order = visibleTaskOrder(id)) => setOverlay((current) => ({ ...current, task: { id, order } })),
    openFocus: (defaults = {}) => setFocusDefaults(defaults),
    confirm,
    prompt,
    run,
  } : null, [me.data, account, nav.data, nav.error, nav.loading, showProjectShortcuts, shortcutKey, browserTools, confirm, prompt, run, advancedSearchText, router]);
  // Primeira vez neste aparelho com uma conta ainda sem nome: a apresentação vem antes do app.
  // Num aparelho novo de uma conta que já tem nome, ela é pulada: a conta já traz idioma, fuso e perfil,
  // e a aparência deste aparelho fica no padrão até ser mudada nos ajustes.
  const [onboarding, setOnboarding] = useState(() => !deviceOnboarded());
  const finishOnboarding = useCallback(() => {
    markDeviceOnboarded();
    setOnboarding(false);
  }, []);
  // Depois de aberta, a apresentação vai até o fim, mesmo quando o nome chega à conta no último passo.
  const onboardingOpened = useRef(false);
  const skipOnboarding = onboarding && !onboardingOpened.current && !!value?.me.preferences.displayName?.trim();
  useEffect(() => {
    if (skipOnboarding) finishOnboarding();
  }, [skipOnboarding, finishOnboarding]);

  const shellReady = !!value && (languageInitialized.current || locale === workspaceLocale);
  const revealShell = useReadReveal<HTMLDivElement>(shellReady ? true : me.error || languageError ? undefined : false, {
    selector: ":scope > .main",
  });

  if (!value) {
    if (me.error && !(me.error instanceof ApiFailure && me.error.status === 401)) {
      return (
        <div className="empty" style={{ paddingTop: 120 }}>
          <strong>{t("Não foi possível carregar o Feito.")}</strong>
          {errorMessage(me.error)}
          <div style={{ marginTop: 16 }}><button className="btn" onClick={() => void me.reload()}>{t("Tentar de novo")}</button></div>
        </div>
      );
    }
    return <WorkspaceSkeleton screen={<RouteSkeleton path={pathname} />} />;
  }

  if (!languageInitialized.current) {
    if (languageError) return <LanguageLoadError onRetry={() => setLanguageAttempt((value) => value + 1)} />;
    if (locale !== workspaceLocale) return <WorkspaceSkeleton screen={<RouteSkeleton path={pathname} />} />;
    languageInitialized.current = true;
  }

  if (onboarding && !skipOnboarding) onboardingOpened.current = true;
  if (onboardingOpened.current && onboarding) return (
    <AppContext.Provider value={value}>
      <Onboarding onDone={finishOnboarding} />
      <ConfirmDialog state={confirmState} onDone={(result) => { confirmState?.resolve(result); setConfirmState(null); }} />
    </AppContext.Provider>
  );

  return (
    <AppContext.Provider value={value}>
      <div ref={revealShell} className="app">
        <AmbienceLayer />
        {renderChrome(nav.data)}
        <Main pageEntrance={pageEntrance}>{children}</Main>
      </div>
      {renderOverlays(overlay, close)}
      <TaskCarryLayer />
      <SyncStatus />
      <Dialog open={searchOpen} onClose={closeSearch} title={t("Buscar")} className="search-dialog" hideHeader width={740} panelRef={searchPanel} initialFocus={searchPanel}>
        {searchOpen && <SearchPanel panel={searchPanel} onClose={closeSearch} />}
      </Dialog>
      <FocusStartDialog defaults={focusDefaults} onClose={closeFocus} />
      <FocusAlerts />
      <DailySummaryNotifier />
      <ConfirmDialog state={confirmState} onDone={(result) => { confirmState?.resolve(result); setConfirmState(null); }} />
      <PromptDialog state={promptState} onDone={(result) => { promptState?.resolve(result); setPromptState(null); }} />
      <FailedDraftsDialog />
      <UploadNotices />
    </AppContext.Provider>
  );
}

/** Área principal: a rota nova entra com a animação de navegação e os itens de lista animam. */
function Main({ children, pageEntrance }: { children: ReactNode; pageEntrance?: () => Keyframe[] | undefined }) {
  const pathname = usePathname();
  const main = useRef<HTMLElement>(null);
  const firstRoute = useRef(true);
  useLayoutEffect(() => {
    if (firstRoute.current) {
      firstRoute.current = false;
      return;
    }
    const keyframes = pageEntrance?.();
    // Sem uma entrada própria, a página aparece e sobe um pouco, como as abas do app iOS (tab-bar.tsx).
    const duration = motionMs(keyframes ? "base" : "slow");
    if (!duration) return;
    const animation = main.current?.animate(keyframes ?? [{ opacity: 0, translate: "0 8px" }, { opacity: 1, translate: "0 0" }], {
      duration, easing: motionEasing("out"),
    });
    return () => animation?.cancel();
  }, [pathname, pageEntrance]);
  // Pausa durante o arraste: o @dnd-kit mede posições e o FLIP as distorceria.
  useFlip(main, { paused: isDragging });
  useScrollMemory(main, pathname);
  return <main ref={main} className="main" id="conteudo">{children}</main>;
}

function ConfirmDialog({ state, onDone }: { state: ConfirmOptions | null; onDone: (value: boolean) => void }) {
  const t = useT();
  const cancel = useRef<HTMLButtonElement>(null);
  const alternative = state?.alternative;
  return (
    <Dialog
      open={!!state}
      onClose={() => onDone(false)}
      title={state?.title ?? ""}
      initialFocus={cancel}
      footer={(
        <>
          <button ref={cancel} type="button" className="btn ghost" onClick={() => onDone(false)}>{t("Cancelar")}</button>
          {alternative && (
            <button type="button" className="btn ghost" onClick={() => { onDone(false); alternative.onSelect(); }}>{alternative.label}</button>
          )}
          <button type="button" className={`btn ${state?.danger ? "danger" : "primary"}`} onClick={() => onDone(true)}>
            {state?.confirmLabel}
          </button>
        </>
      )}
    >
      {state?.body && <div className="dialog-b" style={{ color: "var(--text-2)" }}>{state.body}</div>}
    </Dialog>
  );
}

function PromptDialog({ state, onDone }: { state: PromptOptions | null; onDone: (value: string | null) => void }) {
  const t = useT();
  const [value, setValue] = useState("");
  useEffect(() => setValue(state?.initial ?? ""), [state]);
  return (
    <Dialog open={!!state} onClose={() => onDone(null)} title={state?.title ?? ""}>
      <form onSubmit={(event) => { event.preventDefault(); if (value.trim()) onDone(value.trim()); }}>
        <div className="dialog-b">
          <div className="field">
            <label htmlFor="prompt-input">{state?.label}</label>
            <input id="prompt-input" className="input" value={value} maxLength={120} data-autofocus
              onChange={(event) => setValue(event.target.value)} />
          </div>
        </div>
        <div className="dialog-f">
          <button type="button" className="btn ghost" onClick={() => onDone(null)}>{t("Cancelar")}</button>
          <button type="submit" className="btn primary" disabled={!value.trim()}>{state?.confirmLabel}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Tarefas que não foram adicionadas e cujo texto não pôde voltar ao campo (veja client/composer.ts). */
function FailedDraftsDialog() {
  const t = useT();
  const drafts = useFailedDrafts();
  const close = useRef<HTMLButtonElement>(null);
  const count = drafts.length;
  return (
    <Dialog
      open={count > 0}
      onClose={dismissFailedDrafts}
      title={count === 1 ? t("Tarefa não adicionada") : t("Tarefas não adicionadas")}
      initialFocus={close}
      footer={<button ref={close} type="button" className="btn primary" onClick={dismissFailedDrafts}>{t("Fechar")}</button>}
    >
      <div className="dialog-b">
        <p style={{ color: "var(--text-2)" }}>
          {count === 1 ? t("Não foi possível adicionar esta tarefa.") : t("Não foi possível adicionar estas tarefas.")}
          {" "}{t("Copie o texto antes de fechar para tentar de novo.")}</p>
        <ul className="failed-drafts">
          {drafts.map((draft) => <FailedDraftItem key={draft.id} draft={draft} />)}
        </ul>
      </div>
    </Dialog>
  );
}

function FailedDraftItem({ draft }: { draft: FailedDraft }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const text = draft.description.trim() ? `${draft.title}\n\n${draft.description}` : draft.title;
  return (
    <li className="failed-draft">
      <div className="failed-draft-text">
        <strong>{draft.title}</strong>
        {draft.description.trim() && <p>{draft.description}</p>}
      </div>
      <button type="button" className="btn" aria-label={t("Copiar “{0}”", [draft.title])} onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        } catch {
          // Sem permissão de área de transferência: o texto continua selecionável para o Ctrl/Cmd+C manual.
          setCopied(false);
        }
      }}>
        {copied ? t("Copiado") : t("Copiar")}
      </button>
    </li>
  );
}
