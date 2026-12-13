import { Host, type HostProps } from "@expo/ui/swift-ui";
import { environment } from "@expo/ui/swift-ui/modifiers";
import { useSyncExternalStore } from "react";
import { useColorScheme } from "react-native";
import { getLocale, serverLocale, subscribeLocale } from "@feito/ui/client/locale";
import { useColors } from "./theme";

/**
 * A host for system (SwiftUI) controls that speak the app's language, in its accent color and color
 * scheme, rather than the device's defaults.
 */
export function NativeHost({ modifiers = [], ...props }: HostProps) {
  const colors = useColors();
  const scheme = useColorScheme() === "dark" ? "dark" : "light";
  const locale = useSyncExternalStore(subscribeLocale, getLocale, serverLocale);
  return <Host seedColor={colors.accentText} colorScheme={scheme} {...props}
    modifiers={[environment("locale", locale.replace("-", "_")), ...modifiers]} />;
}
