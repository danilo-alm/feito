import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";

/**
 * The sidebar of the wide layout as this device last left it: its width and whether it is folded away,
 * as `feito:sidebar-width` and `feito:sidebar` keep them on the web.
 */
export type SidebarState = { width: number; collapsed: boolean };

const KEY = "feito.sidebar";
/** About as wide as "Adicionar tarefa", so on a phone the page keeps most of the screen. */
export const SIDEBAR_DEFAULT_WIDTH = 200;
/** Narrow enough for the phone, wide enough for the names and counts; the most is the desktop's (`useSidebarResize`). */
export const SIDEBAR_MIN_WIDTH = 180;
export const SIDEBAR_MAX_WIDTH = 440;

function read(): SidebarState {
  try {
    const saved = JSON.parse(SecureStore.getItem(KEY) ?? "{}") as Partial<SidebarState>;
    const width = typeof saved.width === "number" && Number.isFinite(saved.width) ? saved.width : SIDEBAR_DEFAULT_WIDTH;
    return { width: clampWidth(width), collapsed: saved.collapsed === true };
  } catch {
    return { width: SIDEBAR_DEFAULT_WIDTH, collapsed: false };
  }
}

export const clampWidth = (width: number) => Math.round(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width)));

let current = read();
const listeners = new Set<() => void>();

export function setSidebarState(patch: Partial<SidebarState>) {
  current = { ...current, ...patch, width: clampWidth(patch.width ?? current.width) };
  try {
    SecureStore.setItem(KEY, JSON.stringify(current));
  } catch {
    // Without storage the choice lasts until the app closes.
  }
  listeners.forEach((listener) => listener());
}

export function useSidebarState() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, () => current);
}
