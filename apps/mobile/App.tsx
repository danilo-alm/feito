import { Literata_400Regular, Literata_600SemiBold } from "@expo-google-fonts/literata";
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from "@expo-google-fonts/inter";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./src/ui/text";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { errorMessage } from "@feito/ui/client/api";
import { applyDeviceSettings } from "./src/data/device-settings";
import { startWorkspace, workspace } from "./src/data/workspace";

applyDeviceSettings();
import { Shell } from "./src/shell";
import { BringLocalHost } from "./src/ui/bring-local";
import { useT } from "./src/ui/i18n";
import { fonts, useColors } from "./src/ui/theme";

export default function App() {
  const [loaded] = useFonts({
    Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Literata_400Regular, Literata_600SemiBold,
    // Made from the web's own files by `scripts/opendyslexic.mjs`.
    OpenDyslexic_400Regular: require("./assets/fonts/OpenDyslexic-Regular.otf"),
    OpenDyslexic_700Bold: require("./assets/fonts/OpenDyslexic-Bold.otf"),
  });
  const { epoch } = useSyncExternalStore(workspace.subscribe, workspace.getStatus);
  const [state, setState] = useState<"starting" | "ready" | "failed">("starting");
  const [failure, setFailure] = useState("");
  const start = useCallback(() => {
    setState("starting");
    startWorkspace().then(() => setState("ready"), (error: unknown) => { setFailure(errorMessage(error)); setState("failed"); });
  }, []);
  useEffect(start, [start]);

  return (
    <GestureHandlerRootView style={styles.root}>
    <SafeAreaProvider>
      <StatusBar style="auto" />
      {!loaded || state === "starting" ? <Splash />
        : state === "failed" ? <Failure onRetry={start} detail={failure} />
        : <Shell key={epoch} fallback={(retry, detail) => detail ? <Failure onRetry={retry} detail={detail} /> : <Splash />} />}
      {state === "ready" && <BringLocalHost />}
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Splash() {
  const colors = useColors();
  return <View style={[styles.center, { backgroundColor: colors.bg }]}><ActivityIndicator color={colors.text2} /></View>;
}

function Failure({ onRetry, detail }: { onRetry: () => void; detail?: string }) {
  const colors = useColors();
  const t = useT();
  return (
    <View style={[styles.center, { backgroundColor: colors.bg, gap: 16 }]}>
      <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: colors.text }} accessibilityRole="alert">
        {t("Não foi possível carregar o Feito.")}
      </Text>
      {!!detail && <Text style={{ fontFamily: fonts.text, fontSize: 14, color: colors.text2, paddingHorizontal: 24, textAlign: "center" }}>{detail}</Text>}
      <Pressable onPress={onRetry} style={[styles.button, { borderColor: colors.lineStrong }]} accessibilityRole="button">
        <Text style={{ fontFamily: fonts.semibold, color: colors.text }}>{t("Tentar de novo")}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  button: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10 },
});
