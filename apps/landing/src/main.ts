// Comportamento da landing. A página já chega pronta em HTML; este script só liga os controles.
import "virtual:feito-app.css";
import "@fontsource-variable/inter/wght.css";
import "@fontsource/inter-tight/latin-600.css";
import "@fontsource-variable/literata/opsz.css";
import "./fonts.css";
import "./landing.css";
import { mountMascotMotion, type MascotMood } from "@feito/ui/client/mascot-motion";
import { fetchRelease, releaseDate, shortSha } from "./release";
import { track as trackEvent, trackClicks, trackOnce, trackSections } from "./analytics";

declare global {
  interface Window { feitoShots?: (root: ParentNode) => void }
}

const root = document.documentElement;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const systemDark = matchMedia("(prefers-color-scheme: dark)");
const $ = <T extends Element>(selector: string) => document.querySelector<T>(selector);
const $$ = <T extends Element>(selector: string) => [...document.querySelectorAll<T>(selector)];

/** Tokens de movimento do globals.css, para as animações feitas por script. */
const token = (name: string) => getComputedStyle(root).getPropertyValue(name).trim();
/** Duração em milissegundos; a build minifica 260ms como .26s. */
const ms = (name: string) => {
  const value = token(name);
  return (Number.parseFloat(value) || 0) * (value.endsWith("ms") ? 1 : value.endsWith("s") ? 1000 : 1);
};
const moving = () => !reduceMotion.matches;

/* Entradas: fotos, títulos e cartões animam uma vez quando chegam à tela e depois ficam parados.
   O que já passou para cima da tela (ao abrir num link de seção) aparece sem esperar.
   Para a entrada não engasgar no meio do scroll: uma tela antes, a foto já é baixada e decodificada e o
   elemento ganha camada própria ([data-near] → will-change); a animação só começa com a foto pronta, e a
   camada sai quando ela termina ([data-done]). */
{
  const decoding = new WeakMap<Element, Promise<unknown>>();
  const prepare = (element: HTMLElement) => {
    const known = decoding.get(element);
    if (known) return known;
    element.dataset.near = "";
    const ready = Promise.all([...element.querySelectorAll("img")].map((img) => {
      img.loading = "eager";
      return img.decode().catch(() => undefined);
    }));
    decoding.set(element, ready);
    return ready;
  };
  const show = (element: HTMLElement) => {
    // Uma foto lenta não segura a entrada para sempre: depois de um instante, ela entra assim mesmo.
    const wait = new Promise((resolve) => setTimeout(resolve, 350));
    void Promise.race([prepare(element), wait]).then(() => { element.dataset.shown = ""; });
  };
  const near = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      void prepare(entry.target as HTMLElement);
      near.unobserve(entry.target);
    }
  }, { rootMargin: "0px 0px 100% 0px" });
  const reveal = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const box = entry.boundingClientRect;
      // Fora da tela abaixo, ou escondido numa aba ainda fechada: espera a vez.
      if (box.height === 0 || (!entry.isIntersecting && box.top > 0)) continue;
      show(entry.target as HTMLElement);
      reveal.unobserve(entry.target);
      near.unobserve(entry.target);
    }
  }, { rootMargin: "0px 0px -12% 0px" });
  for (const element of $$<HTMLElement>(".lp-shot-crop, .lp-faces .lp-shot, .lp-view-panel .lp-shot, .lp-frame, .lp-sec-h, .lp-card, .lp-fact, .lp-more-list li, .lp-map, .lp-q, .lp-row-txt")) {
    near.observe(element);
    reveal.observe(element);
  }
  const entrance = /^lp-(shot-|frame-in|rise-in)/;
  document.addEventListener("animationend", (event) => {
    if (entrance.test(event.animationName) && event.target instanceof HTMLElement) event.target.dataset.done = "";
  });
  root.dataset.reveal = "";
}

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
  motion?.setPaused(face === "classic");
  demo.look();
}

