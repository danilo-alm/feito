import { useT } from "@feito/ui/components/language";
import { Fragment, useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { IconChevronLeft, IconChevronRight } from "@feito/ui/components/icons";
import { TitlebarContext } from "@feito/ui/components/titlebar";
import { useOnboardingShowing } from "@feito/ui/client/onboarding";
import { desktop } from "./data/native";
import { useButtonLayout, type WindowButton } from "./window-controls";
import { useHistoryNavigation, usePathname } from "./platform/navigation";

export type TitlebarPlatform = "macos" | "windows" | "linux";

const platforms = new Set<TitlebarPlatform>(["macos", "windows", "linux"]);

/** Sistema da faixa desenhada pelo app; null fora do Tauri. Em desenvolvimento, `?titlebar=` simula um sistema no navegador. */
export function detectTitlebar(): TitlebarPlatform | null {
  if (import.meta.env.DEV) {
    const forced = new URLSearchParams(location.search).get("titlebar");
    if (forced && platforms.has(forced as TitlebarPlatform)) return forced as TitlebarPlatform;
  }
  if (!isTauri()) return null;
  const agent = navigator.userAgent;
  if (agent.includes("Macintosh")) return "macos";
  if (agent.includes("Windows")) return "windows";
  if (agent.includes("Linux")) return "linux";
  return null;
}

type WindowState = { maximized: boolean; focused: boolean; fullscreen: boolean };

function useWindowState(): WindowState {
  const [state, setState] = useState<WindowState>({ maximized: false, focused: true, fullscreen: false });
  useEffect(() => {
    if (!isTauri()) {
      const onFocus = () => setState((current) => ({ ...current, focused: document.hasFocus() }));
      window.addEventListener("focus", onFocus);
      window.addEventListener("blur", onFocus);
      return () => {
        window.removeEventListener("focus", onFocus);
        window.removeEventListener("blur", onFocus);
      };
    }
    const win = getCurrentWindow();
    let active = true;
    const stops: (() => void)[] = [];
    const keep = (stop: () => void) => { if (active) stops.push(stop); else stop(); };
    const sync = async () => {
      const [maximized, fullscreen, focused] = await Promise.all([win.isMaximized(), win.isFullscreen(), win.isFocused()]);
      if (active) setState({ maximized, fullscreen, focused });
    };
    void sync().catch(() => undefined);
    void win.onResized(() => { void sync().catch(() => undefined); }).then(keep, () => undefined);
    void win.onFocusChanged(({ payload }) => {
      if (active) setState((current) => ({ ...current, focused: payload }));
    }).then(keep, () => undefined);
    return () => {
      active = false;
      stops.forEach((stop) => stop());
    };
  }, []);
  return state;
}

function sidebarKey(space: string) {
  return `feito:sidebar:${space}`;
}

function readCollapsed(space: string) {
  try {
    return localStorage.getItem(sidebarKey(space)) === "collapsed";
  } catch {
    return false;
  }
}

function isEditable(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

function IconSidebar() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><path d="M9.5 5v14" /></svg>
  );
}

