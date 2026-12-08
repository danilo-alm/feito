"use client";

import { useSyncExternalStore } from "react";
import { isHexAccent } from "@feito/core/types";
import { customAccentTokens } from "./accent-colors";
import { MOTION_FALLBACK_MS, parseDuration } from "./presence";
import { chosenDark, chosenLight, isFeitoTheme, systemColorScheme, type Appearance } from "./themes";

// O tema pertence ao aparelho: não entra nas preferências da conta nem na sincronização.
// O script em apps/web/src/app/layout.tsx lê a mesma chave antes da primeira pintura.
const KEY = "feito:appearance";
/** Limites da largura da coluna principal; o padrão acompanha `.col` em globals.css. */
export const CONTENT_WIDTH = { min: 560, max: 1600, default: 780 } as const;
/** Tamanho do texto base (o corpo das listas), em pixels. */
export const FONT_SIZE = { min: 10, max: 24, default: 14 } as const;
const initial: Appearance = { theme: "system" };
const listeners = new Set<() => void>();
let raw: string | null = null;
let current = initial;
let themeTransitionTimer: number | undefined;

function parse(value: string | null): Appearance {
  try {
    const saved = JSON.parse(value ?? "null") as Appearance | null;
    if (saved && ["light", "dark", "system"].includes(saved.theme)) return saved;
  } catch {
    // Valor corrompido: segue o sistema.
  }
  return initial;
}

function getAppearance() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved !== raw) {
      raw = saved;
      current = parse(saved);
    }
  } catch {
    // Sem armazenamento disponível, vale a escolha desta sessão.
  }
  return current;
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function setAppearance(patch: Partial<Appearance>) {
  const previous = getAppearance();
  const next = { ...previous, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    current = next;
  }
  const systemDark = systemColorScheme().matches;
  const themeChanged = displayedTheme(previous, systemDark) !== displayedTheme(next, systemDark);
  if (themeChanged && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const root = document.documentElement;
    const duration = parseDuration(getComputedStyle(root).getPropertyValue("--dur-slow"), MOTION_FALLBACK_MS.slow);
    root.dataset.themeTransition = "";
    window.clearTimeout(themeTransitionTimer);
    themeTransitionTimer = window.setTimeout(() => { delete root.dataset.themeTransition; }, duration + 16);
  }
  listeners.forEach((listener) => listener());
}

export const contentWidth = (value: Appearance) =>
  typeof value.contentWidth === "number" && Number.isFinite(value.contentWidth)
    ? Math.round(Math.min(CONTENT_WIDTH.max, Math.max(CONTENT_WIDTH.min, value.contentWidth)))
    : CONTENT_WIDTH.default;

export const fontSize = (value: Appearance) =>
  typeof value.fontSize === "number" && Number.isFinite(value.fontSize)
    ? Math.round(Math.min(FONT_SIZE.max, Math.max(FONT_SIZE.min, value.fontSize)))
    : FONT_SIZE.default;

/**
 * Tamanho da raiz para um texto base em pixels. As fontes do CSS estão em rem sobre 16px, com o texto base em .875rem
 * (14px): a raiz cresce na mesma proporção do texto escolhido.
 */
export const rootFontSize = (size: number) => size * 16 / FONT_SIZE.default;

export const useAppearance = () => useSyncExternalStore(subscribe, getAppearance, () => initial);

function isDark(value: Appearance, systemDark: boolean) {
  return value.theme === "system" ? systemDark : value.theme === "dark";
}

function displayedTheme(value: Appearance, systemDark: boolean) {
  return isDark(value, systemDark) ? chosenDark(value) : chosenLight(value);
}

/** Aplica o modo, o tema claro ou escuro escolhido, a cor de destaque, a largura do conteúdo e o tamanho do texto no elemento raiz. */
export function applyAppearance() {
  const value = getAppearance();
  const systemDark = systemColorScheme().matches;
  const dark = isDark(value, systemDark);
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  const theme = displayedTheme(value, systemDark);
  root.dataset.theme = theme;
  const width = contentWidth(value);
  if (width === CONTENT_WIDTH.default) root.style.removeProperty("--content-width");
  else root.style.setProperty("--content-width", `${width}px`);
  const size = fontSize(value);
  if (size === FONT_SIZE.default) root.style.removeProperty("font-size");
  else root.style.fontSize = `${rootFontSize(size)}px`;
  if (isHexAccent(value.accent) && isFeitoTheme(theme)) {
    const { accent, hover, foreground } = customAccentTokens(value.accent, dark);
    root.dataset.accent = "custom";
    root.style.setProperty("--custom-accent", accent);
    root.style.setProperty("--custom-accent-hover", hover);
    root.style.setProperty("--custom-on-accent", foreground);
  } else {
    root.style.removeProperty("--custom-accent");
    root.style.removeProperty("--custom-accent-hover");
    root.style.removeProperty("--custom-on-accent");
    if (value.accent && value.accent !== "green" && !isHexAccent(value.accent)) root.dataset.accent = value.accent;
    else delete root.dataset.accent;
  }
}

/** Aplica a aparência e acompanha as mudanças do sistema, desta aba e das outras. */
export function watchAppearance() {
  applyAppearance();
  const media = systemColorScheme();
  const unsubscribe = subscribe(applyAppearance);
  media.addEventListener("change", applyAppearance);
  return () => {
    unsubscribe();
    media.removeEventListener("change", applyAppearance);
  };
}
