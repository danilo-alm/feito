import { SymbolView, type SFSymbol } from "expo-symbols";
import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../ui/text";
import { DESCRIPTION_MATCH_RANK, normalizeSearchText, searchMatches, textMatchRank } from "@feito/core/domain/search";
import type { SearchInput, SearchResult } from "@feito/core/types";
import { api, errorMessage } from "@feito/ui/client/api";
import { dateLabel } from "@feito/ui/client/dates";
import { useQuery } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { useOpenTask, useStack } from "../routes";
import { Field } from "../ui/field";
import { useT } from "../ui/i18n";
import { EmptyState, Page } from "../ui/page";
import { fonts, useColors, useProjectColor } from "../ui/theme";
import { projectTree } from "../data/project-tree";
import { RowIconView, type RowIcon } from "../ui/icons";

const TASK_LIMIT = 12;

type Option = {
  id: string;
  label: string;
  icon: RowIcon;
  tint?: string;
  detail?: ReactNode;
  snippet?: string | null;
  onSelect: () => void;
};

type Group = { id: string; label: string; options: Option[] };

function matching(options: Option[], text: string) {
  return options.flatMap((option) => {
    const rank = textMatchRank(option.label, text);
    return rank === null ? [] : [{ option, rank }];
  }).sort((a, b) => a.rank - b.rank).map(({ option }) => option);
}

/**
 * Buscar, as the desktop's search panel (`search-dialog.tsx`): before typing, the places and shortcuts
 * of the app and the first projects; while typing, the matching projects, tasks, labels, places and,
 * apart, the tasks found by their description, with the matched text marked.
 */
export function SearchScreen() {
  const app = useApp();
  const t = useT();
  const colors = useColors();
  const projectColor = useProjectColor();
  const stack = useStack();
  const openTask = useOpenTask();
  const [text, setText] = useState("");
  const [debounced, setDebounced] = useState("");
  const term = text.trim();
  const normalized = normalizeSearchText(term);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(term), 250);
    return () => clearTimeout(timer);
  }, [term]);

  const criteria: SearchInput = { text: debounced, includeCompleted: true, order: "relevance", limit: TASK_LIMIT };
  const key = normalized && debounced === term ? `search:${JSON.stringify(criteria)}` : null;
  const query = useQuery<SearchResult>(key, () => api.search(criteria));
  const pending = !!(normalized && !query.data && !query.error);

  const navigation: Option[] = [
    { id: "inbox", label: t("Entrada"), icon: "tray", onSelect: () => app.openTab("inbox") },
    { id: "today", label: t("Hoje"), icon: "calendar", onSelect: () => app.openTab("today") },
    { id: "upcoming", label: t("Em breve"), icon: "calendar.badge.clock", onSelect: () => app.openTab("upcoming") },
    { id: "completed", label: t("Concluídas"), icon: "checkmark.circle", onSelect: () => stack.navigate("Completed") },
    { id: "focus", label: t("Foco"), icon: "timer", onSelect: () => stack.navigate("Focus") },
    { id: "settings", label: t("Ajustes"), icon: "gearshape", onSelect: () => stack.navigate("Settings") },
  ];
  const addTask: Option = { id: "add", label: t("Adicionar tarefa"), icon: "plus", tint: colors.accentText,
    onSelect: () => app.openSheet({ mode: "create", defaults: {} }) };
  const projects = matching((app.nav ? projectTree(app.nav.projects) : []).map(({ project }, index) => ({
    id: `project-${project.id}`, label: project.name, icon: { project: project.icon }, tint: projectColor(project.color, index),
    onSelect: () => stack.navigate("Project", { id: project.id, name: project.name }),
  })), normalized).slice(0, normalized ? 6 : 4);
  const labels = normalized ? matching((app.nav?.labels ?? []).map((label, index) => ({
    id: `label-${label.id}`, label: label.name, icon: "tag" as const, tint: projectColor(null, index),
    onSelect: () => stack.navigate("Label", { id: label.id, name: label.name }),
  })), normalized).slice(0, 6) : [];
  const results = (query.data?.results ?? []).slice(0, TASK_LIMIT);
  const taskOption = (task: (typeof results)[number]): Option => ({
    id: `task-${task.id}`, label: task.title,
    icon: task.status === "completed" ? "checkmark.circle" : "list.bullet",
    detail: (task.origin || (task.status === "active" && task.dueDate)) && (
      <View style={styles.detail}>
        {task.origin && <Text style={[styles.detailText, { color: colors.text2 }]} numberOfLines={1}>
          {task.origin.isInbox ? t("Entrada") : task.origin.projectName}
        </Text>}
        {task.status === "active" && task.dueDate && (
          <View style={styles.date}>
            <SymbolView name="calendar" size={12} tintColor={task.overdue ? colors.late : colors.text2} />
            <Text style={[styles.detailText, { color: task.overdue ? colors.late : colors.text2 }]}>
              {dateLabel(task.dueDate, app.reference)}
            </Text>
          </View>
        )}
      </View>
    ),
    snippet: task.descriptionMatch,
    onSelect: () => openTask(task),
  });
  const projectGroup: Group = { id: "projects", label: t("Meus projetos"), options: projects };
  const navigationGroup: Group = { id: "navigation", label: t("Navegação"), options: matching(navigation, normalized) };
  const actionGroup: Group = { id: "actions", label: t("Atalhos"), options: matching([addTask], normalized) };
  const groups: Group[] = normalized ? [
    projectGroup,
    { id: "tasks", label: t("Tarefas"), options: results.filter((task) => task.matchRank < DESCRIPTION_MATCH_RANK).map(taskOption) },
    { id: "labels", label: t("Etiquetas"), options: labels },
    navigationGroup,
    { id: "descriptions", label: t("Descrição"), options: results.filter((task) => task.matchRank >= DESCRIPTION_MATCH_RANK).map(taskOption) },
    actionGroup,
  ] : [navigationGroup, actionGroup, projectGroup];
  const shown = groups.filter((group) => group.options.length);
  const first = shown[0]?.options[0];

  return (
    <Page>
      <Field icon="magnifyingglass" value={text} onChangeText={setText} autoFocus autoCorrect={false} autoCapitalize="none"
        placeholder={t("Buscar tarefas, projetos e etiquetas")} accessibilityLabel={t("Buscar tarefas, projetos e etiquetas")}
        returnKeyType="search" onSubmitEditing={() => first?.onSelect()} style={styles.field} />
      {shown.map((group) => (
        <View key={group.id}>
          <Text style={[styles.heading, { color: colors.text2 }]} accessibilityRole="header">{group.label}</Text>
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            {group.options.map((option, index) => (
              <OptionRow key={option.id} option={option} term={term} first={index === 0} />
            ))}
          </View>
        </View>
      ))}
      {pending && <ActivityIndicator style={styles.loading} color={colors.text2} />}
      {!query.data && !!query.error && (
        <Pressable onPress={() => void query.reload()} accessibilityRole="button">
          <EmptyState image="connection" title={t("Não foi possível carregar.")}>{`${errorMessage(query.error)} ${t("Toque para tentar de novo.")}`}</EmptyState>
        </Pressable>
      )}
      {query.data && !shown.length && (
        <EmptyState image="search" title={t("Nenhum resultado encontrado.")}>{t("Tente outras palavras.")}</EmptyState>
      )}
    </Page>
  );
}

