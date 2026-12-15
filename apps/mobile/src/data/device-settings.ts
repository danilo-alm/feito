import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";
import { Appearance } from "react-native";
import { ACCENTS, DARK_THEMES, isHexAccent, LIGHT_THEMES } from "@feito/core/types";
import type { Appearance as ThemeChoice } from "@feito/ui/client/themes";

/**
 * The theme on this device, as `feito:appearance` holds it on the web, and the other choices the web keeps
 * per device (`device-preferences.ts`): the spell checker and the daily summary. The ambience has its own
 * store, in `ambience.ts`.
 */
export type DeviceSettings = Pick<ThemeChoice, "theme" | "lightTheme" | "darkTheme" | "accent"> & {
  spellcheck: boolean;
  dailySummary: boolean;
  /** The hour of the daily summary, 0 to 23. */
  dailySummaryHour: number;
};

export const DEVICE_SETTINGS_KEY = "feito.device-settings";
const DEFAULTS: DeviceSettings = { theme: "system", spellcheck: true, dailySummary: false, dailySummaryHour: 8 };

function read(): DeviceSettings {
  try {
    const saved = JSON.parse(SecureStore.getItem(DEVICE_SETTINGS_KEY) ?? "{}") as Partial<DeviceSettings>;
    return {
      theme: saved.theme === "light" || saved.theme === "dark" ? saved.theme : DEFAULTS.theme,
      lightTheme: LIGHT_THEMES.find((theme) => theme === saved.lightTheme),
      darkTheme: DARK_THEMES.find((theme) => theme === saved.darkTheme),
      accent: isHexAccent(saved.accent) ? saved.accent : ACCENTS.find((accent) => accent === saved.accent),
      spellcheck: saved.spellcheck !== false,
      dailySummary: saved.dailySummary === true,
      dailySummaryHour: Number.isInteger(saved.dailySummaryHour) && saved.dailySummaryHour! >= 0 && saved.dailySummaryHour! < 24
        ? saved.dailySummaryHour! : DEFAULTS.dailySummaryHour,
    };
  } catch {
    return DEFAULTS;
  }
}

let current = read();
const listeners = new Set<() => void>();

const applyTheme = (theme: DeviceSettings["theme"]) => Appearance.setColorScheme(theme === "system" ? "unspecified" : theme);

/** Applies the saved theme before the first screen draws. */
export function applyDeviceSettings() {
  applyTheme(current.theme);
}

export function setDeviceSettings(patch: Partial<DeviceSettings>) {
  current = { ...current, ...patch };
  SecureStore.setItem(DEVICE_SETTINGS_KEY, JSON.stringify(current));
  if (patch.theme) applyTheme(patch.theme);
  listeners.forEach((listener) => listener());
}

export function useDeviceSettings() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => current);
}
