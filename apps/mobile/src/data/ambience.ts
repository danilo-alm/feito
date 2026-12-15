import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";
import { parseAmbience, type Ambience, type AmbienceFace } from "@feito/ui/client/ambience";
import { DEVICE_SETTINGS_KEY } from "./device-settings";

/**
 * Ajustes › Ambiente neste aparelho, no mesmo formato que o web guarda em `feito:ambience`: as opções da cara ativa
 * na raiz e as da outra cara em `alternate`, para que trocar de cara devolva as escolhas de cada uma.
 */
const KEY = "feito.ambience";

function write(selection: ReturnType<typeof parseAmbience>) {
  try {
    SecureStore.setItem(KEY, JSON.stringify({ ...selection.active, alternate: selection.alternate }));
  } catch {
    // Match the web: the choice is still available for this session.
  }
}

function read() {
  try {
    const saved = SecureStore.getItem(KEY);
    if (saved !== null) return parseAmbience(saved);

    // Move the greeting that earlier iOS builds kept with the appearance settings.
    const appearance = JSON.parse(SecureStore.getItem(DEVICE_SETTINGS_KEY) ?? "null");
    if (typeof appearance?.greeting === "boolean") {
      const migrated = parseAmbience(JSON.stringify({ greeting: appearance.greeting }));
      write(migrated);
      return migrated;
    }
  } catch {
    // Unreadable settings use the shared defaults.
  }
  return parseAmbience(null);
}

let current = read();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function save(next: typeof current) {
  current = next;
  write(next);
  listeners.forEach((listener) => listener());
}

export const getAmbience = () => current.active;

export function setAmbience(patch: Partial<Omit<Ambience, "face">>) {
  save({ ...current, active: { ...current.active, ...patch } });
}

export function setAmbienceFace(face: AmbienceFace) {
  if (current.active.face !== face) save({ active: current.alternate, alternate: current.active });
}

export function useAmbience() {
  return useSyncExternalStore(subscribe, getAmbience);
}
