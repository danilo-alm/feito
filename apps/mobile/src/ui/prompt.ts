import { Alert } from "react-native";
import { getLocale, translate } from "@feito/ui/client/locale";

const cancel = () => translate("Cancelar", undefined, getLocale());

/** Asks for a line of text with the system alert. Resolves with the trimmed text, or null when cancelled or empty. */
export function prompt(title: string, confirmLabel: string, initial = "", message?: string) {
  return new Promise<string | null>((resolve) => {
    Alert.prompt(title, message, [
      { text: cancel(), style: "cancel", onPress: () => resolve(null) },
      { text: confirmLabel, isPreferred: true, onPress: (value?: string) => resolve(value?.trim() || null) },
    ], "plain-text", initial);
  });
}

/** Asks with a system alert and resolves with the answer. */
export function confirm(title: string, message: string | undefined, action: string, destructive = false) {
  return new Promise<boolean>((resolve) => {
    Alert.alert(title, message, [
      { text: cancel(), style: "cancel", onPress: () => resolve(false) },
      { text: action, style: destructive ? "destructive" : "default", onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}
