import * as SecureStore from "expo-secure-store";

// The account keeps language, time zone, name and avatar; this device keeps that the person went through
// the introduction, as the web keeps `feito:onboarded` with the appearance, the mascot and the wallpaper.
const KEY = "feito.onboarded";

export function deviceOnboarded() {
  try {
    return SecureStore.getItem(KEY) === "1";
  } catch {
    // Without storage, it does not insist on every launch.
    return true;
  }
}

export function markDeviceOnboarded() {
  try {
    SecureStore.setItem(KEY, "1");
  } catch {
    // No storage available.
  }
}
