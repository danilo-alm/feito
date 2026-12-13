import {
  DarkTheme, DefaultTheme, NavigationContainer, NavigationIndependentTree, useNavigation, useNavigationContainerRef, type NavigationState, type Theme,
} from "@react-navigation/native";
import { createNativeStackNavigator, type NativeStackNavigationOptions, type NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useMemo, type ComponentType } from "react";
import type { TaskItem } from "@feito/core/types";
import { isTemporaryTask } from "@feito/ui/client/task-mutations";
import { Text, useColorScheme } from "react-native";
import { useAmbience } from "@feito/ui/client/ambience";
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
import type { Tab } from "./ui/tab-bar";
import { fonts, useColors } from "./ui/theme";

/** Screens each tab can push on top of its own root. */
export type Routes = {
  Root: undefined;
  Project: { id: string; name: string };
  Label: { id: string; name: string };
  Task: { id: string; title: string };
  Completed: undefined;
  Settings: undefined;
};

/** The pages inside the Ajustes sheet: the list of sections and each section. */
export type SettingsRoutes = {
  Index: undefined;
  Section: { section: SettingsSection };
};

/** The pages of Ajustes, as the web's settings sections. */
export type SettingsSection = "geral" | "aparencia" | "ambiente" | "perfil";

const SECTION_TITLES: Record<SettingsSection, string> = { geral: "Geral", aparencia: "Aparência", ambiente: "Ambiente", perfil: "Você" };

export type StackNavigation = NativeStackNavigationProp<Routes>;
export const useStack = () => useNavigation<StackNavigation>();
export const useSettingsStack = () => useNavigation<NativeStackNavigationProp<SettingsRoutes>>();

/** Opens a task's detail in the system sheet. Tasks still being created have no detail yet. */
export function useOpenTask() {
  const stack = useStack();
  return useCallback((task: Pick<TaskItem, "id" | "title">) => {
    if (!isTemporaryTask(task.id)) stack.navigate("Task", { id: task.id, title: task.title });
  }, [stack]);
}

const Stack = createNativeStackNavigator<Routes>();
const SettingsStack = createNativeStackNavigator<SettingsRoutes>();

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

function useTitleFont() {
  return useAmbience().titleFont === "cozy" ? fonts.title : fonts.semibold;
}

/** The system navigation bar of the app's stacks: large titles in Literata over the page's background. */
function useHeaderOptions(): NativeStackNavigationOptions {
  const colors = useColors();
  const titleFont = useTitleFont();
  return {
    headerLargeTitle: true,
    headerTransparent: true,
    headerLargeTitleShadowVisible: false,
    headerShadowVisible: false,
    headerTintColor: colors.accentText,
    headerLargeTitleStyle: { fontFamily: titleFont, color: colors.text },
    headerTitleStyle: { fontFamily: fonts.semibold, color: colors.text },
    headerBackButtonDisplayMode: "minimal",
    contentStyle: { backgroundColor: colors.bg },
  };
}

/**
 * The title of a stack's root screen, which has no back button: it sits in the bar itself, on the left,
 * so no empty bar stands over a large title. The screens opened on top keep the large title below the
 * bar, which holds their back button and menus.
 */
function useTitleInBar() {
  const colors = useColors();
  const titleFont = useTitleFont();
  return (title: string): NativeStackNavigationOptions => ({
    title,
    headerLargeTitle: false,
    headerTitle: "",
    headerLeftBackgroundVisible: false,
    headerLeft: () => (
      <Text numberOfLines={1} accessibilityRole="header" style={{ fontFamily: titleFont, fontSize: 30, color: colors.text, maxWidth: 240 }}>
        {title}
      </Text>
    ),
  });
}

/**
 * Ajustes, in a sheet over the whole screen (tab bar and add button included), closed by dragging it
 * down by its grabber. The sections open inside it, with the back button to the list.
 */
function SettingsSheet() {
  const t = useT();
  const colors = useColors();
  const header = useHeaderOptions();
  const titleFont = useTitleFont();
  return (
    <SettingsStack.Navigator screenOptions={header}>
      {/* In the sheet the title sits centered in the bar, under the grabber, with nothing beside it. */}
      <SettingsStack.Screen name="Index" component={SettingsScreen} options={{
        title: t("Ajustes"),
        headerLargeTitle: false,
        headerTitle: () => (
          <Text numberOfLines={1} accessibilityRole="header" style={{ fontFamily: titleFont, fontSize: 30, color: colors.text }}>
            {t("Ajustes")}
          </Text>
        ),
      }} />
      <SettingsStack.Screen name="Section" component={SettingsScreen} options={({ route }) => ({
        title: t(SECTION_TITLES[route.params.section]),
        // A section's title sits in the bar, beside the back button, rather than as a large title below it.
        headerLargeTitle: false,
      })} />
    </SettingsStack.Navigator>
  );
}

/**
 * The navigation stack of one tab: the tab's screen at the root and the screens it opens on top,
 * with the system navigation bar (large titles, back swipe) and system sheets for the task detail.
 * Each tab keeps its own history, as tabs do on iOS.
 */
export function TabStack({ tab, onScreenChange }: {
  tab: Tab; onScreenChange: (tab: Tab, screen: keyof Routes) => void;
}) {
  const t = useT();
  const colors = useColors();
  const theme = useNavigationTheme();
  const root = ROOTS[tab];
  const header = useHeaderOptions();
  const inBar = useTitleInBar();
  const navigation = useNavigationContainerRef<Routes>();
  const reportScreen = (state: NavigationState | undefined) => {
    const top = state?.routes[state.index];
    const underlying = top?.name === "Task" ? state?.routes[state.index - 1] : top;
    onScreenChange(tab, (underlying?.name ?? "Root") as keyof Routes);
  };
  return (
    <NavigationIndependentTree>
      <NavigationContainer theme={theme} ref={navigation}
        onReady={() => reportScreen(navigation.getRootState())} onStateChange={reportScreen}>
        <Stack.Navigator screenOptions={header}>
          <Stack.Screen name="Root" component={root.component} options={inBar(t(root.title))} />
          <Stack.Screen name="Project" component={ProjectScreen} options={({ route }) => ({ title: route.params.name })} />
          <Stack.Screen name="Label" component={LabelScreen} options={({ route }) => ({ title: route.params.name })} />
          <Stack.Screen name="Completed" component={CompletedScreen} options={{ title: t("Concluídas") }} />
          <Stack.Screen name="Settings" component={SettingsSheet} options={{
            presentation: "formSheet",
            sheetAllowedDetents: [1],
            sheetGrabberVisible: true,
            headerShown: false,
          }} />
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
