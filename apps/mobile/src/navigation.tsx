import {
  DarkTheme, DefaultTheme, NavigationContainer, NavigationIndependentTree, useNavigation, type Theme,
} from "@react-navigation/native";
import { createNativeStackNavigator, type NativeStackNavigationOptions, type NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useMemo, type ComponentType } from "react";
import type { TaskItem } from "@feito/core/types";
import { isTemporaryTask } from "@feito/ui/client/task-mutations";
import { Text, useColorScheme } from "react-native";
import { BrowseScreen } from "./screens/browse";
import { CompletedScreen } from "./screens/completed";
import { InboxScreen } from "./screens/inbox";
import { LabelScreen } from "./screens/label";
import { ProjectScreen } from "./screens/project";
import { SettingsScreen } from "./screens/settings";
import { TaskScreen } from "./screens/task";
import { TodayScreen } from "./screens/today";
import { UpcomingScreen } from "./screens/upcoming";
import { useT } from "./ui/i18n";
import { setTopRoute, type Tab } from "./ui/tab-bar";
import { fonts, useColors } from "./ui/theme";

/** Screens each tab can push on top of its own root. */
export type Routes = {
  Root: undefined;
  Project: { id: string; name: string };
  Label: { id: string; name: string };
  Task: { id: string; title: string };
  Completed: undefined;
  Settings: { section?: SettingsSection } | undefined;
};

/** The pages of Ajustes, as the web's settings sections. */
export type SettingsSection = "geral" | "aparencia" | "ambiente" | "perfil";

const SECTION_TITLES: Record<SettingsSection, string> = { geral: "Geral", aparencia: "Aparência", ambiente: "Ambiente", perfil: "Você" };

export type StackNavigation = NativeStackNavigationProp<Routes>;
export const useStack = () => useNavigation<StackNavigation>();

/** Opens a task's detail in the system sheet. Tasks still being created have no detail yet. */
export function useOpenTask() {
  const stack = useStack();
  return useCallback((task: Pick<TaskItem, "id" | "title">) => {
    if (!isTemporaryTask(task.id)) stack.navigate("Task", { id: task.id, title: task.title });
  }, [stack]);
}

const Stack = createNativeStackNavigator<Routes>();

const ROOTS: Record<Tab, { title: string; component: ComponentType }> = {
  inbox: { title: "Entrada", component: InboxScreen },
  today: { title: "Hoje", component: TodayScreen },
  upcoming: { title: "Em breve", component: UpcomingScreen },
  browse: { title: "Navegar", component: BrowseScreen },
};

function useNavigationTheme(): Theme {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  return useMemo(() => {
    const base = dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: { ...base.colors, primary: colors.accent, background: colors.bg, card: colors.bg, text: colors.text, border: colors.line },
      fonts: {
        regular: { fontFamily: fonts.text, fontWeight: "400" }, medium: { fontFamily: fonts.medium, fontWeight: "500" },
        bold: { fontFamily: fonts.semibold, fontWeight: "600" }, heavy: { fontFamily: fonts.bold, fontWeight: "700" },
      },
    };
  }, [colors, dark]);
}

/**
 * The navigation stack of one tab: the tab's screen at the root and the screens it opens on top,
 * with the system navigation bar (large titles, back swipe) and system sheets for the task detail.
 * Each tab keeps its own history, as tabs do on iOS.
 */
export function TabStack({ tab }: { tab: Tab }) {
  const t = useT();
  const colors = useColors();
  const theme = useNavigationTheme();
  const root = ROOTS[tab];
  const header: NativeStackNavigationOptions = {
    headerLargeTitle: true,
    headerTransparent: true,
    headerLargeTitleShadowVisible: false,
    headerShadowVisible: false,
    headerTintColor: colors.accentText,
    headerLargeTitleStyle: { fontFamily: fonts.title, color: colors.text },
    headerTitleStyle: { fontFamily: fonts.semibold, color: colors.text },
    headerBackButtonDisplayMode: "minimal",
    contentStyle: { backgroundColor: colors.bg },
  };
  // The tab roots have few buttons, so their title sits in the bar itself, on the left; the screens
  // opened on top keep the large title below the bar, which holds their back button and menus.
  const inBar = (title: string): NativeStackNavigationOptions => ({
    title,
    headerLargeTitle: false,
    headerTitle: "",
    headerLeftBackgroundVisible: false,
    headerLeft: () => (
      <Text numberOfLines={1} accessibilityRole="header" style={{ fontFamily: fonts.title, fontSize: 30, color: colors.text, maxWidth: 240 }}>
        {title}
      </Text>
    ),
  });
  return (
    <NavigationIndependentTree>
      <NavigationContainer theme={theme}
        onStateChange={(state) => { if (state) setTopRoute(tab, state.routes[state.index]!.name); }}>
        <Stack.Navigator screenOptions={header}>
          <Stack.Screen name="Root" component={root.component} options={inBar(t(root.title))} />
          <Stack.Screen name="Project" component={ProjectScreen} options={({ route }) => ({ title: route.params.name })} />
          <Stack.Screen name="Label" component={LabelScreen} options={({ route }) => ({ title: route.params.name })} />
          <Stack.Screen name="Completed" component={CompletedScreen} options={{ title: t("Concluídas") }} />
          <Stack.Screen name="Settings" component={SettingsScreen} options={({ route }) => ({
            title: t(route.params?.section ? SECTION_TITLES[route.params.section] : "Ajustes"),
            // A section's title sits in the bar, beside the back button, rather than as a large title below it.
            headerLargeTitle: !route.params?.section,
          })} />
          <Stack.Screen name="Task" component={TaskScreen} options={{
            // The screen draws its own sheet, as the web does: see `DetailSheet`.
            presentation: "transparentModal",
            animation: "none",
            headerShown: false,
            contentStyle: { backgroundColor: "transparent" },
          }} />
        </Stack.Navigator>
      </NavigationContainer>
    </NavigationIndependentTree>
  );
}