function WindowControls({ platform, maximized, buttons }: { platform: "windows" | "linux"; maximized: boolean; buttons: WindowButton[] }) {
  const t = useT();
  const control = (label: string, action: () => Promise<void>, glyph: ReactNode, kind: string) => (
    <button type="button" className={`tb-win tb-win-${kind}`} aria-label={label} data-tooltip={label}
      onClick={() => { if (isTauri()) void action().catch(() => undefined); }}>
      {platform === "linux" ? <span className="tb-dot">{glyph}</span> : glyph}
    </button>
  );
  const win = isTauri() ? getCurrentWindow() : null;
  const windows = platform === "windows";
  const glyphs: Record<WindowButton, () => ReactNode> = {
    minimize: () => control(t("Minimizar"), () => win!.minimize(), windows
        ? <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0 5.5h10" /></svg>
        : <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 10.5h7" /></svg>, "min"),
    maximize: () => control(maximized ? t("Restaurar") : t("Maximizar"), () => win!.toggleMaximize(), maximized
        ? (windows
          ? <svg viewBox="0 0 10 10" aria-hidden="true"><rect x="0.5" y="2.5" width="7" height="7" rx="1" /><path d="M2.5 2.5V1.5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1" /></svg>
          : <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4.25" y="6.25" width="5.5" height="5.5" rx="1" /><path d="M6.25 6.25V4.75a.5.5 0 0 1 .5-.5h4.5a.5.5 0 0 1 .5.5v4.5a.5.5 0 0 1-.5.5h-1.5" /></svg>)
        : (windows
          ? <svg viewBox="0 0 10 10" aria-hidden="true"><rect x="0.5" y="0.5" width="9" height="9" rx="1" /></svg>
          : <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4.75" y="4.75" width="6.5" height="6.5" rx="1" /></svg>), "max"),
    close: () => control(t("Fechar"), () => win!.close(), windows
        ? <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0.5 0.5l9 9M9.5 0.5l-9 9" /></svg>
        : <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.25 5.25l5.5 5.5M10.75 5.25l-5.5 5.5" /></svg>, "close"),
  };
  return (
    <div className="tb-window">
      {buttons.map((button) => <Fragment key={button}>{glyphs[button]()}</Fragment>)}
    </div>
  );
}

/** Folga mínima entre o título e os botões antes de os nomes sumirem, e a margem extra para eles voltarem. */
const TOOLS_ROOM = 56;
const TOOLS_SETTLE = 16;

let measure: CanvasRenderingContext2D | null = null;

/** Quanto o nome mais largo do botão de layout passa do nome que ele mostra agora. */
function widestChoice(tools: HTMLElement) {
  const label = tools.querySelector<HTMLElement>(".tb-tools-wide .view-btn .tool-label[data-choices]");
  if (!label) return 0;
  measure ??= document.createElement("canvas").getContext("2d");
  if (!measure) return 0;
  measure.font = getComputedStyle(label).font;
  const shown = measure.measureText(label.textContent ?? "").width;
  const widest = Math.max(...(label.dataset.choices ?? "").split("\n").map((choice) => measure!.measureText(choice).width));
  return Math.max(0, widest - shown);
}

/**
 * Tira os nomes dos botões da faixa antes de eles chegarem perto do título centralizado:
 * primeiro o do layout (data-compact="1"), depois o de Compartilhar ("2").
 * Mede a ponta da faixa em cada estágio na mesma passada de layout, sem piscar.
 */
function useCompactTools(tools: HTMLElement | null, title: HTMLElement | null) {
  useLayoutEffect(() => {
    const main = tools?.closest<HTMLElement>(".tb-main");
    const end = tools?.closest<HTMLElement>(".tb-end");
    if (!tools || !title || !main || !end) return;
    let stage = 0;
    const set = (next: number) => {
      if (next) tools.dataset.compact = String(next);
      else delete tools.dataset.compact;
    };
    const fit = () => {
      const wide = tools.querySelector(".tb-tools-wide");
      if (!wide || getComputedStyle(wide).display === "none") {
        stage = 0;
        set(0);
        return;
      }
      const style = getComputedStyle(main);
      const inner = main.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const label = title.firstElementChild;
      // O título fica no centro: cada lado tem metade do que sobra dele.
      const side = (inner - (label ? label.scrollWidth : 0)) / 2;
      const widths = [0, 1, 2].map((next) => {
        set(next);
        return end.getBoundingClientRect().width;
      });
      // Com o nome do layout à mostra, conta o mais largo dos nomes possíveis: Lista e Calendário somem juntos.
      widths[0] += widestChoice(tools);
      let next = 2;
      for (const candidate of [0, 1]) {
        if (widths[candidate] + TOOLS_ROOM + (candidate < stage ? TOOLS_SETTLE : 0) <= side) {
          next = candidate;
          break;
        }
      }
      stage = next;
      set(next);
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(main);
    resize.observe(title);
    const mutation = new MutationObserver(fit);
    mutation.observe(tools, { childList: true, subtree: true, characterData: true });
    mutation.observe(title, { childList: true, subtree: true, characterData: true });
    return () => {
      resize.disconnect();
      mutation.disconnect();
      set(0);
    };
  }, [tools, title]);
}

/**
 * Faixa de título do desktop: setas de histórico, ferramentas e título da tela,
 * busca e recolhimento do menu lateral, e os botões da janela no Windows e no Linux.
 */
export function Titlebar({ platform, children }: { platform: TitlebarPlatform; children: ReactNode }) {
  const t = useT();
  const pathname = usePathname();
  const history = useHistoryNavigation();
  const status = useSyncExternalStore(desktop.subscribe, desktop.getStatus);
  const { maximized, focused, fullscreen } = useWindowState();
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const [title, setTitle] = useState<HTMLElement | null>(null);
  const [scrolled, setScrolled] = useState(false);
  // Na apresentação do primeiro acesso, a faixa fica só com os botões da janela.
  const onboarding = useOnboardingShowing();
  const open = status.ready && status.active !== "none";
  const workspace = open && !onboarding;
  const space = status.active === "server" ? `server:${status.server?.origin ?? ""}` : "local";
  const [collapsed, setCollapsed] = useState(() => readCollapsed(space));
  const mac = platform === "macos";
  // Botões da janela no começo da faixa (sempre no macOS; no Linux, se o sistema pedir): a faixa usa o layout do macOS.
  const buttons = useButtonLayout(platform);
  const controlsStart = mac || buttons.start.length > 0;
  const backKey = mac ? "⌘[" : "Alt+←";
  const forwardKey = mac ? "⌘]" : "Alt+→";
  const sidebarShortcut = mac ? "⌘\\" : "Ctrl+\\";
  useCompactTools(tools, title);

  useEffect(() => setCollapsed(readCollapsed(space)), [space]);

  // Sem o menu Editar do macOS, o WebKitGTK e o WebView2 não ligam Ctrl+Z aos campos de texto: o atalho precisa chamar o comando de edição.
  useEffect(() => {
    if (mac) return;
    const onUndo = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.metaKey || !event.ctrlKey || event.isComposing) return;
      const key = event.key.toLowerCase();
      const command = key === "z" ? (event.shiftKey ? "redo" : "undo") : key === "y" && !event.shiftKey ? "redo" : null;
      if (!command || !isEditable(event.target) || (event.target as HTMLElement).tagName === "SELECT") return;
      event.preventDefault();
      document.execCommand(command);
    };
    window.addEventListener("keydown", onUndo);
    return () => window.removeEventListener("keydown", onUndo);
  }, [mac]);

  const toggleSidebar = () => {
    setCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem(sidebarKey(space), next ? "collapsed" : "open");
      } catch {
        // Sem armazenamento, a escolha vale até fechar o app.
      }
      return next;
    });
  };

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-controls-start", controlsStart);
    root.toggleAttribute("data-controls-end", buttons.end.length > 0);
  }, [controlsStart, buttons.end.length]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.sidebar = workspace && collapsed ? "collapsed" : "open";
    root.toggleAttribute("data-window-inactive", !focused);
    root.toggleAttribute("data-fullscreen", fullscreen);
  }, [collapsed, focused, fullscreen, workspace]);

  // O título compacto aparece quando o conteúdo da rota passa por baixo da faixa.
  useEffect(() => {
    setScrolled(false);
    const onScroll = (event: Event) => {
      const target = event.target;
      // As colunas do Painel rolam por conta própria, com o título da tela parado no lugar.
      if (target instanceof Element && target.closest(".side, .dialog-wrap, .popover, .board")) return;
      // Rolagens só horizontais não mexem no título. O conteúdo da rota conta mesmo sem sobra: ao virar Painel, volta ao topo.
      if (target instanceof Element && target !== document.documentElement && !target.matches(".content, .project-content")
        && target.scrollHeight <= target.clientHeight) return;
      const top = target === document || target === document.documentElement ? window.scrollY
        : target instanceof Element ? target.scrollTop : 0;
      setScrolled(top > 40);
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, [pathname]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || isEditable(event.target)) return;
      const back = mac ? event.metaKey && !event.altKey && event.key === "[" : event.altKey && !event.ctrlKey && !event.metaKey && event.key === "ArrowLeft";
      const forward = mac ? event.metaKey && !event.altKey && event.key === "]" : event.altKey && !event.ctrlKey && !event.metaKey && event.key === "ArrowRight";
      const sidebar = (mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) && !event.altKey && event.key === "\\";
      if ((back || forward) && !onboarding) {
        event.preventDefault();
        if (back) history.back();
        else history.forward();
      } else if (sidebar && workspace && matchMedia("(min-width: 600px)").matches) {
        event.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const sidebarLabel = collapsed ? t("Mostrar menu lateral") : t("Recolher menu lateral");
  // Sem botões da janela no começo da faixa, com o menu aberto, as setas sobem para o canto do menu.
  // O CSS mostra uma das duas cópias conforme a largura e o menu.
  const nav = (place: string) => (
    <div className={`tb-nav ${place} tb-app`}>
      <button type="button" className="tb-btn" aria-label={t("Voltar")} data-tooltip={t("Voltar ({0})", [backKey])} aria-disabled={!history.canGoBack}
        aria-keyshortcuts={mac ? "Meta+[" : "Alt+ArrowLeft"} onClick={() => history.back()}><IconChevronLeft /></button>
      <button type="button" className="tb-btn" aria-label={t("Avançar")} data-tooltip={t("Avançar ({0})", [forwardKey])} aria-disabled={!history.canGoForward}
        aria-keyshortcuts={mac ? "Meta+]" : "Alt+ArrowRight"} onClick={() => history.forward()}><IconChevronRight /></button>
    </div>
  );
  return (
    <TitlebarContext.Provider value={open ? { tools, title, scrolled } : null}>
      <div className="tb" data-tauri-drag-region="deep">
        {!onboarding && <>
          <div className="tb-glass tb-glass-side" aria-hidden="true" />
          <div className="tb-glass tb-glass-main" aria-hidden="true" />
        </>}
        <div className="tb-row">
          <div className="tb-lead tb-app">
            {!mac && buttons.start.length > 0 && <WindowControls platform={platform} maximized={maximized} buttons={buttons.start} />}
            {workspace && (
              <button type="button" className="tb-btn tb-sidebar" aria-label={sidebarLabel} data-tooltip={`${sidebarLabel} (${sidebarShortcut})`}
                aria-expanded={!collapsed} aria-keyshortcuts={mac ? "Meta+\\" : "Control+\\"} onClick={toggleSidebar}>
                <IconSidebar />
              </button>
            )}
            {workspace && !controlsStart && nav("tb-nav-lead")}
          </div>
          <div className="tb-main">
            {!onboarding && nav("tb-nav-main")}
            <div className="tb-title" ref={setTitle} />
            <div className="tb-end">
              <div className="tb-tools tb-app" ref={setTools} />
              {!mac && buttons.end.length > 0 && <WindowControls platform={platform} maximized={maximized} buttons={buttons.end} />}
            </div>
          </div>
        </div>
      </div>
      {children}
    </TitlebarContext.Provider>
  );
}
