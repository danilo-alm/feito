"use client";

import { useSyncExternalStore } from "react";

/** Tecla que, segurada com um número, abre um dos nove primeiros projetos. */
export type ProjectShortcutKey = "Meta" | "Control" | "Alt";

const STORAGE_KEY = "feito:project-shortcut-key";
const KEYS: readonly ProjectShortcutKey[] = ["Meta", "Control", "Alt"];

export const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** ⌘ só no app desktop do Mac: no navegador, ⌘ + número troca de aba e a página não recebe a tecla. */
export const defaultProjectShortcutKey = (browser: boolean): ProjectShortcutKey => !browser && isMac() ? "Meta" : "Control";

/** Teclas oferecidas neste aparelho; ⌘ só existe no Mac. */
export const projectShortcutKeys = () => isMac() ? KEYS : KEYS.filter((key) => key !== "Meta");

const listeners = new Set<() => void>();
let fallback: ProjectShortcutKey | null = null;

function getSnapshot(): ProjectShortcutKey | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return projectShortcutKeys().find((key) => key === value) ?? null;
  } catch {
    return fallback;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Guarda a escolha só neste aparelho, sem sincronizar. */
export function setProjectShortcutKey(value: ProjectShortcutKey) {
  fallback = value;
  try {
    localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // Sem armazenamento disponível, mantém a escolha durante esta sessão.
  }
  listeners.forEach((listener) => listener());
}

export function useProjectShortcutKey(browser: boolean): ProjectShortcutKey {
  return useSyncExternalStore(subscribe, getSnapshot, () => null) ?? defaultProjectShortcutKey(browser);
}

/** Rótulo curto ao lado do número: os símbolos do Mac, ou ^ e Alt nos demais sistemas. */
export function projectShortcutLabel(key: ProjectShortcutKey) {
  if (key === "Meta") return "⌘";
  if (isMac()) return key === "Control" ? "⌃" : "⌥";
  return key === "Control" ? "^" : "Alt+";
}

const pressed = (event: KeyboardEvent, key: ProjectShortcutKey) =>
  key === "Meta" ? event.metaKey : key === "Control" ? event.ctrlKey : event.altKey;

/** Só a tecla escolhida está segurada, sem Shift nem outro modificador (AltGr chega como Ctrl + Alt). */
export function onlyProjectShortcutKey(event: KeyboardEvent, key: ProjectShortcutKey) {
  return !event.shiftKey && KEYS.every((other) => pressed(event, other) === (other === key));
}

export const projectShortcutKeyHeld = pressed;
