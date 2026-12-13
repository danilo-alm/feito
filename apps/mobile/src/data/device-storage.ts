import * as SecureStore from "expo-secure-store";
import { configureDeviceStorage } from "@feito/ui/client/device-storage";

// The choices that belong to this device (the ambience) live in the keychain, under the web's keys.
// SecureStore keys take no ":", so `feito:ambience` is kept as `feito.ambience`.
const keyOf = (key: string) => key.replaceAll(":", ".");

configureDeviceStorage({
  getItem: (key) => SecureStore.getItem(keyOf(key)),
  setItem: (key, value) => SecureStore.setItem(keyOf(key), value),
});
