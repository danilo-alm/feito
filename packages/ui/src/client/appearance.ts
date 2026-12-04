"use client";

import { useSyncExternalStore } from "react";
import { isHexAccent } from "@feito/core/types";
import { customAccentTokens } from "./accent-colors";
import { chosenDark, chosenLight, isFeitoTheme, systemColorScheme, type Appearance } from "./themes";

// O tema pertence ao aparelho: não entra nas preferências da conta nem na sincronização.
// O script em apps/web/src/app/layout.tsx lê a mesma chave antes da primeira pintura.
const KEY = "feito:appearance";
const initial: Appearance = { theme: "system" };
const listeners = new Set<() => void>();
let raw: string | null = null;
let current = initial;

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
  const next = { ...getAppearance(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    current = next;
  }
  listeners.forEach((listener) => listener());
}

export const useAppearance = () => useSyncExternalStore(subscribe, getAppearance, () => initial);

/** Aplica o modo, o tema claro ou escuro escolhido e a cor de destaque no elemento raiz. */
export function applyAppearance() {
  const value = getAppearance();
  const dark = value.theme === "dark" || (value.theme === "system" && systemColorScheme().matches);
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  const theme = dark ? chosenDark(value) : chosenLight(value);
  root.dataset.theme = theme;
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
