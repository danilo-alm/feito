import * as Haptics from "expo-haptics";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, Easing, PanResponder, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "./text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DEFAULT_AVATAR } from "@feito/ui/client/avatar-art";
import { api } from "@feito/ui/client/api";
import { useApp } from "../app-context";
import { projectTree } from "../data/project-tree";
import { focusClockText, useCurrentFocus, useFocusClock } from "../screens/focus";
import { refreshProjects } from "../screens/project";
import { useWorkspaceStatus } from "../screens/settings";
import { clampWidth, SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH } from "../data/sidebar-state";
import { AvatarImage } from "./avatar";
import { useT } from "./i18n";
import { prompt } from "./prompt";
import type { Tab } from "./tab-bar";
import { fonts, useColors, useProjectColor, useThemeName, withAlpha } from "./theme";
import { THEMES } from "./themes.generated";
import { RowIconView, type RowIcon } from "./icons";

/** The place the content area shows, as the sidebar marks it. */
export type SidebarPlace =
  | { kind: "tab"; tab: Exclude<Tab, "browse"> }
  | { kind: "search" }
  | { kind: "completed" }
  | { kind: "focus" }
  | { kind: "project"; id: string }
  | { kind: "label"; id: string };

/**
 * The top inset of a wide screen can be taller than the status bar (82 pt on an open iPhone Duo, for
 * its camera in the middle), while the system navigation bar of the content starts right under the
 * status bar. The sidebar starts there too, so Adicionar tarefa sits at the top, beside the page title.
 */
const STATUS_BAR = 24;

type Props = {
  place: SidebarPlace | null;
  onTab: (tab: Exclude<Tab, "browse">) => void;
  onSearch: () => void;
  onCompleted: () => void;
  onFocus: () => void;
  onProject: (id: string, name: string) => void;
  onLabel: (id: string, name: string) => void;
  onAdd: () => void;
  onSettings: () => void;
};

/**
 * The desktop's sidebar (`Sidebar` in `packages/ui/src/components/chrome.tsx`, `.side` in globals.css)
 * for wide windows: add task on top, the fixed pages, then projects and labels, and the account at the
 * foot, which opens Ajustes.
 */
export function Sidebar({ place, onTab, onSearch, onCompleted, onFocus, onProject, onLabel, onAdd, onSettings }: Props) {
  const app = useApp();
  const t = useT();
  const colors = useColors();
  const tint = useTint();
  const projectColor = useProjectColor();
  const insets = useSafeAreaInsets();
  const nav = app.nav;
  const is = (kind: SidebarPlace["kind"], id?: string) =>
    place?.kind === kind && (id === undefined || ("id" in place && place.id === id) || ("tab" in place && place.tab === id));

  async function addProject() {
    const name = await prompt(t("Novo projeto"), t("Adicionar"));
    if (!name) return;
    const project = await app.run(() => api.projects.create({ name, description: "", color: null, icon: "hash", parentId: null }),
      { success: t("Projeto “{0}” criado", [name]), revalidate: refreshProjects });
    if (project) onProject(project.id, project.name);
  }

  const projects = nav ? projectTree(nav.projects) : [];
  return (
    <View accessibilityRole="menu" accessibilityLabel={t("Navegação principal")}
      style={[styles.side, { backgroundColor: colors.sidebar, borderRightColor: colors.line,
        paddingTop: Math.min(insets.top, STATUS_BAR) + 8, paddingLeft: insets.left + 12, paddingBottom: accountBottom(insets) }]}>
      <Pressable onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onAdd(); }}
        accessibilityRole="button" style={({ pressed }) => [styles.add, pressed && { backgroundColor: colors.hover }]}>
        <View style={[styles.plus, { backgroundColor: colors.accent }]}>
          <SymbolView name="plus" size={14} weight="bold" tintColor={colors.onAccent} />
        </View>
        <Text style={[styles.addLabel, { color: colors.accentText }]} numberOfLines={1}>{t("Adicionar tarefa")}</Text>
      </Pressable>
      <NavRow icon="magnifyingglass" label={t("Buscar")} active={is("search")} onPress={onSearch} />
      <NavRow icon="tray" label={t("Entrada")} count={nav?.inbox.activeCount} active={is("tab", "inbox")} onPress={() => onTab("inbox")} />
      <NavRow icon="calendar" label={t("Hoje")} count={nav?.todayCount} active={is("tab", "today")} onPress={() => onTab("today")} />
      <NavRow icon="calendar.badge.clock" label={t("Em breve")} active={is("tab", "upcoming")} onPress={() => onTab("upcoming")} />
      <NavRow icon="checkmark.circle" label={t("Concluídas")} active={is("completed")} onPress={onCompleted} />
      <FocusNavRow active={is("focus")} onPress={onFocus} />
      <View style={[styles.split, { borderTopColor: colors.line }]} />
      <ScrollView style={styles.scroll} contentContainerStyle={{ paddingBottom: 8 }} showsVerticalScrollIndicator={false}>
        <View style={styles.navLabel}>
          <Text style={[styles.navLabelText, { color: colors.text2 }]} accessibilityRole="header">{t("Meus projetos")}</Text>
          <Pressable onPress={() => void addProject()} hitSlop={8} accessibilityRole="button" accessibilityLabel={t("Novo projeto")}
            style={({ pressed }) => [styles.labelButton, pressed && { backgroundColor: colors.hover }]}>
            <SymbolView name="plus" size={14} tintColor={colors.text2} />
          </Pressable>
        </View>
        {!nav && <ActivityIndicator style={{ marginTop: 8 }} color={colors.text2} />}
        {nav && !projects.length && <Text style={[styles.hint, { color: colors.text2 }]}>{t("Crie seu primeiro projeto com o +.")}</Text>}
        {projects.map(({ project, depth }, index) => {
          const color = projectColor(project.color, index);
          return (
            <NavRow key={project.id} icon={{ project: project.icon }} iconTint={color} label={project.name} count={project.activeCount} depth={depth}
              active={is("project", project.id)} activeBackground={withAlpha(color, tint)}
              onPress={() => onProject(project.id, project.name)} />
          );
        })}
        {!!nav?.labels.length && (
          <View style={styles.navLabel}>
            <Text style={[styles.navLabelText, { color: colors.text2 }]} accessibilityRole="header">{t("Etiquetas")}</Text>
          </View>
        )}
        {nav?.labels.map((label, index) => {
          const color = projectColor(null, index);
          return (
            <NavRow key={label.id} icon="tag" iconTint={color} label={label.name} count={label.activeCount}
              active={is("label", label.id)} activeBackground={withAlpha(color, tint)}
              onPress={() => onLabel(label.id, label.name)} />
          );
        })}
      </ScrollView>
      <View style={[styles.foot, { borderTopColor: colors.line }]}>
        <Account onPress={onSettings} />
      </View>
    </View>
  );
}

