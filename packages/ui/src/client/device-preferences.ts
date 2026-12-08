"use client";

import { useSyncExternalStore } from "react";

function deviceToggle(key: string) {
  const listeners = new Set<() => void>();
  let fallback = false;

  function getSnapshot() {
    try {
      return localStorage.getItem(key) === "true";
    } catch {
      return fallback;
    }
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  }

  function set(value: boolean) {
    fallback = value;
    try {
      localStorage.setItem(key, String(value));
    } catch {
      // Sem armazenamento disponível, mantém a escolha durante esta sessão.
    }
    listeners.forEach((listener) => listener());
  }

  function useValue() {
    return useSyncExternalStore(subscribe, getSnapshot, () => false);
  }

  return { set, useValue };
}

/** Número opcional por dispositivo; `null` volta ao padrão. */
function deviceNumber(key: string) {
  const listeners = new Set<() => void>();
  let fallback: number | null = null;

  function getSnapshot() {
    try {
      const value = Number(localStorage.getItem(key) ?? NaN);
      return Number.isFinite(value) ? value : null;
    } catch {
      return fallback;
    }
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  }

  function set(value: number | null) {
    fallback = value;
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, String(value));
    } catch {
      // Sem armazenamento disponível, mantém a escolha durante esta sessão.
    }
    listeners.forEach((listener) => listener());
  }

  function useValue() {
    return useSyncExternalStore(subscribe, getSnapshot, () => null);
  }

  return { set, useValue };
}

export const { set: setSyncIndicatorHidden, useValue: useSyncIndicatorHidden } = deviceToggle("feito:hide-sync-indicator");
/** Estados em que a sincronização vai bem; com o indicador desligado, a bolinha só volta quando algo dá errado. */
const QUIET_SYNC_STATES = new Set(["current", "syncing", "paused"]);
export const syncIndicatorShown = (state: string, hidden: boolean) => !hidden || !QUIET_SYNC_STATES.has(state);
/** Corretor ortográfico nos campos de título, descrição e comentário; ligado até a pessoa desligar. */
export const { set: setSpellcheckDisabled, useValue: useSpellcheckDisabled } = deviceToggle("feito:spellcheck-off");
export const useSpellcheck = () => !useSpellcheckDisabled();
export const { set: setShowScrollbars, useValue: useShowScrollbars } = deviceToggle("feito:show-scrollbars");
export const { set: setLocalNoticeSeen, useValue: useLocalNoticeSeen } = deviceToggle("feito:local-notice-seen");
export const { set: setFocusTrayAlwaysVisible, useValue: useFocusTrayAlwaysVisible } = deviceToggle("feito:focus-tray-always-visible");
/** Padrão do gráfico de atividade nos projetos que não escolheram no menu de visualização. */
export const { set: setProjectActivityHidden, useValue: useProjectActivityHidden } = deviceToggle("feito:hide-project-activity");
/** Altura das páginas fixas no menu lateral, acima de "Meus projetos". */
export const { set: setSidebarPagesHeight, useValue: useSidebarPagesHeight } = deviceNumber("feito:sidebar-pages-height");
