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

/** Corretor ortográfico nos campos de título, descrição e comentário; ligado até a pessoa desligar. */
export const { set: setSpellcheckDisabled, useValue: useSpellcheckDisabled } = deviceToggle("feito:spellcheck-off");
export const useSpellcheck = () => !useSpellcheckDisabled();
export const { set: setShowScrollbars, useValue: useShowScrollbars } = deviceToggle("feito:show-scrollbars");
export const { set: setLocalNoticeSeen, useValue: useLocalNoticeSeen } = deviceToggle("feito:local-notice-seen");
export const { set: setFocusTrayAlwaysVisible, useValue: useFocusTrayAlwaysVisible } = deviceToggle("feito:focus-tray-always-visible");
/** Altura das páginas fixas no menu lateral, acima de "Meus projetos". */
export const { set: setSidebarPagesHeight, useValue: useSidebarPagesHeight } = deviceNumber("feito:sidebar-pages-height");
/** Resumo do dia em uma notificação do sistema, desligado até a pessoa ligar e permitir. */
export const { set: setDailySummaryEnabled, useValue: useDailySummaryEnabled } = deviceToggle("feito:daily-summary");
/** Hora cheia do resumo do dia, no relógio do aparelho; `null` volta ao padrão. */
export const { set: setDailySummaryHour, useValue: useDailySummaryHourSetting } = deviceNumber("feito:daily-summary-hour");
export const DAILY_SUMMARY_DEFAULT_HOUR = 9;
export const useDailySummaryHour = () => {
  const hour = useDailySummaryHourSetting();
  return hour !== null && Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : DAILY_SUMMARY_DEFAULT_HOUR;
};
