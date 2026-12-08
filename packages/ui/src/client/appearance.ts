"use client";

import { useSyncExternalStore } from "react";
import { isHexAccent } from "@feito/core/types";
import { customAccentTokens } from "./accent-colors";
import { MOTION_FALLBACK_MS, parseDuration } from "./presence";
import { chosenDark, chosenLight, FONT_SIZES, isFeitoTheme, systemColorScheme, type Appearance, type FontSize } from "./themes";

// O tema pertence ao aparelho: não entra nas preferências da conta nem na sincronização.
// O script em apps/web/src/app/layout.tsx lê a mesma chave antes da primeira pintura.
const KEY = "feito:appearance";
/** Limites da largura da coluna principal; o padrão acompanha `.col` em globals.css. */
export const CONTENT_WIDTH = { min: 560, max: 1600, default: 780 } as const;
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

/** Escala do texto sobre o tamanho do navegador. O CSS usa rem nas fontes, então o tamanho na raiz muda todo o texto. */
export const FONT_SCALE: Record<FontSize, number> = { small: 0.875, default: 1, large: 1.125, larger: 1.25 };

export const fontSize = (value: Appearance): FontSize =>
  FONT_SIZES.includes(value.fontSize as FontSize) ? value.fontSize as FontSize : "default";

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
  const scale = FONT_SCALE[fontSize(value)];
  if (scale === 1) root.style.removeProperty("font-size");
  else root.style.fontSize = `${scale * 100}%`;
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
