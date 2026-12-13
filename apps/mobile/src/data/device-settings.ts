import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";
import { Appearance } from "react-native";

/**
 * Choices that stay on this device, as the web keeps the theme and the ambience in the browser:
 * the theme and the greeting on Today.
 */
export type DeviceSettings = {
  theme: "system" | "light" | "dark";
  greeting: boolean;
};

const KEY = "feito.device-settings";
const DEFAULTS: DeviceSettings = { theme: "system", greeting: true };

function read(): DeviceSettings {
  try {
    const saved = JSON.parse(SecureStore.getItem(KEY) ?? "{}") as Partial<DeviceSettings>;
    return {
      theme: saved.theme === "light" || saved.theme === "dark" ? saved.theme : DEFAULTS.theme,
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