/** Foco, with the running session's clock in place of a count, as the desktop's `FocusNavItem`. */
function FocusNavRow({ active, onPress }: { active: boolean; onPress: () => void }) {
  const t = useT();
  const { data } = useCurrentFocus();
  const state = useFocusClock(data?.session);
  return <NavRow icon="timer" label={t("Foco")} active={active} onPress={onPress}
    aside={state && { text: focusClockText(t, state), due: state.status === "waiting" }} />;
}

/** The theme's `--tint`: how strong the soft background of a project color is. */
function useTint() {
  return THEMES[useThemeName()].tint;
}

function NavRow({ icon, iconTint, label, count, aside, depth = 0, active, activeBackground, onPress }: {
  icon: RowIcon; iconTint?: string; label: string; count?: number; aside?: { text: string; due: boolean }; depth?: number;
  active: boolean; activeBackground?: string; onPress: () => void;
}) {
  const colors = useColors();
  // `.nav.on`: the accent's soft background; an open project keeps its own color (`.side .proj-row.on`).
  const own = !!activeBackground;
  const text = active && !own ? colors.accentText : colors.text;
  const tint = iconTint ?? (active ? colors.accentText : colors.text2);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: active }}
      accessibilityLabel={count ? `${label}, ${count}` : label}
      style={({ pressed }) => [styles.nav, { paddingLeft: 10 + depth * 18 },
        active ? { backgroundColor: activeBackground ?? colors.accentSoft } : pressed && { backgroundColor: colors.hover }]}>
      <RowIconView icon={icon} tint={tint} style={styles.icon} />
      <Text style={[styles.navText, { color: text, fontFamily: active && !own ? fonts.semibold : fonts.text }]} numberOfLines={1}>{label}</Text>
      {!!count && <Text style={[styles.count, { color: colors.text2 }]}>{count}</Text>}
      {aside && <Text style={[styles.count, styles.clock, { color: aside.due ? colors.accentText : colors.text2 }]}>{aside.text}</Text>}
    </Pressable>
  );
}