function OptionRow({ option, term, first }: { option: Option; term: string; first: boolean }) {
  const colors = useColors();
  return (
    <Pressable onPress={option.onSelect} accessibilityRole="button" accessibilityLabel={option.label}
      style={({ pressed }) => [styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
        pressed && { backgroundColor: colors.hover }]}>
      <View style={styles.line}>
        <RowIconView icon={option.icon} tint={option.tint ?? colors.text2} style={styles.icon} />
        <Text style={[styles.label, { color: colors.text }]} numberOfLines={1}><Highlight text={option.label} term={term} /></Text>
        {option.detail}
        <SymbolView name="chevron.right" size={12} tintColor={colors.text3} weight="semibold" />
      </View>
      {!!option.snippet && (
        <Text style={[styles.snippet, { color: colors.text2 }]} numberOfLines={2}><Highlight text={option.snippet} term={term} /></Text>
      )}
    </Pressable>
  );
}

/** The text with each match of the search marked, as `<mark>` in the desktop's panel. */
function Highlight({ text, term }: { text: string; term: string }) {
  const colors = useColors();
  const parts: ReactNode[] = [];
  let last = 0;
  for (const { start, end } of searchMatches(text, term)) {
    parts.push(text.slice(last, start), (
      <Text key={start} style={{ backgroundColor: colors.accentSoft, color: colors.accentText, fontFamily: fonts.semibold }}>
        {text.slice(start, end)}
      </Text>
    ));
    last = end;
  }
  return <>{parts}{text.slice(last)}</>;
}

const styles = StyleSheet.create({
  field: { marginTop: 8 },
  heading: { fontFamily: fonts.semibold, fontSize: 12, paddingTop: 20, paddingBottom: 6, paddingHorizontal: 4 },
  card: { borderRadius: 14, borderWidth: 1, overflow: "hidden" },
  row: { paddingHorizontal: 14, paddingVertical: 11, gap: 4 },
  line: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 26 },
  icon: { width: 22, height: 22 },
  label: { flex: 1, fontFamily: fonts.medium, fontSize: 15 },
  detail: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1, maxWidth: "45%" },
  date: { flexDirection: "row", alignItems: "center", gap: 4 },
  detailText: { fontFamily: fonts.text, fontSize: 13, flexShrink: 1 },
  snippet: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18, paddingLeft: 34 },
  loading: { marginTop: 24 },
});
