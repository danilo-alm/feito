import { useSyncExternalStore } from "react";

// Navegação da demo só na memória: o quadro não mexe no endereço nem no histórico da página.
const base = "https://feito.demo";
let href = "/today";
const listeners = new Set<() => void>();

function go(target: string) {
  const route = new URL(target, base + href);
  if (route.origin !== base) return;
  const next = route.pathname + route.search;
  if (next !== href) {
    href = next;
    listeners.forEach((listener) => listener());
  }
  if (route.hash) requestAnimationFrame(() => document.getElementById(route.hash.slice(1))?.scrollIntoView());
}

export const router = { push: go, replace: go };

export function subscribeRoute(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const currentRoute = () => href;
export const useRoute = () => new URL(useSyncExternalStore(subscribeRoute, currentRoute), base);
