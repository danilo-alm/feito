import * as Haptics from "expo-haptics";
import { Button, Image } from "@expo/ui/swift-ui";
import { accessibilityLabel, buttonBorderShape, buttonStyle, controlSize, frame, tint } from "@expo/ui/swift-ui/modifiers";
import { useRef, useSyncExternalStore, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Tabs, type TabsScreenIconIOS } from "react-native-screens";
import { useT } from "./i18n";
import { NativeHost } from "./native-host";
import { useColors } from "./theme";

export type Tab = "inbox" | "today" | "upcoming" | "browse";

const symbol = (name: string): TabsScreenIconIOS => ({ type: "sfSymbol", name });

const TABS = [
  { id: "inbox", label: "Entrada", icon: symbol("tray"), selected: symbol("tray.fill") },
  { id: "today", label: "Hoje", icon: symbol("calendar"), selected: symbol("calendar") },
  { id: "upcoming", label: "Em breve", icon: symbol("calendar.badge.clock"), selected: symbol("calendar.badge.clock") },
  { id: "browse", label: "Navegar", icon: symbol("square.grid.2x2"), selected: symbol("square.grid.2x2.fill") },
] as const;

type Props = {
  tab: Tab;
  onTab: (tab: Tab) => void;
  /** The screen of each tab. */
  children: (tab: Tab) => ReactNode;
};

/**
 * The system tab bar (`UITabBarController`), which iOS 26+ draws in Liquid Glass.
 * It takes the whole width; the add button floats above it (see `AddButton`).
 */
export function TabBar({ tab, onTab, children }: Props) {
  const colors = useColors();
  const t = useT();
  const provenance = useRef(0);

  return (
    <Tabs.Host
      navStateRequest={{ selectedScreenKey: tab, baseProvenance: provenance.current }}
      nativeContainerStyle={{ backgroundColor: colors.bg }}
      ios={{ tabBarTintColor: colors.accent, tabBarMinimizeBehavior: "onScrollDown" }}
      onTabSelected={({ nativeEvent }) => {
        provenance.current = nativeEvent.provenance;
        if (nativeEvent.isRepeated || nativeEvent.actionOrigin !== "user") return;
        void Haptics.selectionAsync();
        onTab(nativeEvent.selectedScreenKey as Tab);
      }}
      onTabSelectionRejected={({ nativeEvent }) => { provenance.current = nativeEvent.provenance; }}
      onTabSelectionPrevented={({ nativeEvent }) => { provenance.current = nativeEvent.provenance; }}>
      {TABS.map(({ id, label, icon, selected }) => (
        <Tabs.Screen key={id} screenKey={id} title={t(label)} style={{ backgroundColor: colors.bg }}
          ios={{ icon, selectedIcon: selected }}>
          {children(id)}
        </Tabs.Screen>
      ))}
    </Tabs.Host>
  );
}

// The screen on top of each tab's stack, so the add button can leave the screens it has nothing to do with.
const topRoutes = new Map<Tab, string>();
const routeListeners = new Set<() => void>();

export function setTopRoute(tab: Tab, route: string) {
  if (topRoutes.get(tab) === route) return;
  topRoutes.set(tab, route);
  routeListeners.forEach((listener) => listener());
}

export function useTopRoute(tab: Tab) {
  return useSyncExternalStore((listener) => {
    routeListeners.add(listener);
    return () => routeListeners.delete(listener);
  }, () => topRoutes.get(tab));
}

/** The system's prominent glass button that opens the task sheet, in the bottom right corner above the tab bar. */
export function AddButton({ onPress }: { onPress: () => void }) {
  const colors = useColors();
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={[styles.add, { bottom: insets.bottom + 64 }]}>
      <NativeHost matchContents>
        <Button onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onPress(); }}
          modifiers={[buttonStyle("glassProminent"), buttonBorderShape("circle"), controlSize("extraLarge"), tint(colors.accent),
            accessibilityLabel(t("Adicionar tarefa"))]}>
          <Image systemName="plus" size={22} color={colors.onAccent} modifiers={[frame({ width: 28, height: 28 })]} />
        </Button>
      </NativeHost>
    </View>
  );
}

const styles = StyleSheet.create({
  add: { position: "absolute", right: 20 },
});
