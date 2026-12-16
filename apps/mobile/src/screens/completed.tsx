import { Button, Menu, Picker, Text as SwiftText } from "@expo/ui/swift-ui";
import { buttonStyle, pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { SymbolView } from "expo-symbols";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Text } from "../ui/text";
import type { Activity, CompletedEntry, CompletedPage, HistoryProject, PostponedPage, PostponedTask, TaskItem } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import {
  activityLevel, activityWeeks, datesBetween, DAY_LEVELS, entriesByDay, HISTORY_TABS, historySummary, postponedDates, sayPhrase,
  type HistoryMode, type HistoryTab,
} from "@feito/ui/client/completed-history";
import {
  addDays, dateLabel, dayOfMonth, formatInstantTime, monthShort, monthTitle, rangeLabel, recurrenceLabel, shortDate, weekdayShort,
} from "@feito/ui/client/dates";
import { useQuery } from "@feito/ui/client/store";
import { editTask } from "@feito/ui/client/task-mutations";
import { useApp } from "../app-context";
import { useOpenTask } from "../routes";
import { Collapse } from "../ui/collapse";
import { ProjectGlyph } from "../ui/icons";
import { NativeHost } from "../ui/native-host";
import { PillLabel } from "../ui/pill";
import { useT } from "../ui/i18n";
import { EmptyState, Page } from "../ui/page";
import { fonts, SIZES, useColors, useProjectColor, type Colors } from "../ui/theme";

type T = ReturnType<typeof useT>;

/**
 * Concluídas, as on the web: what was done in a week or a month, with the total against the period before, a bar
 * per day, the projects that did the most and the last months; and the tasks that keep being postponed.
 */
export function CompletedScreen() {
  const t = useT();
  const colors = useColors();
  const [tab, setTab] = useState<HistoryTab>("done");
  const [projectId, setProjectId] = useState<string | null>(null);
  const activity = useQuery<Activity>("history:activity", () => api.views.activity());
  const projects = activity.data?.projects ?? [];
  const project = projects.find(({ id }) => id === projectId);
  const filter = <ProjectFilter projects={projects} selected={project} onPick={setProjectId} />;

  return (
    <Page refreshing={activity.loading && !!activity.data} onRefresh={() => void activity.reload()}>
      {Platform.OS === "ios" && (
        <NativeHost matchContents={{ vertical: true }} style={styles.tabs}>
          <Picker selection={tab} onSelectionChange={(value: HistoryTab) => setTab(value)} modifiers={[pickerStyle("segmented")]}>
            {HISTORY_TABS.map(({ id, label }) => <SwiftText key={id} modifiers={[tag(id)]}>{t(label)}</SwiftText>)}
          </Picker>
        </NativeHost>
      )}
      {!activity.data ? <ActivityIndicator style={styles.loading} color={colors.text2} />
        : tab === "done" ? <Done activity={activity.data} project={project} filter={filter} />
          : <Postponed project={project} filter={filter} />}
    </Page>
  );
}

function projectName(t: T, project: HistoryProject) {
  return project.isInbox ? t("Entrada") : project.name;
}

/** The color of a project in the history, archived ones included, as `historyProjectColor` on the web. */
function useHistoryColor() {
  const colors = useColors();
  const projectColor = useProjectColor();
  return (project: HistoryProject, index: number) => project.isInbox ? colors.p4 : projectColor(project.color, index);
}

function ProjectFilter({ projects, selected, onPick }: {
  projects: readonly HistoryProject[]; selected: HistoryProject | undefined; onPick: (id: string | null) => void;
}) {
  const t = useT();
  const value = selected ? projectName(t, selected) : t("Todos os projetos");
  if (Platform.OS !== "ios") return null;
  return (
    <NativeHost matchContents>
      <Menu label={<PillLabel icon={selected?.isInbox ? "tray" : selected ? "number" : "square.grid.2x2"} text={value} />}
        modifiers={[buttonStyle("plain")]}>
        <Button label={t("Todos os projetos")} systemImage="square.grid.2x2" onPress={() => onPick(null)} />
        {projects.map((project) => (
          <Button key={project.id} label={projectName(t, project)} systemImage={project.isInbox ? "tray" : "number"}
            onPress={() => onPick(project.id)} />
        ))}
      </Menu>
    </NativeHost>
  );
}

