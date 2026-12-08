"use client";
import type { Navigation } from "@feito/core/types";

// A última página aberta é guardada por aparelho e por conta (ou espaço de trabalho), só como caminho: sem busca, âncora
// nem tarefa aberta. Páginas passageiras (busca, ajustes, entrada, conta) nunca entram.
const PREFIX = "feito:last-route:";
const pages = /^\/(?:today|inbox|upcoming|completed|focus|browse|archived|profile)$/;
const detail = /^\/(projects|labels)\/([0-9a-f-]+)$/i;

export const defaultRoute = "/today";

/** Se a página vale ser reaberta na próxima visita. */
export function isRememberable(pathname: string) {
  return pages.test(pathname) || detail.test(pathname);
}

/** Se a página ainda existe: projetos ativos e etiquetas vêm da navegação; as demais páginas são fixas. */
export function routeExists(pathname: string, nav: Pick<Navigation, "projects" | "labels">) {
  const match = detail.exec(pathname);
  if (!match) return pages.test(pathname);
  const id = match[2].toLowerCase();
  const list: readonly { id: string }[] = match[1] === "projects" ? nav.projects : nav.labels;
  return list.some((item) => item.id.toLowerCase() === id);
}

export function rememberRoute(scope: string, pathname: string) {
  if (!isRememberable(pathname)) return;
  try { localStorage.setItem(PREFIX + scope, pathname); } catch { /* Sem armazenamento, o app abre na página padrão. */ }
}

/** A página guardada, ou `null` quando não há uma que possa ser reaberta. */
export function readRoute(scope: string) {
  try {
    const pathname = localStorage.getItem(PREFIX + scope);
    return pathname && isRememberable(pathname) ? pathname : null;
  } catch {
    return null;
  }
}

export function forgetRoute(scope: string) {
  try { localStorage.removeItem(PREFIX + scope); } catch { /* Sem armazenamento, não há o que apagar. */ }
}

// Uma página reaberta daqui a pouco ainda não foi conferida contra a navegação da conta: se o projeto ou a etiqueta
// sumiu, quem tem a navegação (LastPage) volta para a página padrão.
let unchecked: { scope: string; pathname: string } | null = null;

export function markRestored(scope: string, pathname: string) {
  unchecked = { scope, pathname };
}

/** Entrega a página reaberta que falta conferir, uma única vez. */
export function takeRestored(scope: string) {
  if (unchecked?.scope !== scope) return null;
  const { pathname } = unchecked;
  unchecked = null;
  return pathname;
}
