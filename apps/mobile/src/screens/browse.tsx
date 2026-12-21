import { SymbolView, type SFSymbol } from "expo-symbols";
import { useLayoutEffect, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../ui/text";
import { RowIconView, type RowIcon } from "../ui/icons";
import { projectTree } from "../data/project-tree";
import { api } from "@feito/ui/client/api";
import { useApp } from "../app-context";
import { useStack } from "../routes";
import { useT } from "../ui/i18n";
import { Page } from "../ui/page";
import { prompt } from "../ui/prompt";
import { useManualOrder } from "../ui/manual-order";
import { ReorderRows } from "../ui/reorder-rows";
import { focusClockText, useCurrentFocus, useFocusClock } from "./focus";
import { fonts, useColors, useProjectColor } from "../ui/theme";
import { refreshProjects } from "./project";

/** Projects, labels and the other places of the app, as the web's Navegar tab. */
export function BrowseScreen() {
  const app = useApp();
  const t = useT();
  const colors = useColors();
  const projectColor = useProjectColor();
  const stack = useStack();
  const card = useCard();
  const nav = app.nav;

  useLayoutEffect(() => {
    stack.setOptions({
      unstable_headerRightItems: () => [
        { type: "button", label: t("Ajustes"), icon: { type: "sfSymbol", name: "gearshape" }, onPress: () => stack.navigate("Settings") },
      ],
    });
  }, [stack, t]);

  async function addProject() {
    const name = await prompt(t("Novo projeto"), t("Adicionar"));
    if (!name) return;
    const project = await app.run(() => api.projects.create({ name, description: "", color: null, icon: "hash", parentId: null }),
      { success: t("Projeto “{0}” criado", [name]), revalidate: refreshProjects });
    if (project) stack.navigate("Project", { id: project.id, name: project.name });
  }

  const { moveProject, moveLabel } = useManualOrder();

  const projects = nav ? projectTree(nav.projects) : [];
  return (
    <Page>
      {!nav ? <ActivityIndicator style={{ marginTop: 32 }} color={colors.text2} /> : (
        <>
          {/* As the web's Navegar tab: the search, the completed tasks and the focus timer, then projects and labels. */}
          <Group>
            <Row icon="magnifyingglass" tint={colors.text2} label={t("Buscar")} onPress={() => stack.navigate("Search")} />
            <Row icon="checkmark.circle" tint={colors.accentText} label={t("Concluídas")} onPress={() => stack.navigate("Completed")} />
            <FocusRow onPress={() => stack.navigate("Focus")} />
          </Group>
          <Heading title={t("Meus projetos")} onAdd={() => void addProject()} addLabel={t("Novo projeto")} />
          {projects.length === 0 ? (
            <Group>
              <Row icon="plus" tint={colors.text2} label={t("Criar o primeiro projeto")} onPress={() => void addProject()} />
            </Group>
          ) : (
            // Holding a project picks it up to move it among its siblings, with its subprojects, as on the web.
            <ReorderRows style={card} onMove={moveProject} items={projects.map(({ project, depth }, index) => ({
              id: project.id, depth, parentId: depth ? project.parentId : null,
              content: <Row depth={depth} icon={{ project: project.icon }} tint={projectColor(project.color, index)} label={project.name}
                count={project.activeCount} onPress={() => stack.navigate("Project", { id: project.id, name: project.name })} />,
            }))} />
          )}
          {nav.labels.length > 0 && <Heading title={t("Etiquetas")} />}
          {nav.labels.length > 0 && (
            <ReorderRows style={card} onMove={moveLabel} items={nav.labels.map((label, index) => ({
              id: label.id, depth: 0, parentId: null,
              content: <Row icon="tag" tint={projectColor(null, index)} label={label.name} count={label.activeCount}
                onPress={() => stack.navigate("Label", { id: label.id, name: label.name })} />,
            }))} />
          )}
        </>
      )}
    </Page>
  );
}

/** Foco, with the running session's clock beside it, as the web's `FocusBrowseRow`. */
function FocusRow({ onPress }: { onPress: () => void }) {
  const t = useT();
  const colors = useColors();
  const { data } = useCurrentFocus();
  const state = useFocusClock(data?.session);
  return (
    <Row icon="timer" tint={colors.text2} label={t("Foco")} onPress={onPress}
      aside={state && <Text style={[styles.count, { color: state.status === "waiting" ? colors.accentText : colors.text2 }]}>
        {focusClockText(t, state)}</Text>} />
  );
}

function Heading({ title, onAdd, addLabel }: { title: string; onAdd?: () => void; addLabel?: string }) {
  const colors = useColors();
  return (
    <View style={styles.heading}>
      <Text style={[styles.headingText, { color: colors.text }]} accessibilityRole="header">{title}</Text>
      {onAdd && (
        <Pressable onPress={onAdd} hitSlop={10} accessibilityRole="button" accessibilityLabel={addLabel}>
          <SymbolView name="plus" size={18} tintColor={colors.text2} />
        </Pressable>
      )}
    </View>
  );
}

function Group({ children }: { children: ReactNode }) {
  return <View style={useCard()}>{children}</View>;
}

/** The card around a group of rows. */
function useCard() {
  const colors = useColors();
  return [styles.group, { backgroundColor: colors.surface, borderColor: colors.line }];
}

function Row({ icon, tint, label, count, aside, depth = 0, onPress }: {
  icon: RowIcon; tint: string; label: string; count?: number; aside?: ReactNode; depth?: number; onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={count ? `${label}, ${count}` : label}
      style={({ pressed }) => [styles.row, { paddingLeft: 14 + depth * 20 }, pressed && { backgroundColor: colors.hover }]}>
      <RowIconView icon={icon} size={18} tint={tint} style={styles.icon} />
      <Text style={[styles.label, { color: colors.text }]} numberOfLines={1}>{label}</Text>
      {!!count && <Text style={[styles.count, { color: colors.text2 }]}>{count}</Text>}
      {aside}
      <SymbolView name="chevron.right" size={13} tintColor={colors.text3} weight="semibold" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 24, paddingBottom: 8, paddingHorizontal: 4 },
  headingText: { fontFamily: fonts.bold, fontSize: 14 },
  group: { borderRadius: 14, borderWidth: 1, overflow: "hidden", marginTop: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingRight: 14, height: 48 },
  icon: { width: 22, height: 22 },
  label: { flex: 1, fontFamily: fonts.medium, fontSize: 15 },
  count: { fontFamily: fonts.text, fontSize: 14 },
});