function Done({ activity, project, filter }: { activity: Activity; project: HistoryProject | undefined; filter: ReactNode }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const historyColor = useHistoryColor();
  const [mode, setMode] = useState<HistoryMode>("week");
  const [anchor, setAnchor] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const today = app.reference;
  const summary = historySummary(activity, { mode, anchor: anchor ?? today, today, projectId: project?.id ?? null });
  const { from, to, last, current, total, count, ranking } = summary;
  const page = useQuery<CompletedPage>(`history:completed:${from}:${last}`, () => api.views.completed(from, last));
  const entries = page.data?.entries.filter((entry) => !project || entry.projectId === project.id);
  const postponed = entries?.filter((entry) => entry.postponed > 0).length ?? 0;
  const describe = (value: number) => value === 1 ? t("1 concluída") : t("{0} concluídas", [value]);
  const go = (date: string | null) => { setAnchor(date); setDay(null); };
  const pick = (date: string) => { setDay(day === date ? null : date); setAnchor(date); };
  const projectIndex = new Map(activity.projects.map((item, index) => [item.id, index]));

  return (
    <>
      <View style={styles.controls}>
        {Platform.OS === "ios" && (
          <NativeHost matchContents style={styles.mode}>
            <Picker selection={mode} onSelectionChange={(value: HistoryMode) => { setMode(value); setDay(null); }}
              modifiers={[pickerStyle("segmented")]}>
              <SwiftText modifiers={[tag("week")]}>{t("Semana")}</SwiftText>
              <SwiftText modifiers={[tag("month")]}>{t("Mês")}</SwiftText>
            </Picker>
          </NativeHost>
        )}
        {filter}
      </View>

      <View style={[styles.card, styles.summary, cardColors(colors)]} accessibilityLabel={t("Resumo do período")}>
        <View style={styles.period}>
          <RoundButton icon="chevron.left" label={t("Período anterior")} disabled={!summary.previous} onPress={() => go(summary.previous)} />
          <Text style={[styles.periodTitle, { color: colors.text }]} accessibilityRole="header" accessibilityLiveRegion="polite">
            {mode === "week" ? rangeLabel(from, to) : monthTitle(from)}
          </Text>
          <RoundButton icon="chevron.right" label={t("Próximo período")} disabled={current} onPress={() => go(addDays(to, 1))} />
        </View>
        <Text style={[styles.number, { color: colors.text }]}>
          <Text style={[styles.numberValue, { color: colors.text }]}>{total}</Text> {total === 1 ? t("tarefa concluída") : t("tarefas concluídas")}
        </Text>
        <Text style={[styles.note, { color: colors.text2 }]}>{sayPhrase(t, summary.comparison)}</Text>
        {postponed > 0 && <Text style={[styles.note, { color: colors.text2 }]}>
          {postponed === 1 ? t("1 delas tinha sido adiada.") : t("{0} delas tinham sido adiadas.", [postponed])}</Text>}
        <DayBars mode={mode} dates={datesBetween(from, to)} today={today} count={count} describe={describe} selected={day} onPick={pick} />
        <Pressable onPress={() => setDetails((value) => !value)} style={styles.more} accessibilityRole="button"
          accessibilityState={{ expanded: details }}>
          <Text style={[styles.moreText, { color: colors.accentText }]}>{t("Projetos e últimos meses")}</Text>
          <SymbolView name={details ? "chevron.up" : "chevron.down"} size={12} tintColor={colors.accentText} />
        </Pressable>
      </View>

      <Collapse open={details}>
        {ranking.length > 0 && (
          <>
            <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">{t("Por projeto")}</Text>
            <View style={[styles.card, styles.padded, cardColors(colors)]}>
              {ranking.map(({ project: item, count: done, share }) => (
                <View key={item.id} style={styles.rank}>
                  <View style={styles.rankLine}>
                    <Text style={[styles.rankName, { color: colors.text }]} numberOfLines={1}>{projectName(t, item)}</Text>
                    <Text style={[styles.rankCount, { color: colors.text2 }]}>{done}</Text>
                  </View>
                  <View style={[styles.rankTrack, { backgroundColor: colors.hover }]}>
                    <View style={[styles.rankBar, { width: `${share * 100}%`, backgroundColor: historyColor(item, projectIndex.get(item.id) ?? 0) }]} />
                  </View>
                </View>
              ))}
            </View>
          </>
        )}
        <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">{t("Últimos meses")}</Text>
        <View style={[styles.card, styles.padded, cardColors(colors)]}>
          <ActivityGrid start={activity.start} end={today} count={count} describe={describe} selected={day} onPick={pick} />
        </View>
      </Collapse>

      {day && (
        <Pressable onPress={() => setDay(null)} style={[styles.all, { borderColor: colors.line, backgroundColor: colors.surface }]} accessibilityRole="button">
          <Text style={[styles.allText, { color: colors.text }]}>{t("Mostrar o período inteiro")}</Text>
        </Pressable>
      )}
      {!entries || !page.data ? <ActivityIndicator style={styles.loading} color={colors.text2} />
        : <EntryDays entries={day ? entries.filter(({ date }) => date === day) : entries} activity={activity} timezone={page.data.timezone} />}
    </>
  );
}

