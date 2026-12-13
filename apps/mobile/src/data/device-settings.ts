import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";
import { Appearance } from "react-native";
import { parseAppearance, type Appearance as ThemeChoice } from "@feito/ui/client/themes";

/**
 * The theme on this device, as `feito:appearance` holds it on the web, read with the web's `parseAppearance`.
 * The ambience lives in the shared store (`@feito/ui/client/ambience`).
 */
export type DeviceSettings = Pick<ThemeChoice, "theme" | "lightTheme" | "darkTheme" | "accent">;

const DEVICE_SETTINGS_KEY = "feito.device-settings";

function read(): DeviceSettings {
  let saved: string | null = null;
  try {
    saved = SecureStore.getItem(DEVICE_SETTINGS_KEY);
  } catch {
    // Unreadable keychain: follow the system.
  }
  const { theme, lightTheme, darkTheme, accent } = parseAppearance(saved);
  return { theme, lightTheme, darkTheme, accent };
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
