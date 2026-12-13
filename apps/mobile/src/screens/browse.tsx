import { SymbolView, type SFSymbol } from "expo-symbols";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import type { ProjectSummary, SearchResult } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { useQuery } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { useOpenTask, useStack } from "../navigation";
import { useT } from "../ui/i18n";
import { EmptyState, Page } from "../ui/page";
import { prompt } from "../ui/prompt";
import { TaskGroup } from "../ui/task-group";
import { fonts, useColors, useProjectColor } from "../ui/theme";
import { refreshProjects } from "./project";

/** Projects in sidebar order, each followed by its subprojects. */
function projectTree(projects: ProjectSummary[]) {
  const children = new Map<string | null, ProjectSummary[]>();
  for (const project of projects) {
    const parent = project.parentId && projects.some((item) => item.id === project.parentId) ? project.parentId : null;
    children.set(parent, [...children.get(parent) ?? [], project]);
  }
  const rows: { project: ProjectSummary; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const project of children.get(parent) ?? []) {
      rows.push({ project, depth });
      walk(project.id, depth + 1);
    }
  };
  walk(null, 0);
  return rows;
}

/** Projects, labels and the other places of the app, with the system search bar above them. */
export function BrowseScreen() {
  const app = useApp();
  const t = useT();
  const colors = useColors();
  const projectColor = useProjectColor();
  const stack = useStack();
  const [search, setSearch] = useState("");
  const nav = app.nav;

  useLayoutEffect(() => {
    stack.setOptions({
      headerSearchBarOptions: {
        placeholder: t("Buscar tarefas"),
        hideWhenScrolling: false,
        autoCapitalize: "none",
        onChangeText: (event) => setSearch(event.nativeEvent.text),
        onCancelButtonPress: () => setSearch(""),
      },
      unstable_headerRightItems: () => [
        { type: "button", label: t("Configurações"), icon: { type: "sfSymbol", name: "gearshape" }, onPress: () => stack.navigate("Settings") },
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

  if (search.trim()) return <SearchResults text={search.trim()} />;

  const projects = nav ? projectTree(nav.projects) : [];
  return (
    <Page>
      {!nav ? <ActivityIndicator style={{ marginTop: 32 }} color={colors.text2} /> : (
        <>
          <Group>
            <Row icon="checkmark.circle" tint={colors.accentText} label={t("Concluídas")} onPress={() => stack.navigate("Completed")} />
          </Group>
          <Heading title={t("Meus projetos")} onAdd={() => void addProject()} addLabel={t("Novo projeto")} />
          <Group>
            {projects.length === 0 && <Row icon="plus" tint={colors.text2} label={t("Criar o primeiro projeto")} onPress={() => void addProject()} />}
            {projects.map(({ project, depth }, index) => (
              <Row key={project.id} depth={depth} icon="number" tint={projectColor(project.color, index)} label={project.name}
                count={project.activeCount} onPress={() => stack.navigate("Project", { id: project.id, name: project.name })} />
            ))}
          </Group>
          {nav.labels.length > 0 && <Heading title={t("Etiquetas")} />}
          {nav.labels.length > 0 && <Group>
            {nav.labels.map((label, index) => (
              <Row key={label.id} icon="tag" tint={projectColor(null, index)} label={label.name} count={label.activeCount}
                onPress={() => stack.navigate("Label", { id: label.id, name: label.name })} />
            ))}
          </Group>}
        </>
      )}
    </Page>
  );
}

function SearchResults({ text }: { text: string }) {
  const t = useT();
  const colors = useColors();
  const open = useOpenTask();
  // Waits for a pause in typing before reading, so each key does not start a search.
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const query = useQuery<SearchResult>(`search:${settled}`, () => api.search({ text: settled, order: "relevance", limit: 50 }));
  const results = query.data;
  return (
    <Page>
      {!results ? <ActivityIndicator style={{ marginTop: 32 }} color={colors.text2} />
        : results.results.length === 0
          ? <EmptyState title={t("Nada encontrado")}>{t("Tente outras palavras.")}</EmptyState>
          : <TaskGroup tasks={results.results} reference={results.referenceDate} showOrigin onOpen={open} />}
    </Page>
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
  const colors = useColors();
  return <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.line }]}>{children}</View>;
}

function Row({ icon, tint, label, count, depth = 0, onPress }: {
  icon: SFSymbol; tint: string; label: string; count?: number; depth?: number; onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={count ? `${label}, ${count}` : label}
      style={({ pressed }) => [styles.row, { paddingLeft: 14 + depth * 20 }, pressed && { backgroundColor: colors.hover }]}>
      <SymbolView name={icon} size={18} tintColor={tint} style={styles.icon} />
      <Text style={[styles.label, { color: colors.text }]} numberOfLines={1}>{label}</Text>
      {!!count && <Text style={[styles.count, { color: colors.text2 }]}>{count}</Text>}
      <SymbolView name="chevron.right" size={13} tintColor={colors.text3} weight="semibold" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 24, paddingBottom: 8, paddingHorizontal: 4 },
  headingText: { fontFamily: fonts.bold, fontSize: 14 },
  group: { borderRadius: 14, borderWidth: 1, overflow: "hidden", marginTop: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingRight: 14, minHeight: 48 },
  icon: { width: 22, height: 22 },
  label: { flex: 1, fontFamily: fonts.medium, fontSize: 15 },
  count: { fontFamily: fonts.text, fontSize: 14 },
});
