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

export const { set: setSyncIndicatorHidden, useValue: useSyncIndicatorHidden } = deviceToggle("feito:hide-sync-indicator");
export const { set: setShowScrollbars, useValue: useShowScrollbars } = deviceToggle("feito:show-scrollbars");
export const { set: setLocalNoticeSeen, useValue: useLocalNoticeSeen } = deviceToggle("feito:local-notice-seen");
export const { set: setFocusTrayAlwaysVisible, useValue: useFocusTrayAlwaysVisible } = deviceToggle("feito:focus-tray-always-visible");