/** Fotos na tela que trocaram de endereço: a transição espera por elas, até um limite, para não piscar. */
function visibleShotsLoaded(limit: number) {
  const pending = $$<HTMLImageElement>("img[data-shot]").filter((image) => {
    const box = image.getBoundingClientRect();
    return box.bottom > 0 && box.top < innerHeight && box.width > 0 && !image.complete;
  });
  const loaded = pending.map((image) => new Promise((done) => {
    image.addEventListener("load", done, { once: true });
    image.addEventListener("error", done, { once: true });
  }));
  return Promise.race([Promise.all(loaded), new Promise((done) => setTimeout(done, limit))]);
}

/** Tema e estilo trocam a página inteira: a nova aparece dissolvendo sobre a antiga. */
function changeLook(apply: () => void) {
  if (!moving() || !document.startViewTransition) {
    apply();
    return;
  }
  document.startViewTransition(async () => {
    apply();
    // A troca de fonte das fotos acontece numa tarefa depois desta; quadros de animação ficam parados durante a transição.
    await new Promise((done) => setTimeout(done));
    await visibleShotsLoaded(450);
  });
}

function setTheme(theme: "light" | "dark") {
  changeLook(() => {
    root.dataset.theme = theme === "dark" ? "feito-dark" : "feito-light";
    showLook();
  });
}

function chooseTheme(theme: "light" | "dark") {
  if (theme === look().theme) return;
  remember("feito-theme", theme);
  setTheme(theme);
}

function chooseFace(face: "cozy" | "classic") {
  if (face === look().face) return;
  remember("feito-face", face);
  changeLook(() => {
    root.dataset.face = face;
    showLook();
  });
}

$("[data-theme-toggle]")?.addEventListener("click", () => chooseTheme(look().theme === "dark" ? "light" : "dark"));
systemDark.addEventListener("change", (event) => {
  if (!recall("feito-theme")) setTheme(event.matches ? "dark" : "light");
});
for (const button of $$<HTMLButtonElement>("[data-face-pick]")) {
  button.addEventListener("click", () => {
    const face = button.dataset.facePick === "classic" ? "classic" : "cozy";
    if (face !== look().face) trackEvent("face_pick", { face });
    chooseFace(face);
  });
}

/* Idioma: a escolha fica salva, e a raiz deixa de redirecionar. */

const languagePicker = $<HTMLElement>("[data-language-picker]");
if (languagePicker) {
  let mounting: Promise<void> | undefined;
  const mount = () => mounting ??= import("./language-picker").then(({ mountLanguagePicker }) => {
    languagePicker.removeEventListener("click", activate);
    mountLanguagePicker(languagePicker);
  });
  // O picker compartilhado traz o React do app (centenas de KB de JS). Ele só carrega quando a pessoa vai
  // usá-lo (ponteiro em cima, foco ou clique), nunca durante o scroll: o HTML pré-renderizado é igual.
  const activate = () => { void mount().then(() => languagePicker.querySelector("button")?.click()); };
  languagePicker.addEventListener("click", activate);
  languagePicker.addEventListener("pointerenter", mount, { once: true });
  languagePicker.addEventListener("focusin", mount, { once: true });
}

/* O passeio e a física são os do app. Aqui, o topo da abertura limita o arremesso. */

const track = $<HTMLElement>(".lp-lane-track");
const position = track?.querySelector<HTMLElement>(".mascot-pos");
const grab = track?.querySelector<HTMLButtonElement>(".mascot-grab");
const mascot = grab?.querySelector<HTMLElement>(".mascot");
let mood: MascotMood = "idle";
const motion = track && position && grab && mascot && mountMascotMotion({
  area: track,
  pos: position,
  button: grab,
  ceiling: track.closest<HTMLElement>(".lp-hero") ?? undefined,
  size: mascot.offsetWidth || Number.parseFloat(mascot.style.width),
  walkSpeedMultiplier: 1.5,
  showPose(next, facing) {
    if (mood !== next) mascot.classList.replace(`mc-${mood}`, `mc-${next}`);
    mood = next;
    mascot.classList.toggle("mc-left", facing === "left");
  },
});

