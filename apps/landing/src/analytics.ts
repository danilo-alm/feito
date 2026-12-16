// Eventos anônimos da landing para o Umami do servidor (script em <base>u/script.js, só nas páginas da landing).
// Sem o script (desenvolvimento, testes ou bloqueador), as chamadas não fazem nada. Nada pessoal entra nos dados:
// só identificadores fixos da página.
type Data = Record<string, string>;

declare global {
  interface Window { umami?: { track(event: string, data?: Data): void } }
}

const sent = new Set<string>();

export function track(event: string, data?: Data) {
  try { window.umami?.track(event, data); } catch { /* A contagem nunca atrapalha a página. */ }
}

/** Uma vez por visita à página, como a primeira abertura da demo ou a chegada a uma seção. */
export function trackOnce(event: string, data?: Data) {
  const key = event + JSON.stringify(data ?? {});
  if (sent.has(key)) return;
  sent.add(key);
  track(event, data);
}

/** Links com `data-track="evento"` e `data-track-<campo>`, e os instaladores (`data-installer`) com o lugar do clique. */
export function trackClicks() {
  document.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-track], a[data-installer]") : null;
    if (!link) return;
    if (link.dataset.installer) {
      track("download", { installer: link.dataset.installer, place: link.closest(".lp-hero-dl") ? "hero" : "download" });
      return;
    }
    const data: Data = {};
    for (const [key, value] of Object.entries(link.dataset)) {
      if (key.startsWith("track") && key !== "track" && value) data[key.slice(5, 6).toLowerCase() + key.slice(6)] = value;
    }
    track(link.dataset.track!, Object.keys(data).length ? data : undefined);
  }, { capture: true });
}

/** Até onde a visita chegou: cada seção conta uma vez, quando aparece na tela. */
export function trackSections(ids: string[]) {
  const seen = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      trackOnce("section_view", { section: entry.target.id });
      seen.unobserve(entry.target);
    }
  }, { threshold: 0.25 });
  for (const id of ids) {
    const section = document.getElementById(id);
    if (section) seen.observe(section);
  }
}
