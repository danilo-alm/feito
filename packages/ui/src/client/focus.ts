"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { applyFocusCommand, type FocusCommand } from "@feito/core/domain/focus";
import type { FocusSession, FocusSessionView } from "@feito/core/types";
import { defaultFocusSettings, focusSettings, type EditFocusInput, type FocusSettings, type StartFocusInput } from "@feito/core/validation/focus";
import { api, ApiFailure } from "./api";
import { beginProjection, invalidate, setQueryData } from "./store";

const SETTINGS_KEY = "feito.focus-settings";
const settingsListeners = new Set<() => void>();

/** Lengths last used on this device. Settings that no longer pass the contract fall back to the defaults. */
export function getSavedFocusSettings(): FocusSettings {
  try {
    const parsed = focusSettings.safeParse(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null"));
    if (parsed.success) return parsed.data;
  } catch {
    // Without storage, each dialog starts from the defaults.
  }
  return defaultFocusSettings;
}

export function saveFocusSettings(settings: FocusSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // The session starts all the same; only the memory of the lengths is lost.
    return;
  }
  settingsListeners.forEach((listener) => listener());
}

function subscribeToFocusSettings(listener: () => void) {
  settingsListeners.add(listener);
  return () => { settingsListeners.delete(listener); };
}

export function useSavedFocusMinutes() {
  return useSyncExternalStore(subscribeToFocusSettings, () => getSavedFocusSettings().focusMinutes,
    () => defaultFocusSettings.focusMinutes);
}

/** Key of the running session. Every focus read starts with `focus:`. */
export const currentFocusKey = "focus:current";
export const isFocusKey = (key: string) => key.startsWith("focus:");

export type FocusAlert = { title: string; body: string };
type AlertConfig = {
  /** Shows a system notification. Returns false when the system does not allow one. */
  notify: (alert: FocusAlert) => Promise<boolean>;
  /** Asks to show notifications, on a click of the person. */
  requestPermission: () => Promise<void>;
};

const webAlerts: AlertConfig = {
  notify: async ({ title, body }) => {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
    new Notification(title, { body, tag: "feito-focus" });
    return true;
  },
  requestPermission: async () => {
    if (typeof Notification !== "undefined" && Notification.permission === "default") await Notification.requestPermission();
  },
};

let alerts: AlertConfig = webAlerts;

/** The desktop app sends notifications through the system instead of the web API. */
export function configureFocusAlerts(next: AlertConfig) {
  alerts = next;
}

export const notifyFocus = (alert: FocusAlert) => alerts.notify(alert).catch(() => false);
export const requestFocusAlerts = () => alerts.requestPermission().catch(() => undefined);

/** A short two-note chime, made on the spot so the app ships no audio file. */
export function playFocusChime() {
  const AudioContext = globalThis.AudioContext ?? (globalThis as { webkitAudioContext?: typeof globalThis.AudioContext }).webkitAudioContext;
  if (!AudioContext) return;
  try {
    const context = new AudioContext();
    const start = context.currentTime;
    for (const [index, frequency] of [784, 1047].entries()) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const at = start + index * 0.22;
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.6);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.65);
    }
    window.setTimeout(() => void context.close(), 1200);
  } catch {
    // Without audio the notification and the screen still tell the phase ended.
  }
}

/** Steps of 5 minutes from 5 up, of 1 below it, landing on multiples of 5. */
export function stepMinutes(value: number, direction: 1 | -1, max: number) {
  const next = direction > 0
    ? value >= 5 ? value + 5 - (value % 5) : value + 1
    : value > 5 ? value - (value % 5 || 5) : value - 1;
  return Math.min(max, Math.max(1, next));
}

/** Current time, updated every `interval` milliseconds while mounted. */
export function useNow(interval = 1000, enabled = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), interval);
    return () => window.clearInterval(timer);
  }, [interval, enabled]);
  return now;
}

const refreshFocus = () => invalidate(isFocusKey);

function withSession(view: FocusSessionView | undefined, session: FocusSession): FocusSessionView | undefined {
  if (!view?.session || view.session.id !== session.id) return view;
  return { ...view, session: session.endedAt ? null : session };
}

export async function startFocus(input: StartFocusInput) {
  void requestFocusAlerts();
  try {
    return await api.focus.start(input);
  } finally {
    void refreshFocus();
  }
}

/**
 * Applies the command to the timer on screen right away and confirms it with the stored session.
 * A command another device made obsolete reloads the session instead of showing an error.
 */
export async function commandFocus(session: FocusSession, command: FocusCommand, { startPaused = false } = {}) {
  const segment = session.segments.length - 1;
  const predicted = applyFocusCommand(session, command, segment, new Date().toISOString(), startPaused);
  const projection = beginProjection((data) => {
    const view = data.get(currentFocusKey) as FocusSessionView | undefined;
    if (predicted) data.set(currentFocusKey, withSession(view, { ...session, ...predicted }));
  });
  try {
    const saved = await api.focus.command(session.id, command, command === "end" ? undefined : segment, startPaused);
    setQueryData<FocusSessionView>(currentFocusKey, (view) => withSession(view, saved));
    projection.finish();
    if (saved.endedAt) void refreshFocus();
    return saved;
  } catch (error) {
    projection.finish();
    void refreshFocus();
    if (error instanceof ApiFailure && error.code === "FOCUS_STATE_CHANGED") return undefined;
    throw error;
  }
}

export async function editFocus(id: string, input: EditFocusInput) {
  try {
    return await api.focus.edit(id, input);
  } finally {
    void refreshFocus();
  }
}

export async function removeFocus(id: string, revision: number) {
  try {
    await api.focus.remove(id, revision);
  } finally {
    void refreshFocus();
  }
}