/* Abas dos layouts de projeto, com setas, Home e End. */

const tabs = $$<HTMLButtonElement>(".lp-tabs [role=tab]");
function selectTab(next: HTMLButtonElement, focus = false) {
  for (const tab of tabs) {
    const on = tab === next;
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
    const panel = document.getElementById(tab.getAttribute("aria-controls") ?? "");
    if (!panel || panel.hidden === !on) continue;
    panel.hidden = !on;
    if (on && moving()) {
      panel.animate([{ opacity: 0, translate: "0 10px" }, { opacity: 1, translate: "0 0" }], { duration: ms("--dur-slow"), easing: token("--ease-out") });
    }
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

/* Seletores e abas: a marca do escolhido desliza até ele, como o SegmentedControl do app.
   Sem script, o botão escolhido tem o próprio fundo. */

function slide(group: HTMLElement) {
  const marker = document.createElement("span");
  marker.className = "lp-slide-mark";
  marker.setAttribute("aria-hidden", "true");
  group.prepend(marker);
  group.classList.add("lp-slide");
  const place = () => {
    const on = group.querySelector<HTMLElement>("[aria-pressed=true], [aria-selected=true]");
    marker.hidden = !on || !on.offsetWidth;
    if (!on || marker.hidden) return;
    marker.style.cssText = `left:${on.offsetLeft}px;top:${on.offsetTop}px;width:${on.offsetWidth}px;height:${on.offsetHeight}px`;
  };
  place();
  // A primeira posição e as mudanças de tamanho não animam; só a troca de escolha.
  requestAnimationFrame(() => group.setAttribute("data-slide-ready", ""));
  new MutationObserver(place).observe(group, { subtree: true, attributeFilter: ["aria-pressed", "aria-selected"] });
  new ResizeObserver(() => {
    group.removeAttribute("data-slide-ready");
    place();
    requestAnimationFrame(() => group.setAttribute("data-slide-ready", ""));
  }).observe(group);
}
for (const group of $$<HTMLElement>(".lp-seg, .lp-tabs")) slide(group);

/* Perguntas e blocos recolhíveis: abrem e fecham animando a altura. Enter e Espaço no resumo também passam por aqui. */

function unfold(details: HTMLDetailsElement) {
  const summary = details.querySelector<HTMLElement>(":scope > summary");
  let running: Animation | undefined;
  summary?.addEventListener("click", (event) => {
    if (!moving()) return;
    event.preventDefault();
    const from = details.offsetHeight;
    running?.cancel();
    const closing = details.open && !details.hasAttribute("data-closing");
    if (closing) details.setAttribute("data-closing", "");
    else {
      details.removeAttribute("data-closing");
      details.open = true;
    }
    const box = getComputedStyle(details);
    const frame = ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"].reduce((sum, key) => sum + Number.parseFloat(box[key as "paddingTop"]), 0);
    const to = closing ? summary.offsetHeight + frame : details.scrollHeight + frame - Number.parseFloat(box.paddingTop) - Number.parseFloat(box.paddingBottom);
    details.style.overflow = "clip";
    details.style.boxSizing = "border-box";
    running = details.animate({ height: [`${from}px`, `${to}px`] }, {
      duration: ms(closing ? "--dur-base" : "--dur-slow"),
      easing: token(closing ? "--ease-in-out" : "--ease-out"),
    });
    running.onfinish = () => {
      if (closing) details.open = false;
      details.removeAttribute("data-closing");
      details.style.overflow = "";
      details.style.boxSizing = "";
      running = undefined;
    };
  });
}
for (const details of $$<HTMLDetailsElement>("details")) unfold(details);

/* Baixar: a versão vem do GitHub agora. Enquanto a consulta não volta, os links ficam apagados e apontam para a
   página de versões; se ela falhar, voltam a valer assim e o aviso de erro aparece. */

root.dataset.release = "loading";
for (const link of $$("[data-installer]")) link.setAttribute("aria-disabled", "true");
void fetchRelease().then((release) => {
  for (const link of $$("[data-installer]")) link.removeAttribute("aria-disabled");
  if (!release) {
    root.dataset.release = "error";
    trackEvent("release_check_failed");
    for (const line of $$<HTMLElement>("[data-release-line]")) line.textContent = line.dataset.releaseLine ?? "";
    return;
  }
  const installer = (kind: string | undefined) => release.installers.find((item) => item.kind === kind);
  for (const link of $$<HTMLAnchorElement>("[data-installer]")) {
    const item = installer(link.dataset.installer);
    link.href = item?.url ?? release.url;
    if (item) link.title = item.file;
  }
  for (const row of $$<HTMLElement>("[data-installer-row]")) {
    const item = installer(row.dataset.installerRow);
    row.hidden = !item;
    const sha = row.querySelector<HTMLElement>("[data-sha]");
    const copy = row.querySelector<HTMLButtonElement>("[data-copy]");
    if (!item?.sha256 || !sha || !copy) continue;
    sha.textContent = shortSha(item.sha256);
    sha.title = item.sha256;
    copy.dataset.copy = item.sha256;
    copy.setAttribute("aria-label", `${copy.dataset.label} ${item.file}`);
    copy.hidden = false;
  }
  for (const version of $$("[data-release-version]")) version.textContent = release.version;
  for (const date of $$<HTMLElement>("[data-release-date]")) {
    date.textContent = (date.dataset.releaseDate ?? "").replace("{date}", releaseDate(release.publishedAt, root.lang));
  }
  for (const notes of $$<HTMLAnchorElement>("[data-release-notes]")) notes.href = release.url;
  root.dataset.release = "ready";
});

/* Sem sistema detectado, a lista completa já vem aberta; o SHA-256 pode ser copiado. */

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
  let iframe: HTMLIFrameElement | undefined;
  let timeout = 0;
  const send = (message: Record<string, unknown>) => iframe?.contentWindow?.postMessage({ feito: "demo", ...message }, location.origin);

  function phase(next: "idle" | "loading" | "ready" | "error") {
    if (!frame || !holder) return;
    frame.dataset.phase = next;
    frame.setAttribute("aria-busy", String(next === "loading"));
    holder.toggleAttribute("aria-hidden", next !== "ready" && next !== "loading");
    window.clearTimeout(timeout);
    if (next === "loading") timeout = window.setTimeout(() => phase("error"), 30_000);
    // Pronto, o app cobre o quadro: o poster sai. Até lá ele fica desfocado atrás do carregamento e do erro.
    if (next === "ready") holder.querySelector("picture")?.remove();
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
    holder.append(iframe);
    phase("loading");
    trackOnce("demo_open");
  }

  addEventListener("message", (event: MessageEvent<{ feito?: string; type?: string; theme?: string; face?: string }>) => {
    if (!iframe || event.source !== iframe.contentWindow || event.origin !== location.origin || event.data?.feito !== "demo") return;
    if (event.data.type === "ready") phase("ready");
    if (event.data.type === "error") phase("error");
    if (event.data.type === "engaged") trackOnce("demo_engaged");
    // Tema ou estilo trocados nos Ajustes da demo: a página troca junto, como pelos próprios botões.
    if (event.data.type === "look") {
      chooseTheme(event.data.theme === "dark" ? "dark" : "light");
      chooseFace(event.data.face === "classic" ? "classic" : "cozy");
    }
  });

  for (const button of $$("[data-demo-load]")) button.addEventListener("click", () => {
    if (frame?.dataset.phase === "error") phase("idle");
    load();
  });

  /* Teclado na tela com o foco na demo: o app se prende à área visível acima do teclado, em vez de ficar solto na
     página enquanto o navegador rola. O quadro guarda o lugar; o app volta a ele quando o teclado fecha.
     Dentro do iframe o teclado não encolhe nada: o tamanho que ele recebe daqui é o que o app usa para caber. */
  const view = window.visualViewport;
  function pin() {
    if (!frame || !holder || !view) return;
    const covered = root.clientHeight - view.height;
    const typing = frame.dataset.phase === "ready" && document.activeElement === iframe && view.scale <= 1.01 && covered > 120;
    frame.toggleAttribute("data-pinned", typing);
    if (!typing) {
      holder.style.removeProperty("top");
      holder.style.removeProperty("height");
      return;
    }
    holder.style.top = `${view.offsetTop}px`;
    holder.style.height = `${view.height}px`;
  }
  view?.addEventListener("resize", pin);
  view?.addEventListener("scroll", pin);
  // O foco entra no iframe pela janela: a página perde o foco, e o recebe de volta quando ele sai.
  window.addEventListener("blur", () => requestAnimationFrame(pin));
  window.addEventListener("focus", pin);

  return { load, look: () => send({ type: "look", ...look() }) };
})();

