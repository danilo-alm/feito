import {
  DarkTheme, DefaultTheme, NavigationContainer, NavigationIndependentTree, useNavigation, type InitialState, type NavigationContainerRefWithCurrent, type NavigationState, type Theme,
} from "@react-navigation/native";
import { createNativeStackNavigator, type NativeStackNavigationOptions, type NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useMemo, useSyncExternalStore, type ComponentType } from "react";
import { Pressable, StyleSheet, useColorScheme, View } from "react-native";
import { pendingLabel } from "@feito/ui/client/queue-labels";
import { Text, useFontFamily } from "./ui/text";
import { useAmbience } from "./data/ambience";
import { BrowseScreen } from "./screens/browse";
import { CompletedScreen } from "./screens/completed";
import { FocusScreen, FocusSessionScreen } from "./screens/focus";
import { InboxScreen } from "./screens/inbox";
import { LabelScreen } from "./screens/label";
import { ProjectScreen } from "./screens/project";
import { SearchScreen } from "./screens/search";
import { SettingsScreen } from "./screens/settings";
import { ConnectScreen, ServerScreen } from "./ui/space-settings";
import { serverHost } from "@feito/ui/client/server-address";
import { TaskScreen } from "./screens/task";
import { TodayScreen } from "./screens/today";
import { UpcomingScreen } from "./screens/upcoming";
import { setSidebarState } from "./data/sidebar-state";
import { workspace } from "./data/workspace";
import { SYNC_LABELS, syncNeedsAttention } from "./ui/sync-queue";
import type { Routes, SettingsRoutes, SettingsSection } from "./routes";
import { GlassIconButton } from "./ui/glass";
import { useT } from "./ui/i18n";
import type { Tab } from "./ui/tab-bar";
import { fonts, useColors } from "./ui/theme";

const SECTION_TITLES: Record<SettingsSection, string> = {
  perfil: "Você", geral: "Geral", aparencia: "Aparência", "tema-claro": "Quando claro", "tema-escuro": "Quando escuro", tema: "Tema",
  ambiente: "Ambiente", arquivados: "Projetos arquivados", dados: "Backup e importação", armazenamento: "Armazenamento",
  assistentes: "Assistentes", sincronizacao: "Alterações pendentes", licencas: "Licenças de terceiros",
  espacos: "Espaços de trabalho",
};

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
  const { titleFont } = useAmbience();
  return titleFont === "cozy" ? fonts.title : titleFont === "dyslexic" ? fonts.dyslexicBold : fonts.semibold;
}

