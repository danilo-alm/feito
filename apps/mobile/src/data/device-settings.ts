import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";
import { Appearance } from "react-native";
import { ACCENTS, DARK_THEMES, isHexAccent, LIGHT_THEMES } from "@feito/core/types";
import type { Appearance as ThemeChoice } from "@feito/ui/client/themes";

/**
 * Choices that stay on this device, as the web keeps the theme and the ambience in the browser:
 * the theme, as `feito:appearance` holds it on the web, and the greeting on Today.
 */
export type DeviceSettings = Pick<ThemeChoice, "theme" | "lightTheme" | "darkTheme" | "accent"> & {
  greeting: boolean;
};

const KEY = "feito.device-settings";
const DEFAULTS: DeviceSettings = { theme: "system", greeting: true };

function read(): DeviceSettings {
  try {
    const saved = JSON.parse(SecureStore.getItem(KEY) ?? "{}") as Partial<DeviceSettings>;
    return {
      theme: saved.theme === "light" || saved.theme === "dark" ? saved.theme : DEFAULTS.theme,
      lightTheme: LIGHT_THEMES.find((theme) => theme === saved.lightTheme),
      darkTheme: DARK_THEMES.find((theme) => theme === saved.darkTheme),
      accent: isHexAccent(saved.accent) ? saved.accent : ACCENTS.find((accent) => accent === saved.accent),
      greeting: typeof saved.greeting === "boolean" ? saved.greeting : DEFAULTS.greeting,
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
  SecureStore.setItem(KEY, JSON.stringify(current));
  if (patch.theme) applyTheme(patch.theme);
  listeners.forEach((listener) => listener());
}

export function useDeviceSettings() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => current);
}
