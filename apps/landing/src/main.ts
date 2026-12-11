// Comportamento da landing. A página já chega pronta em HTML; este script só liga os controles.
import "virtual:feito-app.css";
import "@fontsource-variable/inter/wght.css";
import "@fontsource/inter-tight/latin-600.css";
import "@fontsource-variable/fraunces/opsz.css";
import "./fonts.css";
import "./landing.css";
import { mountMascotMotion, type MascotMood } from "@feito/ui/client/mascot-motion";

declare global {
  interface Window { feitoShots?: (root: ParentNode) => void }
}

const root = document.documentElement;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const systemDark = matchMedia("(prefers-color-scheme: dark)");
const $ = <T extends Element>(selector: string) => document.querySelector<T>(selector);
const $$ = <T extends Element>(selector: string) => [...document.querySelectorAll<T>(selector)];

function remember(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* Sem armazenamento, a escolha vale até sair da página. */ }
}
function recall(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

/* Tema e estilo. Sem escolha salva, o tema acompanha o sistema. */

const look = () => ({
  theme: root.dataset.theme === "feito-dark" ? "dark" as const : "light" as const,
  face: root.dataset.face === "classic" ? "classic" as const : "cozy" as const,
});

function showLook() {
  const { theme, face } = look();
  $("[data-theme-toggle]")?.setAttribute("aria-pressed", String(theme === "dark"));
  for (const button of $$("[data-face-pick]")) button.setAttribute("aria-pressed", String(button.getAttribute("data-face-pick") === face));
  window.feitoShots?.(document);
  syncMascot();
  demo.look();
}

function setTheme(theme: "light" | "dark") {
  root.dataset.theme = theme === "dark" ? "feito-dark" : "feito-light";
  showLook();
}

$("[data-theme-toggle]")?.addEventListener("click", () => {
  const next = look().theme === "dark" ? "light" : "dark";
  remember("feito-theme", next);
  setTheme(next);
});
systemDark.addEventListener("change", (event) => {
  if (!recall("feito-theme")) setTheme(event.matches ? "dark" : "light");
});
for (const button of $$<HTMLButtonElement>("[data-face-pick]")) {
  button.addEventListener("click", () => {
    const face = button.dataset.facePick === "classic" ? "classic" : "cozy";
    remember("feito-face", face);
    root.dataset.face = face;
    showLook();
  });
}

/* Idioma: a escolha fica salva, e a raiz deixa de redirecionar. */

const language = $<HTMLSelectElement>("#lp-lang");
language?.addEventListener("change", () => {
  const pages = JSON.parse(language.dataset.pages ?? "{}") as Record<string, string>;
  remember("feito-locale", language.value);
  if (pages[language.value]) location.assign(pages[language.value] + location.hash);
});

/* O passeio e a física são os do app. Aqui, o topo da abertura limita o arremesso. */

const pause = $<HTMLButtonElement>("[data-pause]");
const track = $<HTMLElement>(".lp-lane-track");
const position = track?.querySelector<HTMLElement>(".mascot-pos");
const grab = track?.querySelector<HTMLButtonElement>(".mascot-grab");
const mascot = grab?.querySelector<HTMLElement>(".mascot");
let mood: MascotMood = "idle";
let paused = false;
const motion = track && position && grab && mascot && mountMascotMotion({
  area: track,
  pos: position,
  button: grab,
  ceiling: track.closest<HTMLElement>(".lp-hero") ?? undefined,
  size: mascot.offsetWidth || Number.parseFloat(mascot.style.width),
  showPose(next, facing) {
    if (mood !== next) mascot.classList.replace(`mc-${mood}`, `mc-${next}`);
    mood = next;
    mascot.classList.toggle("mc-left", facing === "left");
  },
});
const [pauseLabel, playLabel] = JSON.parse(pause?.dataset.labels ?? "[]") as string[];
function syncMascot() {
  if (!pause || !track || !grab) return;
  pause.hidden = reduceMotion.matches;
  pause.setAttribute("aria-pressed", String(paused));
  const label = pause.querySelector("[data-pause-label]");
  if (label) label.textContent = paused ? playLabel : pauseLabel;
  const stopped = paused && !reduceMotion.matches;
  track.classList.toggle("is-paused", stopped);
  grab.disabled = stopped;
  motion?.setPaused(stopped || look().face === "classic");
}
pause?.addEventListener("click", () => {
  paused = !paused;
  syncMascot();
});
reduceMotion.addEventListener("change", syncMascot);

/* Abas dos layouts de projeto, com setas, Home e End. */

const tabs = $$<HTMLButtonElement>(".lp-tabs [role=tab]");
function selectTab(next: HTMLButtonElement, focus = false) {
  for (const tab of tabs) {
    const on = tab === next;
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
    const panel = document.getElementById(tab.getAttribute("aria-controls") ?? "");
    if (panel) panel.hidden = !on;
  }
  if (focus) next.focus();
}
for (const [index, tab] of tabs.entries()) {
  tab.addEventListener("click", () => selectTab(tab));
  tab.addEventListener("keydown", (event) => {
    const target = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    selectTab(tabs[(target + tabs.length) % tabs.length], true);
  });
}

/* Baixar: sem sistema detectado, a lista completa já vem aberta; o SHA-256 pode ser copiado. */

if (root.dataset.dl === "none") $<HTMLDetailsElement>("[data-others]")?.setAttribute("open", "");
for (const button of $$<HTMLButtonElement>("[data-copy]")) {
  button.addEventListener("click", async () => {
    const status = $<HTMLElement>("[data-copied]");
    try {
      await navigator.clipboard.writeText(button.dataset.copy ?? "");
      if (status) {
        status.textContent = "";
        requestAnimationFrame(() => { status.textContent = status.dataset.copied ?? ""; });
      }
    } catch { /* Sem acesso à área de transferência, o hash continua no título do campo. */ }
  });
}

/* Demo: só carrega quando pedida, num quadro da mesma origem com o app sobre a ponte em memória. */

const demo = (() => {
  const frame = $<HTMLElement>("#demo-app");
  const holder = frame?.querySelector<HTMLElement>(".lp-frame-app");
  const bar = $<HTMLElement>("[data-demo-bar]");
  let iframe: HTMLIFrameElement | undefined;
  let timeout = 0;
  const send = (message: Record<string, unknown>) => iframe?.contentWindow?.postMessage({ feito: "demo", ...message }, location.origin);

  function phase(next: "idle" | "loading" | "ready" | "error") {
    if (!frame || !holder) return;
    frame.dataset.phase = next;
    frame.setAttribute("aria-busy", String(next === "loading"));
    holder.toggleAttribute("aria-hidden", next !== "ready" && next !== "loading");
    bar?.toggleAttribute("data-ready", next === "ready");
    window.clearTimeout(timeout);
    if (next === "loading") timeout = window.setTimeout(() => phase("error"), 30_000);
  }

  function load() {
    if (!holder || frame?.dataset.phase === "loading" || frame?.dataset.phase === "ready") return;
    iframe?.remove();
    const { theme, face } = look();
    const url = new URL(`${import.meta.env.BASE_URL}demo.html`, location.href);
    url.search = new URLSearchParams({ locale: root.lang === "pt-BR" ? "pt-BR" : "en", theme, face }).toString();
    iframe = document.createElement("iframe");
    iframe.title = frame?.getAttribute("aria-label") ?? "Feito";
    iframe.src = url.href;
    holder.replaceChildren(iframe);
    phase("loading");
  }

  addEventListener("message", (event: MessageEvent<{ feito?: string; type?: string; tab?: string | null }>) => {
    if (!iframe || event.source !== iframe.contentWindow || event.origin !== location.origin || event.data?.feito !== "demo") return;
    if (event.data.type === "ready") phase("ready");
    if (event.data.type === "error") phase("error");
    if (event.data.type === "route") {
      for (const button of $$("[data-demo-go]")) button.setAttribute("aria-pressed", String(button.getAttribute("data-demo-go") === event.data.tab));
    }
  });

  for (const button of $$("[data-demo-load]")) button.addEventListener("click", () => {
    if (frame?.dataset.phase === "error") phase("idle");
    load();
  });
  for (const button of $$<HTMLButtonElement>("[data-demo-go]")) {
    button.addEventListener("click", () => send({ type: "go", to: button.dataset.demoGo }));
  }
  $("[data-demo-reset]")?.addEventListener("click", () => {
    if (!iframe) return;
    phase("loading");
    iframe.contentWindow?.location.reload();
  });

  const scrollToDemo = (event: Event) => {
    event.preventDefault();
    $("#demo")?.scrollIntoView({ behavior: reduceMotion.matches ? "auto" : "smooth", block: "start" });
    history.replaceState(null, "", "#demo");
  };
  for (const link of $$("[data-demo-link]")) link.addEventListener("click", scrollToDemo);
  for (const link of $$("[data-demo-start]")) link.addEventListener("click", (event) => { scrollToDemo(event); load(); });

  return { look: () => send({ type: "look", ...look() }) };
})();

showLook();