const cardColors = (colors: Colors) => ({ backgroundColor: colors.surface, borderColor: colors.line });

function RoundButton({ icon, label, disabled, onPress }: { icon: "chevron.left" | "chevron.right"; label: string; disabled: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled }} style={({ pressed }) => [styles.round, { borderColor: colors.line, opacity: disabled ? 0.35 : 1 },
        pressed && { backgroundColor: colors.hover }]}>
      <SymbolView name={icon} size={14} tintColor={colors.text2} />
    </Pressable>
  );
}

/** A bar per day of the period, as `.done-bars`: the week shows each day's count above it and its weekday below. */
function DayBars({ mode, dates, today, count, describe, selected, onPick }: {
  mode: HistoryMode; dates: readonly string[]; today: string; count: (date: string) => number; describe: (count: number) => string;
  selected: string | null; onPick: (date: string) => void;
}) {
  const t = useT();
  const colors = useColors();
  const largest = Math.max(1, ...dates.map(count));
  return (
    <View style={[styles.bars, mode === "month" && styles.barsMonth]} accessibilityLabel={t("Conclusões do período por dia")}>
      {dates.map((date) => {
        const value = count(date);
        const future = date > today;
        const on = selected === date;
        return (
          <Pressable key={date} disabled={future} onPress={() => onPick(date)} style={styles.bar} accessibilityRole="button"
            accessibilityLabel={future ? shortDate(date) : `${shortDate(date)} · ${describe(value)}`} accessibilityState={{ selected: on, disabled: future }}>
            {mode === "week" && <Text style={[styles.barValue, { color: colors.text2 }]}>{future ? "" : value}</Text>}
            <View style={styles.barTrack}>
              <View style={[styles.barFill, { height: Math.max(value ? 3 : 0, (value / largest) * 68),
                backgroundColor: on ? colors.accentText : colors.accent, opacity: selected && !on ? 0.4 : 1 }]} />
            </View>
            <Text style={[styles.barLabel, { color: on ? colors.accentText : colors.text3 }]}>
              {mode === "week" ? weekdayShort(date) : dayOfMonth(date) % 7 === 1 ? dayOfMonth(date) : ""}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const CELL = 11;
const GAP = 3;

/** The map of the last months, as `ActivityMap` on the web: a column per week and a square per day, as many weeks as fit. */
function ActivityGrid({ start, end, count, describe, selected, onPick }: {
  start: string; end: string; count: (date: string) => number; describe: (count: number) => string;
  selected: string | null; onPick: (date: string) => void;
}) {
  const t = useT();
  const colors = useColors();
  const { width } = useWindowDimensions();
  const [pointed, setPointed] = useState<string | null>(null);
  // The card's inner width: the page margins, the card border and its padding.
  const inner = width - 2 * SIZES.pagePad - 2 - 2 * 14;
  const weeks = activityWeeks(start, end, Math.max(1, Math.floor((inner + GAP) / (CELL + GAP))));
  const cell = Math.floor((inner - (weeks.length - 1) * GAP) / weeks.length);
  const fill = (level: number) => level === 0 ? colors.hover : mix(colors.accent, colors.surface, [0, 0.28, 0.5, 0.74, 1][level]!);
  return (
    <View>
      <View style={[styles.months, { height: 14 }]}>
        {weeks.map((week, index) => index > 0 && index < weeks.length - 1 && dayOfMonth(week) <= 7 && (
          <Text key={week} style={[styles.month, { left: index * (cell + GAP), color: colors.text3 }]}>{monthShort(week, false)}</Text>
        ))}
      </View>
      <View style={[styles.grid, { gap: GAP }]} accessibilityLabel={t("Conclusões por dia")}>
        {weeks.map((week) => (
          <View key={week} style={{ gap: GAP }}>
            {Array.from({ length: 7 }, (_, offset) => addDays(week, offset)).map((date) => date > end ? <View key={date} style={{ width: cell, height: cell }} /> : (
              <Pressable key={date} onPress={() => { setPointed(date); onPick(date); }} accessibilityRole="button"
                accessibilityLabel={`${shortDate(date)} · ${describe(count(date))}`} accessibilityState={{ selected: selected === date }}
                style={{ width: cell, height: cell, borderRadius: 2, backgroundColor: fill(activityLevel(count(date), DAY_LEVELS)),
                  borderWidth: selected === date ? 1.5 : 0, borderColor: colors.text }} />
            ))}
          </View>
        ))}
      </View>
      <Text style={[styles.mapFoot, { color: colors.text2 }]}>
        {pointed ? `${shortDate(pointed)} · ${describe(count(pointed))}` : t("Escolha um dia para ver as tarefas dele.")}
      </Text>
    </View>
  );
}

/** `color-mix(in srgb, a share, b)` for two hex colors. */
function mix(a: string, b: string, share: number) {
  const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  if (!/^#[0-9a-f]{6}$/i.test(a) || !/^#[0-9a-f]{6}$/i.test(b)) return a;
  const [left, right] = [channels(a), channels(b)];
  return `#${left.map((value, index) => Math.round(value * share + right[index]! * (1 - share)).toString(16).padStart(2, "0")).join("")}`;
}

function EntryDays({ entries, activity, timezone }: { entries: readonly CompletedEntry[]; activity: Activity; timezone: string }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const open = useOpenTask();
  const historyColor = useHistoryColor();
  if (!entries.length) return <Text style={[styles.empty, { color: colors.text2 }]}>{t("Nenhuma tarefa concluída aqui com esses filtros.")}</Text>;
  const projects = new Map(activity.projects.map((project, index) => [project.id, { project, index }]));
  const recent = (date: string) => date >= addDays(app.reference, -1);
  return entriesByDay(entries).map(([date, items]) => {
    const name = dateLabel(date, app.reference);
    return (
      <View key={date}>
        <View style={styles.dayHead}>
          <Text style={[styles.heading, styles.dayTitle, { color: colors.text }]} accessibilityRole="header">
            {name === shortDate(date) || !recent(date) ? shortDate(date) : `${name} · ${shortDate(date)}`}
          </Text>
          <View style={[styles.count, { backgroundColor: colors.hover }]}><Text style={[styles.countText, { color: colors.text2 }]}>{items.length}</Text></View>
        </View>
        <View style={[styles.card, cardColors(colors)]}>
          {items.map((entry, index) => {
            const found = projects.get(entry.projectId);
            return (
              <Pressable key={`${entry.taskId}:${entry.occurrenceId ?? ""}:${entry.completedAt}`} onPress={() => open({ id: entry.taskId, title: entry.title })}
                style={({ pressed }) => [styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
                  pressed && { backgroundColor: colors.hover }]} accessibilityRole="button">
                <SymbolView name="checkmark.circle.fill" size={20} tintColor={colors.accent} />
                <View style={styles.body}>
                  <Text style={[styles.title, { color: colors.text }]}>{entry.title}</Text>
                  <View style={styles.meta}>
                    <Text style={[styles.metaText, { color: colors.text2 }]}>{formatInstantTime(entry.completedAt, timezone, app.timeFormat)}</Text>
                    {found && <View style={styles.metaItem}>
                      {found.project.isInbox ? <SymbolView name="tray" size={11} tintColor={colors.p4} />
                        : <ProjectGlyph icon={found.project.icon} size={12} color={historyColor(found.project, found.index)} />}
                      <Text style={[styles.metaText, { color: colors.text2 }]} numberOfLines={1}>{projectName(t, found.project)}</Text>
                    </View>}
                    {entry.recurrence && <Text style={[styles.metaText, { color: colors.text2 }]}>{recurrenceLabel(entry.recurrence)}</Text>}
                    {entry.postponed > 0 && <Text style={[styles.metaText, { color: colors.warn }]}>
                      {entry.postponed === 1 ? t("Adiada 1 vez") : t("Adiada {0} vezes", [entry.postponed])}</Text>}
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  });
}

function Postponed({ project, filter }: { project: HistoryProject | undefined; filter: ReactNode }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const query = useQuery<PostponedPage>("history:postponed", () => api.views.postponed());
  /** Tasks that lost their date on this visit, to undo without leaving the list. */
  const [cleared, setCleared] = useState<ReadonlyMap<string, { task: TaskItem; dueDate: string; dueTime: string | null }>>(new Map());
  const [busy, setBusy] = useState(false);
  const tasks = query.data?.tasks.filter(({ task }) => (task.dueDate || cleared.has(task.id)) && (!project || task.projectId === project.id));

  const toggleDate = async (task: TaskItem) => {
    const previous = cleared.get(task.id);
    setBusy(true);
    const saved = await app.run(() => previous
      ? editTask(app.taskContext, previous.task, { dueDate: previous.dueDate, dueTime: previous.dueTime })
      : editTask(app.taskContext, task, { dueDate: null }), { success: previous ? t("Data restaurada") : t("Data removida") });
    setBusy(false);
    if (!saved) return;
    setCleared((all) => {
      const next = new Map(all);
      if (previous) next.delete(task.id);
      else next.set(task.id, { task: saved, dueDate: task.dueDate!, dueTime: task.dueTime });
      return next;
    });
  };

  return (
    <>
      <View style={styles.controls}>{filter}</View>
      <Text style={[styles.intro, { color: colors.text2 }]}>{t("Tarefas abertas que mudaram para uma data posterior duas vezes ou mais.")}</Text>
      {!tasks ? <ActivityIndicator style={styles.loading} color={colors.text2} />
        : !tasks.length ? <EmptyState image="completed">{project ? t("Nada sendo adiado neste projeto.") : t("Nada sendo adiado.")}</EmptyState>
          : <View style={[styles.card, cardColors(colors)]}>
            {tasks.map((item, index) => (
              <PostponedRow key={item.task.id} item={item} first={index === 0} cleared={cleared.has(item.task.id)} busy={busy}
                onToggleDate={() => void toggleDate(item.task)} />
            ))}
          </View>}
    </>
  );
}

function PostponedRow({ item, first, cleared, busy, onToggleDate }: {
  item: PostponedTask; first: boolean; cleared: boolean; busy: boolean; onToggleDate: () => void;
}) {
  const t = useT();
  const colors = useColors();
  const open = useOpenTask();
  const [showDates, setShowDates] = useState(false);
  const { task, postponements } = item;
  const dueDate = cleared ? null : task.dueDate;
  const dates = postponedDates(item, dueDate);
  const project = task.origin?.isInbox ? t("Entrada") : task.origin?.projectName;
  return (
    <View style={[styles.row, styles.postponed, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }]}>
      <Text style={[styles.times, { color: colors.warn }]} accessibilityElementsHidden>{postponements.length}×</Text>
      <View style={styles.body}>
        <Pressable onPress={() => open({ id: task.id, title: task.title })} accessibilityRole="button"
          accessibilityLabel={`${task.title}, ${t("adiada {0} vezes", [postponements.length])}`}>
          <Text style={[styles.title, { color: colors.text }]}>{task.title}</Text>
        </Pressable>
        <Text style={[styles.metaText, { color: colors.text2 }]}>
          {[project, task.recurrence && recurrenceLabel(task.recurrence),
            dueDate ? t("agora para {0}", [shortDate(dueDate)]) : t("sem data"),
            t("a primeira data era {0}", [shortDate(dates[0]!)])].filter(Boolean).join(" · ")}
        </Text>
        <Collapse open={showDates}>
          <View style={styles.dates}>
            {dates.map((date, index) => {
              const now = index === dates.length - 1 && date === dueDate;
              return <Text key={`${index}:${date}`} style={[styles.metaText, now ? { color: colors.text, fontFamily: fonts.semibold }
                : { color: colors.text3, textDecorationLine: "line-through" }]}>{shortDate(date)}</Text>;
            })}
          </View>
        </Collapse>
        <View style={styles.actions}>
          <Pressable onPress={() => setShowDates((value) => !value)} accessibilityRole="button" accessibilityState={{ expanded: showDates }}
            style={[styles.action, { borderColor: colors.line }]}>
            <Text style={[styles.actionText, { color: colors.text }]}>{showDates ? t("Ocultar datas") : t("Ver datas")}</Text>
          </Pressable>
          {/* The repetition depends on the date: to take it away, the recurrence is ended in the detail. */}
          {!task.recurrence && (
            <Pressable onPress={onToggleDate} disabled={busy} accessibilityRole="button"
              style={[styles.action, { borderColor: colors.line, opacity: busy ? 0.5 : 1 }]}>
              <Text style={[styles.actionText, { color: colors.text }]}>{cleared ? t("Desfazer") : t("Tirar a data")}</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { marginTop: 8 },
  loading: { marginTop: 32 },
  controls: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 14, paddingBottom: 4 },
  mode: { flexShrink: 0 },
  card: { borderWidth: 1, borderRadius: SIZES.cardRadius, overflow: "hidden" },
  padded: { padding: 14, gap: 10 },
  summary: { marginTop: 10, padding: 14, gap: 6 },
  period: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  periodTitle: { flex: 1, textAlign: "center", fontFamily: fonts.semibold, fontSize: 15 },
  round: { width: SIZES.control, height: SIZES.control, borderRadius: SIZES.control / 2, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  number: { fontFamily: fonts.text, fontSize: 15 },
  numberValue: { fontFamily: fonts.bold, fontSize: 28 },
  note: { fontFamily: fonts.text, fontSize: 14, lineHeight: 20 },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 6, marginTop: 10 },
  barsMonth: { gap: 2 },
  bar: { flex: 1, alignItems: "center", gap: 4 },
  barValue: { fontFamily: fonts.semibold, fontSize: 11 },
  barTrack: { height: 68, width: "100%", justifyContent: "flex-end", alignItems: "center" },
  barFill: { width: "70%", minWidth: 3, borderRadius: 3 },
  barLabel: { fontFamily: fonts.text, fontSize: 10, height: 13 },
  more: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingTop: 10, minHeight: SIZES.touch },
  moreText: { fontFamily: fonts.semibold, fontSize: 14 },
  heading: { fontFamily: fonts.bold, fontSize: SIZES.sectionTitle, paddingTop: SIZES.sectionTop, paddingBottom: SIZES.sectionBottom, paddingHorizontal: 4 },
  rank: { gap: 4 },
  rankLine: { flexDirection: "row", gap: 8 },
  rankName: { flex: 1, fontFamily: fonts.text, fontSize: 14 },
  rankCount: { fontFamily: fonts.semibold, fontSize: 13 },
  rankTrack: { height: 6, borderRadius: 3, overflow: "hidden" },
  rankBar: { height: 6, borderRadius: 3 },
  months: { position: "relative", marginBottom: 4 },
  month: { position: "absolute", top: 0, fontFamily: fonts.text, fontSize: 10 },
  grid: { flexDirection: "row" },
  mapFoot: { fontFamily: fonts.text, fontSize: 12, marginTop: 8 },
  all: { alignSelf: "flex-start", marginTop: 16, height: SIZES.control, paddingHorizontal: 14, borderRadius: SIZES.control / 2, borderWidth: 1, justifyContent: "center" },
  allText: { fontFamily: fonts.medium, fontSize: 14 },
  empty: { fontFamily: fonts.text, fontSize: 14, textAlign: "center", paddingVertical: 32 },
  dayHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  dayTitle: { flexShrink: 1 },
  count: { minWidth: SIZES.count, height: SIZES.count, borderRadius: SIZES.count / 2, paddingHorizontal: 6, alignItems: "center", justifyContent: "center",
    marginTop: SIZES.sectionTop - SIZES.sectionBottom },
  countText: { fontFamily: fonts.semibold, fontSize: 11 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: SIZES.rowGap, padding: SIZES.rowPad },
  body: { flex: 1, gap: 2 },
  title: { fontFamily: fonts.text, fontSize: SIZES.taskTitle, lineHeight: SIZES.taskTitleLine },
  meta: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 2 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 },
  metaText: { fontFamily: fonts.text, fontSize: SIZES.taskMeta, lineHeight: SIZES.taskMetaLine },
  intro: { fontFamily: fonts.text, fontSize: 14, lineHeight: 20, paddingHorizontal: 4, paddingVertical: 10 },
  postponed: { alignItems: "flex-start" },
  times: { fontFamily: fonts.bold, fontSize: 15, minWidth: 28 },
  dates: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 6 },
  actions: { flexDirection: "row", gap: 8, paddingTop: 8 },
  action: { height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, justifyContent: "center" },
  actionText: { fontFamily: fonts.medium, fontSize: 13 },
});