/* Links de seção: a duração acompanha a distância, inclusive no salto até a demo. */

let scrollFrame = 0;
/** Topo na página pelo layout, sem a transformação da animação de entrada do quadro da demo. */
function layoutTop(element: HTMLElement) {
  let top = 0;
  for (let node: HTMLElement | null = element; node; node = node.offsetParent as HTMLElement | null) top += node.offsetTop;
  return top;
}
function cancelSectionScroll() {
  cancelAnimationFrame(scrollFrame);
  scrollFrame = 0;
}
window.addEventListener("wheel", cancelSectionScroll, { passive: true });
window.addEventListener("touchstart", cancelSectionScroll, { passive: true });
window.addEventListener("pointerdown", cancelSectionScroll, { passive: true });
window.addEventListener("keydown", cancelSectionScroll);
window.addEventListener("popstate", cancelSectionScroll);

document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href^="#"]:not(.lp-skip)');
  if (!link?.hash) return;
  const section = document.getElementById(link.hash.slice(1));
  const scroller = document.scrollingElement;
  if (!section || !scroller) return;

  event.preventDefault();
  cancelSectionScroll();
  if (location.hash !== link.hash) {
    if (link.hash === "#demo") history.replaceState(null, "", link.hash);
    else history.pushState(null, "", link.hash);
  }
  if (link.hasAttribute("data-demo-start")) demo.load();

  const target = section.querySelector<HTMLElement>("[data-section-start]") ?? section;
  const start = window.scrollY;
  const padding = Number.parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0;
  const margin = Number.parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
  const destination = () => {
    const offset = layoutTop(target) - padding - margin;
    return Math.max(0, Math.min(offset, scroller.scrollHeight - scroller.clientHeight));
  };
  const end = destination();
  const duration = Math.min(2500, 400 + Math.abs(end - start) * 0.18);
  const started = performance.now();

  const finish = () => {
    scrollFrame = 0;
    if (!section.hasAttribute("tabindex")) {
      section.tabIndex = -1;
      section.addEventListener("blur", () => section.removeAttribute("tabindex"), { once: true });
    }
    section.focus({ preventScroll: true });
  };

  function scroll(now: number) {
    const progress = reduceMotion.matches ? 1 : Math.max(0, Math.min(1, (now - started) / duration));
    const eased = (1 - Math.cos(progress * Math.PI)) / 2;
    window.scrollTo(0, start + (destination() - start) * eased);
    if (progress < 1) scrollFrame = requestAnimationFrame(scroll);
    else finish();
  }
  if (reduceMotion.matches || Math.abs(end - start) < 1) {
    window.scrollTo(0, end);
    finish();
  } else {
    scrollFrame = requestAnimationFrame(scroll);
  }
});

showLook();

/* Contagem anônima (analytics.ts): cliques marcados na página e até onde a visita rola. */

trackClicks();
trackSections(["demo", "recursos", "jeitos", "privacidade", "self-hosting", "perguntas", "baixar"]);