/** The account at the foot, as the desktop's: avatar, name and where the tasks live. It opens Ajustes. */
function Account({ onPress }: { onPress: () => void }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const { status, account } = useWorkspaceStatus();
  const { displayName, nickname, avatar = DEFAULT_AVATAR } = app.me.preferences;
  const name = displayName?.trim() || nickname?.trim() || t("Você");
  const where = account ? account.email : t("Neste iPhone");
  const synced = status.sync === "current" && !status.pending;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${t("Ajustes")}, ${name}, ${where}`}
      style={({ pressed }) => [styles.account, pressed && { backgroundColor: colors.hover }]}>
      <AvatarImage avatar={avatar} size={AVATAR} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.accountName, { color: colors.text }]} numberOfLines={1}>{name}</Text>
        <View style={styles.where}>
          {account && !synced && <View style={[styles.dot, { backgroundColor: colors.warn }]} />}
          <Text style={[styles.whereText, { color: colors.text2 }]} numberOfLines={1}>{where}</Text>
        </View>
      </View>
      <SymbolView name="gearshape" size={18} tintColor={colors.text2} />
    </Pressable>
  );
}

/**
 * Room under the account row. On a screen with rounded corners the avatar's center sits as far from the
 * bottom edge as from the left one, so the circle follows the corner of the display.
 */
function accountBottom(insets: { left: number; bottom: number }) {
  if (!insets.bottom) return 12;
  const fromLeft = insets.left + 12 + ACCOUNT_PADDING + AVATAR / 2;
  return fromLeft - ACCOUNT_HEIGHT / 2;
}

const AVATAR = 34;
const ACCOUNT_PADDING = 8;
/** The resize handle's width, half over the sidebar and half over the page. */
const HANDLE = 28;
const ACCOUNT_HEIGHT = 48;

/**
 * The sidebar beside the page. Its right edge is a handle that drags its width between the desktop's
 * limits, and folding it away slides it out, leaving the whole width to the page.
 */
export function SidebarFrame({ sidebar, width, collapsed, onResize, children }: {
  sidebar: ReactNode; width: number; collapsed: boolean; onResize: (width: number) => void; children: ReactNode;
}) {
  const t = useT();
  const colors = useColors();
  const [dragged, setDragged] = useState<number | null>(null);
  const shown = dragged ?? width;
  const progress = useRef(new Animated.Value(collapsed ? 0 : 1)).current;
  useEffect(() => {
    Animated.timing(progress, { toValue: collapsed ? 0 : 1, duration: 260, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: false }).start();
  }, [collapsed, progress]);
  const start = useRef(width);
  const latest = useRef(width);
  latest.current = width;
  const [responder] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      start.current = latest.current;
      void Haptics.selectionAsync();
    },
    onPanResponderMove: (_event, gesture) => setDragged(clampWidth(start.current + gesture.dx)),
    onPanResponderRelease: (_event, gesture) => {
      onResizeRef.current(clampWidth(start.current + gesture.dx));
      setDragged(null);
    },
    onPanResponderTerminate: () => setDragged(null),
  }));
  const onResizeRef = useRef(onResize);
  onResizeRef.current = onResize;
  const step = (delta: number) => onResize(clampWidth(width + delta));
  return (
    <View style={styles.frame}>
      <Animated.View style={[styles.sideBox, { width: progress.interpolate({ inputRange: [0, 1], outputRange: [0, shown] }) }]}
        pointerEvents={collapsed ? "none" : "auto"} accessibilityElementsHidden={collapsed}
        importantForAccessibility={collapsed ? "no-hide-descendants" : "auto"}>
        <View style={{ width: shown, flex: 1 }}>{sidebar}</View>
      </Animated.View>
      <View style={styles.content}>{children}</View>
      {!collapsed && (
        <Animated.View {...responder.panHandlers} style={[styles.handle, { left: progress.interpolate({ inputRange: [0, 1], outputRange: [-HANDLE, shown - HANDLE / 2] }) }]} accessible accessibilityRole="adjustable"
          accessibilityLabel={t("Redimensionar menu lateral")} accessibilityValue={{ min: SIDEBAR_MIN_WIDTH, max: SIDEBAR_MAX_WIDTH, now: width }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={({ nativeEvent }) => step(nativeEvent.actionName === "increment" ? 16 : -16)}>
          <View style={[styles.grip, { backgroundColor: dragged !== null ? colors.accent : "transparent" }]} />
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, flexDirection: "row" },
  content: { flex: 1, minWidth: 0 },
  side: { flex: 1, borderRightWidth: StyleSheet.hairlineWidth, paddingRight: 12, gap: 2 },
  sideBox: { overflow: "hidden" },
  // A finger-wide strip centred on the sidebar's border, over the page so it is not clipped with the sidebar;
  // the line lights up in the accent while it is dragged.
  handle: { position: "absolute", top: 0, bottom: 0, width: HANDLE, alignItems: "center", zIndex: 1 },
  grip: { width: 2, flex: 1 },
  add: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingHorizontal: 8, borderRadius: 10, marginBottom: 6 },
  plus: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  addLabel: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 15 },
  nav: { flexDirection: "row", alignItems: "center", gap: 10, paddingRight: 10, minHeight: 44, borderRadius: 8 },
  icon: { width: 20, height: 20 },
  navText: { flex: 1, fontSize: 15 },
  count: { minWidth: 24, textAlign: "center", fontFamily: fonts.medium, fontSize: 12 },
  clock: { fontVariant: ["tabular-nums"] },
  split: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 8 },
  scroll: { flex: 1 },
  navLabel: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 18, paddingBottom: 6, paddingHorizontal: 10 },
  navLabelText: { fontFamily: fonts.semibold, fontSize: 12 },
  labelButton: { width: 28, height: 28, borderRadius: 8, alignItems: "center", justifyContent: "center", marginVertical: -6 },
  hint: { fontFamily: fonts.text, fontSize: 12, paddingHorizontal: 10, paddingVertical: 2 },
  foot: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  account: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: ACCOUNT_HEIGHT, paddingHorizontal: ACCOUNT_PADDING, borderRadius: 10 },
  accountName: { fontFamily: fonts.semibold, fontSize: 14 },
  where: { flexDirection: "row", alignItems: "center", gap: 6 },
  whereText: { flexShrink: 1, fontFamily: fonts.text, fontSize: 12 },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