/** The system navigation bar of the app's stacks: large titles in Literata over the page's background. */
function useHeaderOptions(): NativeStackNavigationOptions {
  const colors = useColors();
  const titleFont = useTitleFont();
  const barFont = useFontFamily(fonts.semibold);
  return {
    headerLargeTitle: true,
    headerTransparent: true,
    headerLargeTitleShadowVisible: false,
    headerShadowVisible: false,
    headerTintColor: colors.accentText,
    headerLargeTitleStyle: { fontFamily: titleFont, color: colors.text },
    headerTitleStyle: { fontFamily: barFont, color: colors.text },
    headerBackButtonDisplayMode: "minimal",
    // What scrolls under the bar fades out softly, as `.col-body` on the desktop, rather than meeting a hard line.
    scrollEdgeEffects: { top: "soft" },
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
  return (title: string, sidebar?: "open" | "collapsed"): NativeStackNavigationOptions => ({
    title,
    headerLargeTitle: false,
    headerTitle: "",
    headerLeftBackgroundVisible: false,
    headerLeft: () => (
      <View style={styles.titleRow}>
        {sidebar && <SidebarToggle state={sidebar} />}
        <Text numberOfLines={1} accessibilityRole="header" style={{ fontFamily: titleFont, fontSize: 30, color: colors.text, maxWidth: 240 }}>
          {title}
        </Text>
        <SyncStatus />
      </View>
    ),
  });
}

/**
 * Folds the wide layout's sidebar away and brings it back: the desktop's `SidebarToggle`, kept in the
 * page's bar so it stays in the same place whatever the sidebar's width.
 */
function SidebarToggle({ state }: { state: "open" | "collapsed" }) {
  const t = useT();
  const collapsed = state === "collapsed";
  return <GlassIconButton icon="sidebar.left" label={collapsed ? t("Mostrar menu lateral") : t("Recolher menu lateral")}
    onPress={() => setSidebarState({ collapsed: !collapsed })} />;
}

/**
 * The web's sync dot beside the title of a tab's page, as `SyncStatusTop` on a phone: it shows only
 * while something waits to be sent or the sync stopped, and opens the queue.
 */
function SyncStatus() {
  const t = useT();
  const colors = useColors();
  const navigation = useNavigation<NativeStackNavigationProp<Routes>>();
  const status = useSyncExternalStore(workspace.subscribe, workspace.getStatus);
  if (!syncNeedsAttention(status)) return null;
  const label = t(SYNC_LABELS[status.sync]) + (status.pending ? ` · ${pendingLabel(status.pending)}` : "");
  const bad = status.sync === "error" || status.sync === "login" || !!status.blocked;
  return (
    <Pressable hitSlop={10} accessibilityRole="button" accessibilityLabel={t("{0}. Ver alterações pendentes", [label])}
      onPress={() => navigation.navigate("Settings", { screen: "Section", params: { section: "sincronizacao" }, initial: false })}
      style={({ pressed }) => [styles.sync, pressed && { opacity: 0.6 }]}>
      <View style={[styles.syncDot, { backgroundColor: bad ? colors.late : colors.warn }]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  sync: { width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  syncDot: { width: 10, height: 10, borderRadius: 5 },
});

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
      <SettingsStack.Screen name="Server" component={ServerScreen} options={({ route }) => ({
        title: serverHost(route.params.origin), headerLargeTitle: false,
      })} />
      <SettingsStack.Screen name="Connect" component={ConnectScreen} options={({ route }) => ({
        title: route.params?.account ? t("Conexão") : t("Conectar a um servidor"), headerLargeTitle: false,
      })} />

    </SettingsStack.Navigator>
  );
}

/** The screen a tab shows under any task sheet, as the sidebar and the mascot need it. */
export type TabScreen = { name: keyof Routes; id?: string };

/**
 * The navigation stack of one tab: the tab's screen at the root and the screens it opens on top,
 * with the system navigation bar (large titles, back swipe) and system sheets for the task detail.
 * Each tab keeps its own history, as tabs do on iOS. The shell keeps that history (`initialState`)
 * so the stack comes back as it was when the layout switches between tabs and sidebar.
 *
 * In the wide layout, Navegar holds what the sidebar opens: its root is the search, and the page the
 * sidebar opened over it has no back button, as the sidebar is the way back.
 */
export function TabStack({ tab, wide, navigation, initialState, onState, sidebar }: {
  tab: Tab; wide: boolean; navigation: NavigationContainerRefWithCurrent<Routes>;
  /** The wide layout's sidebar, which the page's bar folds away and brings back. */
  sidebar?: "open" | "collapsed";
  initialState: InitialState | undefined; onState: (tab: Tab, state: NavigationState | undefined, screen: TabScreen) => void;
}) {
  const t = useT();
  const colors = useColors();
  const theme = useNavigationTheme();
  const root = ROOTS[tab];
  const header = useHeaderOptions();
  const inBar = useTitleInBar();
  const reportScreen = (state: NavigationState | undefined) => {
    const top = state?.routes[state.index];
    const underlying = top?.name === "Task" ? state?.routes[state.index - 1] : top;
    const params = underlying?.params as { id?: string } | undefined;
    onState(tab, state, { name: (underlying?.name ?? "Root") as keyof Routes, id: params?.id });
  };
  const sidebarPage = wide && tab === "browse";
  const pageOptions = (title: string) => ({ route, navigation: stack }: { route: { key: string }; navigation: { getState: () => NavigationState } }): NativeStackNavigationOptions => {
    const opened = sidebarPage && stack.getState().routes[1]?.key === route.key;
    return {
      title,
      ...sidebar ? { headerLeft: () => <SidebarToggle state={sidebar} />, headerLeftBackgroundVisible: false, headerBackVisible: !opened } : {},
      ...opened ? { headerBackVisible: false, gestureEnabled: false } : {},
    };
  };
  const rootTitle = sidebarPage ? t("Buscar") : t(root.title);
  return (
    <NavigationIndependentTree>
      <NavigationContainer theme={theme} ref={navigation} initialState={initialState}
        onReady={() => reportScreen(navigation.getRootState())} onStateChange={reportScreen}>
        <Stack.Navigator screenOptions={header}>
          <Stack.Screen name="Root" component={sidebarPage ? SearchScreen : root.component} options={inBar(rootTitle, sidebar)} />
          <Stack.Screen name="Project" component={ProjectScreen} options={(props) => pageOptions(props.route.params.name)(props)} />
          <Stack.Screen name="Label" component={LabelScreen} options={(props) => pageOptions(props.route.params.name)(props)} />
          <Stack.Screen name="Completed" component={CompletedScreen} options={pageOptions(t("Concluídas"))} />
          <Stack.Screen name="Search" component={SearchScreen} options={pageOptions(t("Buscar"))} />
          <Stack.Screen name="Focus" component={FocusScreen} options={pageOptions(t("Foco"))} />
          <Stack.Screen name="FocusSession" component={FocusSessionScreen} options={{ title: t("Resumo da sessão"), headerLargeTitle: false }} />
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
