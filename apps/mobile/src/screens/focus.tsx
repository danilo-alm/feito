import * as Haptics from "expo-haptics";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Text, TextInput } from "../ui/text";
import Svg, { Circle } from "react-native-svg";
import { focusState, type FocusState } from "@feito/core/domain/focus";
import type { FocusCompletion, FocusHistory, FocusSession, FocusSessionView, SearchResult, TodayView } from "@feito/core/types";
import {
  defaultFocusSettings, focusSettings, maxFocusNoteLength, maxFocusPlanTasks, type FocusPhase, type FocusSettings,
} from "@feito/core/validation/focus";
import { api } from "@feito/ui/client/api";
import { addDays, formatInstantTime, rangeLabel, shortDate, weekday, weekdayShort } from "@feito/ui/client/dates";
import { commandFocus, currentFocusKey, editFocus, removeFocus, startFocus, stepMinutes, useNow } from "@feito/ui/client/focus";
import { useQuery } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { allowNotifications } from "../data/daily-summary";
import { useOpenTask, useStack } from "../routes";
import { Field } from "../ui/field";
import { useT } from "../ui/i18n";
import { EmptyState, Page } from "../ui/page";
import { confirm } from "../ui/prompt";
import { fonts, useColors, useProjectColor } from "../ui/theme";
import { projectTree } from "../data/project-tree";
import { RowIconView, type RowIcon } from "../ui/icons";

export const PHASE_NAMES: Record<FocusPhase, string> = { focus: "Foco", break: "Pausa", longBreak: "Pausa longa" };
const START_LABELS: Record<FocusPhase, string> = { focus: "Começar foco", break: "Começar pausa", longBreak: "Começar pausa longa" };

/** `12:05`, or `1:02:05` past an hour. */
export function clock(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}

/** Whole minutes of focus, as `1 h 05 min` or `25 min`. */
function focusMinutes(ms: number) {
  const minutes = Math.floor(ms / 60_000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min` : `${minutes} min`;
}

export function useCurrentFocus() {
  return useQuery<FocusSessionView>(currentFocusKey, api.focus.current);
}

/** The running session's timer, ticking every second. */
export function useFocusClock(session: FocusSession | null | undefined) {
  const now = useNow(1000, !!session);
  return session ? focusState(session, now) : undefined;
}

/** What a row or the sidebar shows of the running session: time left, the overtime, or the pause. */
export function focusClockText(t: ReturnType<typeof useT>, state: FocusState) {
  if (state.status === "waiting") return `+${clock(state.overtimeMs)}`;
  return clock(state.remainingMs) + (state.status === "paused" ? ` · ${t("pausado")}` : "");
}

const ALERT_ID = "feito-focus";

/**
 * Sound and notification when a phase reaches its length, as the desktop's `FocusAlerts`. iOS stops the app
 * in the background, so the end of the running phase is a local notification scheduled ahead, moved or
 * withdrawn whenever the session changes.
 */
export function useFocusAlerts() {
  const t = useT();
  const { data } = useCurrentFocus();
  const session = data?.session;
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Notifications.cancelScheduledNotificationAsync(ALERT_ID).catch(() => undefined);
      if (!session || cancelled) return;
      const state = focusState(session, Date.now());
      if (state.status !== "running" || !(await allowNotifications()) || cancelled) return;
      const focus = state.phase === "focus";
      await Notifications.scheduleNotificationAsync({
        identifier: ALERT_ID,
        content: {
          title: focus ? t("Foco concluído") : t("Pausa concluída"),
          body: focus ? t("Hora de uma pausa. Ela começa quando você clicar.") : t("Hora de voltar ao foco. Ele começa quando você clicar."),
          sound: "default",
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(Date.now() + state.remainingMs) },
      });
    })().catch(() => undefined);
    return () => { cancelled = true; };
  }, [session, t]);
}

// The lengths last used on this device, as the web keeps them in `feito.focus-settings`.
const SETTINGS_KEY = "feito.focus-settings";
function savedSettings(): FocusSettings {
  try {
    const parsed = focusSettings.safeParse(JSON.parse(SecureStore.getItem(SETTINGS_KEY) ?? "null"));
    if (parsed.success) return parsed.data;
  } catch {
    // Without storage, each start begins from the defaults.
  }
  return defaultFocusSettings;
}

/** Foco, as the desktop's page: the running session with its plan, or how to start one, and the week's history. */
export function FocusScreen({ route }: { route: { params?: { projectId?: string } } }) {
  const t = useT();
  const colors = useColors();
  const stack = useStack();
  const current = useCurrentFocus();
  const view = current.data;
  const session = view?.session;
  const scope = session?.scope;
  const project = scope?.kind === "project" ? view?.projects.find(({ id }) => id === scope.projectId) : undefined;
  return (
    <Page refreshing={current.loading && !!view} onRefresh={() => void current.reload()}>
      {!view ? (current.error
        ? <EmptyState image="connection" title={t("Não foi possível carregar.")}>{t("Puxe para tentar de novo.")}</EmptyState>
        : <ActivityIndicator style={styles.loading} color={colors.text2} />)
        : !session ? <FocusStart projectId={route.params?.projectId} /> : (
          <>
            <FocusTimer session={session} onEnded={(ended) => stack.navigate("FocusSession", { id: ended.id })} />
            <Heading>{scope?.kind === "tasks" ? t("Plano") : scope?.kind === "project"
              ? (project?.isInbox ? t("Entrada") : project?.name ?? t("Projeto")) : t("Sessão livre")}</Heading>
            <FocusPlan view={view} />
            <FocusCompletions view={view} />
          </>
        )}
      <History />
    </Page>
  );
}

function Heading({ children, count }: { children: ReactNode; count?: number }) {
  const colors = useColors();
  return (
    <View style={styles.heading}>
      <Text style={[styles.headingText, { color: colors.text }]} accessibilityRole="header">{children}</Text>
      {count !== undefined && (
        <View style={[styles.count, { backgroundColor: colors.accentSoft }]}>
          <Text style={[styles.countText, { color: colors.accentText }]}>{count}</Text>
        </View>
      )}
    </View>
  );
}

function Card({ children }: { children: ReactNode }) {
  const colors = useColors();
  return <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>{children}</View>;
}

function Button({ label, icon, kind = "plain", disabled, onPress }: {
  label: string; icon?: SFSymbol; kind?: "primary" | "plain" | "danger"; disabled?: boolean; onPress: () => void;
}) {
  const colors = useColors();
  const background = kind === "primary" ? colors.accent : colors.surface;
  const color = kind === "primary" ? colors.onAccent : kind === "danger" ? colors.late : colors.text;
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.button, { backgroundColor: background, borderColor: kind === "primary" ? colors.accent : colors.lineStrong },
        pressed && { opacity: 0.75 }, disabled && { opacity: 0.5 }]}>
      {icon && <SymbolView name={icon} size={15} tintColor={color} weight="semibold" />}
      <Text style={[styles.buttonText, { color }]}>{label}</Text>
    </Pressable>
  );
}

/** The ring with the time left and its controls. Nothing starts on its own: each phase waits for a tap. */
function FocusTimer({ session, onEnded }: { session: FocusSession; onEnded: (session: FocusSession) => void }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const state = useFocusClock(session)!;
  const [busy, setBusy] = useState(false);
  const send = async (command: "pause" | "resume" | "next" | "end") => {
    setBusy(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const saved = await app.run(() => commandFocus(session, command));
    setBusy(false);
    if (command === "end" && saved) onEnded(saved);
  };
  const progress = state.durationMs ? 1 - state.remainingMs / state.durationMs : 1;
  const radius = 88;
  const length = 2 * Math.PI * radius;
  const ring = state.phase === "focus" ? colors.accent : colors.accentText;
  const status = state.status === "waiting" ? (state.phase === "focus" ? t("Foco concluído") : t("Pausa concluída"))
    : state.status === "paused" ? t("Pausado")
      : state.phase === "focus" ? t("Ciclo {0} de {1}", [state.cycle, session.settings.longBreakEvery]) : t(PHASE_NAMES[state.phase]);
  return (
    <View style={styles.timer}>
      <View style={styles.ring} accessible accessibilityRole="timer"
        accessibilityLabel={`${t(PHASE_NAMES[state.phase])}, ${focusClockText(t, state)}, ${status}`}>
        <Svg width={220} height={220} viewBox="0 0 200 200">
          <Circle cx={100} cy={100} r={radius} stroke={colors.line} strokeWidth={8} fill="none" />
          <Circle cx={100} cy={100} r={radius} stroke={ring} strokeWidth={8} fill="none" strokeLinecap="round"
            strokeDasharray={length} strokeDashoffset={length * (1 - Math.min(1, progress))} transform="rotate(-90 100 100)" />
        </Svg>
        <View style={styles.ringText}>
          <Text style={[styles.phase, { color: colors.text2 }]}>{t(PHASE_NAMES[state.phase])}</Text>
          <Text style={[styles.clock, { color: colors.text }]}>
            {state.status === "waiting" ? `+${clock(state.overtimeMs)}` : clock(state.remainingMs)}
          </Text>
          <Text style={[styles.status, { color: colors.text2 }]}>{status}</Text>
        </View>
      </View>
      {state.status === "waiting" && (
        <Text style={[styles.hint, { color: colors.text2 }]}>{t("O tempo a mais aparece só como informação e não conta como foco.")}</Text>
      )}
      <View style={styles.actions}>
        {state.status === "waiting" ? (
          <Button kind="primary" icon="play.fill" label={t(START_LABELS[state.nextPhase])} disabled={busy} onPress={() => void send("next")} />
        ) : state.status === "paused" ? (
          <Button kind="primary" icon="play.fill" label={t("Retomar")} disabled={busy} onPress={() => void send("resume")} />
        ) : (
          <Button icon="pause.fill" label={t("Pausar")} disabled={busy} onPress={() => void send("pause")} />
        )}
        {state.status === "running" && (
          <Button label={state.phase === "focus" ? t("Encerrar este foco") : t("Pular pausa")} disabled={busy} onPress={() => void send("next")} />
        )}
        <Button kind="danger" icon="xmark" label={t("Encerrar sessão")} disabled={busy} onPress={() => void send("end")} />
      </View>
      <Text style={[styles.tally, { color: colors.text2 }]}>
        {state.pomodoros === 1 ? t("1 pomodoro") : t("{0} pomodoros", [state.pomodoros])} · {t("{0} de foco", [focusMinutes(state.focusedMs)])}
      </Text>
    </View>
  );
}

/** The session's plan: the chosen tasks, or the open tasks of the project. */
function FocusPlan({ view }: { view: FocusSessionView }) {
  const t = useT();
  const colors = useColors();
  const open = useOpenTask();
  if (!view.plan.length) return null;
  return (
    <Card>
      {view.plan.map((task, index) => {
        const done = task.status === "completed";
        return (
          <Pressable key={task.id} onPress={() => open(task)} accessibilityRole="button"
            accessibilityLabel={done ? `${task.title}, ${t("concluída")}` : task.title}
            style={({ pressed }) => [styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
              pressed && { backgroundColor: colors.hover }]}>
            <SymbolView name={done ? "checkmark.circle.fill" : "circle"} size={18} tintColor={done ? colors.accentText : colors.text3} />
            <Text style={[styles.rowText, { color: done ? colors.text2 : colors.text }, done && styles.done]} numberOfLines={2}>{task.title}</Text>
          </Pressable>
        );
      })}
    </Card>
  );
}

function CompletionList({ items, timezone, empty }: { items: readonly FocusCompletion[]; timezone: string; empty: string }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  if (!items.length) return <Text style={[styles.hint, styles.left, { color: colors.text2 }]}>{empty}</Text>;
  return (
    <Card>
      {items.map((item, index) => (
        <View key={`${item.taskId}:${item.occurrenceId ?? ""}`}
          style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }]}>
          <SymbolView name="checkmark.circle" size={18} tintColor={colors.accentText} />
          <Text style={[styles.rowText, { color: colors.text }]} numberOfLines={2}>
            {item.title}{item.subtask ? <Text style={{ color: colors.text2 }}>{` · ${t("subtarefa")}`}</Text> : null}
          </Text>
          <Text style={[styles.meta, { color: colors.text2 }]}>{formatInstantTime(item.completedAt, timezone, app.timeFormat)}</Text>
        </View>
      ))}
    </Card>
  );
}

/** Tasks completed during the session, split between the plan and what came up. */
function FocusCompletions({ view }: { view: FocusSessionView }) {
  const t = useT();
  const planned = view.completions.filter(({ planned }) => planned);
  const outside = view.completions.filter(({ planned }) => !planned);
  const free = view.session?.scope.kind === "free";
  return (
    <>
      {!free && <>
        <Heading count={planned.length}>{t("Do plano")}</Heading>
        <CompletionList items={planned} timezone={view.timezone} empty={t("Nenhuma tarefa do plano concluída ainda.")} />
      </>}
      <Heading count={outside.length}>{free ? t("Concluídas") : t("Fora do plano")}</Heading>
      <CompletionList items={outside} timezone={view.timezone} empty={t("Nenhuma.")} />
    </>
  );
}

type Scope = "free" | "project" | "tasks";
const SCOPES: readonly Scope[] = ["free", "project", "tasks"];
const SCOPE_LABELS: Record<Scope, string> = { tasks: "Tarefas", project: "Projeto", free: "Livre" };
type DurationKey = "focusMinutes" | "breakMinutes" | "longBreakMinutes";
const DURATIONS: readonly { key: DurationKey; label: string; max: number }[] = [
  { key: "focusMinutes", label: "Foco", max: 180 },
  { key: "breakMinutes", label: "Pausa", max: 60 },
  { key: "longBreakMinutes", label: "Pausa longa", max: 90 },
];

/** “Começar foco”, as the desktop's dialog: what to work on and the lengths of focus and breaks. */
function FocusStart({ projectId: initialProject }: { projectId?: string }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const projectColor = useProjectColor();
  const [scope, setScope] = useState<Scope>(initialProject ? "project" : "free");
  const [picked, setPicked] = useState<{ id: string; title: string }[]>([]);
  const [projectId, setProjectId] = useState(initialProject ?? "");
  const [settings, setSettings] = useState<FocusSettings>(savedSettings);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const query = text.trim();
  const today = useQuery<TodayView>(scope === "tasks" ? "focus:today" : null, () => api.views.today());
  const search = useQuery<SearchResult>(scope === "tasks" && query ? `focus:search:${query}` : null,
    () => api.search({ text: query, limit: 20 }));
  useEffect(() => { if (initialProject) { setScope("project"); setProjectId(initialProject); } }, [initialProject]);

  const nav = app.nav;
  const source = query ? search.data?.results : today.data && [...today.data.overdue, ...today.data.today];
  const listed = (source ?? []).filter((task) => task.status === "active").map(({ id, title }) => ({ id, title }));
  const candidates = query ? listed : [...picked, ...listed.filter((task) => !picked.some(({ id }) => id === task.id))];
  const toggle = (task: { id: string; title: string }) => {
    void Haptics.selectionAsync();
    setPicked((items) => items.some(({ id }) => id === task.id)
      ? items.filter(({ id }) => id !== task.id) : items.length >= maxFocusPlanTasks ? items : [...items, task]);
  };
  const ready = scope === "free" || (scope === "tasks" ? picked.length > 0 : !!projectId);
  const projects = nav ? [
    { id: nav.inbox.projectId, name: t("Entrada"), count: nav.inbox.activeCount, depth: 0, icon: "tray" as RowIcon, tint: colors.text2 },
    ...projectTree(nav.projects).map(({ project, depth }, index) => ({
      id: project.id, name: project.name, count: project.activeCount, depth, icon: { project: project.icon } as RowIcon, tint: projectColor(project.color, index),
    })),
  ] : [];

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try { SecureStore.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* Only the memory of the lengths is lost. */ }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await app.run(() => startFocus({
      settings,
      scope: scope === "tasks" ? { kind: "tasks", taskIds: picked.map(({ id }) => id) }
        : scope === "project" ? { kind: "project", projectId } : { kind: "free" },
    }));
    setBusy(false);
  };

  const count = picked.length === 1 ? t("1 escolhida") : t("{0} escolhidas", [picked.length]);
  return (
    <View>
      <Text style={[styles.lead, { color: colors.text2 }]}>{t("Escolha no que vai trabalhar e por quanto tempo.")}</Text>
      <View style={[styles.segments, { backgroundColor: colors.hover }]} accessibilityRole="tablist">
        {SCOPES.map((value) => {
          const on = scope === value;
          return (
            <Pressable key={value} onPress={() => { void Haptics.selectionAsync(); setScope(value); }} accessibilityRole="tab"
              accessibilityState={{ selected: on }} style={[styles.segment, on && [styles.segmentOn, { backgroundColor: colors.surface }]]}>
              <Text style={[styles.segmentText, { color: on ? colors.text : colors.text2, fontFamily: on ? fonts.semibold : fonts.medium }]}>
                {t(SCOPE_LABELS[value])}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {scope === "tasks" && <>
        <Field icon="magnifyingglass" value={text} onChangeText={setText} placeholder={t("Buscar tarefas em qualquer lista")}
          accessibilityLabel={t("Buscar tarefas")} autoCorrect={false} style={styles.search} />
        <View style={styles.listHead}>
          <Text style={[styles.small, { color: colors.text2 }]}>{query ? t("Resultados") : t("De Hoje")}</Text>
          <Text style={[styles.small, { color: colors.text2 }]}>{count}</Text>
        </View>
        {candidates.length ? (
          <Card>
            {candidates.map((task, index) => {
              const on = picked.some(({ id }) => id === task.id);
              return (
                <Pressable key={task.id} onPress={() => toggle(task)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                  style={({ pressed }) => [styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
                    pressed && { backgroundColor: colors.hover }]}>
                  <SymbolView name={on ? "checkmark.circle.fill" : "circle"} size={20} tintColor={on ? colors.accentText : colors.text3} />
                  <Text style={[styles.rowText, { color: colors.text }]} numberOfLines={2}>{task.title}</Text>
                </Pressable>
              );
            })}
          </Card>
        ) : source ? (
          <Text style={[styles.hint, styles.left, { color: colors.text2 }]}>
            {query ? t("Nenhuma tarefa aberta encontrada.") : t("Nada para hoje. Busque uma tarefa ou escolha um projeto.")}
          </Text>
        ) : <ActivityIndicator style={styles.loading} color={colors.text2} />}
      </>}

      {scope === "project" && <>
        <View style={styles.listHead}><Text style={[styles.small, { color: colors.text2 }]}>{t("Projeto")}</Text></View>
        <Card>
          {projects.map((project, index) => {
            const on = projectId === project.id;
            return (
              <Pressable key={project.id} onPress={() => { void Haptics.selectionAsync(); setProjectId(project.id); }}
                accessibilityRole="radio" accessibilityState={{ checked: on }}
                style={({ pressed }) => [styles.row, { paddingLeft: 14 + project.depth * 18 },
                  index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }, pressed && { backgroundColor: colors.hover }]}>
                <RowIconView icon={project.icon} tint={project.tint} />
                <Text style={[styles.rowText, { color: colors.text }]} numberOfLines={1}>{project.name}</Text>
                <Text style={[styles.meta, { color: colors.text2 }]}>{project.count === 1 ? t("1 aberta") : t("{0} abertas", [project.count])}</Text>
                <SymbolView name="checkmark" size={14} weight="semibold" tintColor={on ? colors.accentText : "transparent"} />
              </Pressable>
            );
          })}
        </Card>
        <Text style={[styles.hint, styles.left, { color: colors.text2 }]}>{t("Inclui as tarefas abertas dos subprojetos, na ordem do projeto.")}</Text>
      </>}

      <View style={styles.listHead}><Text style={[styles.small, { color: colors.text2 }]}>{t("Tempo")}</Text></View>
      <Card>
        {DURATIONS.map(({ key, label, max }, index) => (
          <View key={key} style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }]}>
            <Text style={[styles.rowText, { color: colors.text }]}>{t(label)}</Text>
            <Stepper label={t(label)} value={settings[key]} max={max}
              onChange={(value) => setSettings((current) => ({ ...current, [key]: value }))} />
          </View>
        ))}
      </Card>
      <Text style={[styles.hint, styles.left, { color: colors.text2 }]}>
        {t("Você foca pelo tempo escolhido e depois faz uma pausa curta. A cada {0} focos, a pausa é longa. Ao fim de cada fase, um som e uma notificação avisam, e você começa a próxima quando quiser.", [settings.longBreakEvery])}
      </Text>
      <View style={styles.start}>
        <Button kind="primary" icon="play.fill" label={t("Começar {0} min", [settings.focusMinutes])} disabled={!ready || busy} onPress={() => void submit()} />
      </View>
    </View>
  );
}

/** − minutes +, in steps of 5 from 5 up, as the desktop's `DurationField`. */
function Stepper({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (value: number) => void }) {
  const t = useT();
  const colors = useColors();
  const step = (direction: 1 | -1) => {
    void Haptics.selectionAsync();
    onChange(stepMinutes(value, direction, max));
  };
  const round = (icon: SFSymbol, disabled: boolean, onPress: () => void, name: string) => (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} accessibilityRole="button" accessibilityLabel={name}
      style={({ pressed }) => [styles.step, { borderColor: colors.lineStrong }, pressed && { backgroundColor: colors.hover }, disabled && { opacity: 0.4 }]}>
      <SymbolView name={icon} size={13} weight="semibold" tintColor={colors.text} />
    </Pressable>
  );
  return (
    <View style={styles.stepper} accessible accessibilityRole="adjustable" accessibilityLabel={label}
      accessibilityValue={{ text: `${value} min` }} accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={({ nativeEvent }) => step(nativeEvent.actionName === "increment" ? 1 : -1)}>
      {round("minus", value <= 1, () => step(-1), t("Diminuir {0}", [label]))}
      <Text style={[styles.minutes, { color: colors.text }]}>{value} min</Text>
      {round("plus", value >= max, () => step(1), t("Aumentar {0}", [label]))}
    </View>
  );
}

const weekOf = (date: string) => addDays(date, -((weekday(date) + 6) % 7));

/** The week's sessions: focus per day in bars, and each session, which opens its summary. */
function History() {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const stack = useStack();
  const today = app.reference;
  const [from, setFrom] = useState(() => weekOf(today));
  const to = addDays(from, 6);
  const last = to < today ? to : today;
  const query = useQuery<FocusHistory>(`focus:history:${from}:${last}`, () => api.focus.history(from, last));
  const now = useNow(30_000);
  const sessions = query.data?.sessions;
  const timezone = query.data?.timezone ?? app.me.preferences.timezone;
  const civil = (instant: string) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date(instant));
  const states = new Map(sessions?.map((session) => [session.id, focusState(session, now)]));
  const byDay = new Map<string, number>();
  for (const session of sessions ?? []) {
    const date = civil(session.startedAt);
    byDay.set(date, (byDay.get(date) ?? 0) + states.get(session.id)!.focusedMs);
  }
  const dates = Array.from({ length: 7 }, (_, index) => addDays(from, index));
  const largest = Math.max(60_000, ...byDay.values());
  const total = [...byDay.values()].reduce((sum, value) => sum + value, 0);
  const pomodoros = [...states.values()].reduce((sum, state) => sum + state.pomodoros, 0);
  const arrow = (icon: SFSymbol, label: string, disabled: boolean, onPress: () => void) => (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={8} accessibilityRole="button" accessibilityLabel={label}
      style={disabled && { opacity: 0.35 }}>
      <SymbolView name={icon} size={15} weight="semibold" tintColor={colors.text2} />
    </Pressable>
  );
  return (
    <View>
      <View style={styles.historyHead}>
        <Text style={[styles.headingText, { color: colors.text }]} accessibilityRole="header">{t("Histórico")}</Text>
        <View style={styles.period}>
          {arrow("chevron.left", t("Semana anterior"), false, () => setFrom(addDays(from, -7)))}
          <Text style={[styles.small, { color: colors.text2 }]} accessibilityLiveRegion="polite">{rangeLabel(from, to)}</Text>
          {arrow("chevron.right", t("Próxima semana"), to >= today, () => setFrom(addDays(from, 7)))}
        </View>
      </View>
      {!sessions ? <ActivityIndicator style={styles.loading} color={colors.text2} /> : <>
        <Text style={[styles.week, { color: colors.text2 }]}>
          <Text style={{ color: colors.text, fontFamily: fonts.semibold }}>{focusMinutes(total)}</Text> {t("de foco")} · {pomodoros === 1 ? t("1 pomodoro") : t("{0} pomodoros", [pomodoros])}
        </Text>
        <View style={styles.bars} accessibilityLabel={t("Foco por dia")}>
          {dates.map((date) => {
            const value = byDay.get(date) ?? 0;
            return (
              <View key={date} style={styles.bar} accessible accessibilityLabel={`${shortDate(date)} · ${focusMinutes(value)}`}>
                <Text style={[styles.barValue, { color: colors.text2 }]}>{date > today ? "" : Math.floor(value / 60_000)}</Text>
                <View style={[styles.barFill, { height: Math.max(2, value / largest * 68), backgroundColor: value ? colors.accent : colors.line }]} />
                <Text style={[styles.barLabel, { color: colors.text2 }]}>{weekdayShort(date)}</Text>
              </View>
            );
          })}
        </View>
        {!sessions.length ? <Text style={[styles.hint, { color: colors.text2 }]}>{t("Nenhuma sessão nesta semana.")}</Text> : (
          <Card>
            {sessions.map((session, index) => {
              const state = states.get(session.id)!;
              const done = session.completions.length;
              const planned = session.completions.filter(({ planned }) => planned).length;
              return (
                <Pressable key={session.id} onPress={() => stack.navigate("FocusSession", { id: session.id })} accessibilityRole="button"
                  style={({ pressed }) => [styles.session, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
                    pressed && { backgroundColor: colors.hover }]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.rowText, { color: colors.text }]}>
                      {shortDate(civil(session.startedAt))} · {formatInstantTime(session.startedAt, timezone, app.timeFormat)}–{session.endedAt
                        ? formatInstantTime(session.endedAt, timezone, app.timeFormat) : t(PHASE_NAMES[state.phase])}
                    </Text>
                    <Text style={[styles.meta, { color: colors.text2 }]}>
                      {focusMinutes(state.focusedMs)} · {state.pomodoros === 1 ? t("1 pomodoro") : t("{0} pomodoros", [state.pomodoros])}
                      {" · "}{done === 1 ? t("1 concluída") : t("{0} concluídas", [done])}
                      {session.scope.kind !== "free" && done > 0 && ` (${t("{0} do plano", [planned])})`}
                    </Text>
                    {!!session.note && <Text style={[styles.meta, { color: colors.text2 }]} numberOfLines={2}>{session.note}</Text>}
                  </View>
                  <SymbolView name="chevron.right" size={12} weight="semibold" tintColor={colors.text3} />
                </Pressable>
              );
            })}
          </Card>
        )}
      </>}
    </View>
  );
}

/** Resumo da sessão: time, pomodoros, completions and a note, as the desktop's summary dialog. */
export function FocusSessionScreen({ route }: { route: { params: { id: string } } }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const stack = useStack();
  const id = route.params.id;
  const query = useQuery<FocusSessionView>(`focus:session:${id}`, () => api.focus.get(id));
  const view = query.data?.session?.id === id ? query.data : undefined;
  const session = view?.session;
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => setNote(session?.note ?? ""), [session?.id, session?.note]);
  const state = session ? focusState(session, Date.now()) : undefined;
  const changed = !!session && note.trim() !== session.note;

  const save = async () => {
    if (!session || !changed) return;
    setSaving(true);
    await app.run(() => editFocus(session.id, { revision: session.revision, note: note.trim() }), { success: t("Nota salva") });
    setSaving(false);
  };
  const remove = async () => {
    if (!session) return;
    const ok = await confirm(t("Excluir esta sessão?"), t("As tarefas continuam concluídas. Só o registro da sessão sai do histórico."), t("Excluir sessão"), true);
    if (ok && await app.run(() => removeFocus(session.id, session.revision).then(() => true), { success: t("Sessão excluída") })) stack.goBack();
  };

  if (!view || !session || !state) {
    return (
      <Page>
        {query.error ? <EmptyState image="connection" title={t("Não foi possível carregar.")}>{t("Puxe para tentar de novo.")}</EmptyState>
          : <ActivityIndicator style={styles.loading} color={colors.text2} />}
      </Page>
    );
  }
  const number = (value: string | number, label: string) => (
    <View style={[styles.number, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <Text style={[styles.numberValue, { color: colors.text }]}>{value}</Text>
      <Text style={[styles.meta, { color: colors.text2 }]}>{label}</Text>
    </View>
  );
  return (
    <Page>
      <Text style={[styles.lead, { color: colors.text2 }]}>
        {formatInstantTime(session.startedAt, view.timezone, app.timeFormat)}–{session.endedAt ? formatInstantTime(session.endedAt, view.timezone, app.timeFormat) : t("agora")}
      </Text>
      <View style={styles.numbers}>
        {number(state.pomodoros, state.pomodoros === 1 ? t("pomodoro") : t("pomodoros"))}
        {number(focusMinutes(state.focusedMs), t("de foco"))}
        {number(view.completions.length, view.completions.length === 1 ? t("tarefa concluída") : t("tarefas concluídas"))}
      </View>
      <FocusCompletions view={view} />
      <View style={styles.listHead}><Text style={[styles.small, { color: colors.text2 }]}>{t("Nota")}</Text></View>
      <TextInput value={note} onChangeText={setNote} multiline maxLength={maxFocusNoteLength}
        placeholder={t("Como foi? O que ficou para depois?")} placeholderTextColor={colors.text3} selectionColor={colors.accent}
        accessibilityLabel={t("Nota")}
        style={[styles.note, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.lineStrong }]} />
      <View style={styles.actions}>
        <Button kind="primary" label={t("Salvar")} disabled={!changed || saving} onPress={() => void save()} />
        <Button kind="danger" icon="trash" label={t("Excluir sessão")} onPress={() => void remove()} />
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: 24 },
  lead: { fontFamily: fonts.text, fontSize: 15, lineHeight: 21, paddingHorizontal: 4, marginTop: 4 },
  heading: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 22, paddingBottom: 8, paddingHorizontal: 4 },
  headingText: { fontFamily: fonts.bold, fontSize: 15 },
  count: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: "center", justifyContent: "center" },
  countText: { fontFamily: fonts.semibold, fontSize: 11 },
  card: { borderRadius: 14, borderWidth: 1, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 48, paddingVertical: 10 },
  rowText: { flex: 1, fontFamily: fonts.medium, fontSize: 15 },
  done: { textDecorationLine: "line-through" },
  meta: { fontFamily: fonts.text, fontSize: 13 },
  small: { fontFamily: fonts.semibold, fontSize: 12 },
  hint: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18, textAlign: "center", paddingHorizontal: 8, paddingVertical: 8 },
  left: { textAlign: "left", paddingHorizontal: 4 },
  timer: { alignItems: "center", gap: 14, paddingTop: 8 },
  ring: { width: 220, height: 220, alignItems: "center", justifyContent: "center" },
  ringText: { position: "absolute", alignItems: "center", gap: 2 },
  phase: { fontFamily: fonts.semibold, fontSize: 14 },
  clock: { fontFamily: fonts.semibold, fontSize: 44, fontVariant: ["tabular-nums"] },
  status: { fontFamily: fonts.text, fontSize: 13 },
  actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8, marginTop: 12 },
  button: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 42, paddingHorizontal: 16, borderRadius: 21, borderWidth: 1 },
  buttonText: { fontFamily: fonts.semibold, fontSize: 15 },
  tally: { fontFamily: fonts.text, fontSize: 13 },
  segments: { flexDirection: "row", borderRadius: 12, padding: 3, marginTop: 14 },
  segment: { flex: 1, minHeight: 36, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  segmentOn: { shadowColor: "#000", shadowOpacity: 0.1, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } },
  segmentText: { fontSize: 14 },
  search: { marginTop: 14 },
  listHead: { flexDirection: "row", justifyContent: "space-between", paddingTop: 18, paddingBottom: 6, paddingHorizontal: 4 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 10 },
  step: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  minutes: { minWidth: 62, textAlign: "center", fontFamily: fonts.semibold, fontSize: 15, fontVariant: ["tabular-nums"] },
  start: { alignItems: "center", marginTop: 16 },
  historyHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 30, paddingBottom: 6, paddingHorizontal: 4 },
  period: { flexDirection: "row", alignItems: "center", gap: 12 },
  week: { fontFamily: fonts.text, fontSize: 14, paddingHorizontal: 4 },
  bars: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", height: 120, paddingVertical: 10, paddingHorizontal: 4 },
  bar: { flex: 1, alignItems: "center", justifyContent: "flex-end", gap: 4 },
  barValue: { fontFamily: fonts.text, fontSize: 11 },
  barFill: { width: 18, borderRadius: 5 },
  barLabel: { fontFamily: fonts.medium, fontSize: 11 },
  session: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  numbers: { flexDirection: "row", gap: 8, marginTop: 14 },
  number: { flex: 1, borderRadius: 14, borderWidth: 1, padding: 12, gap: 2 },
  numberValue: { fontFamily: fonts.bold, fontSize: 20 },
  note: { minHeight: 96, borderWidth: 1, borderRadius: 14, padding: 12, fontFamily: fonts.text, fontSize: 15, textAlignVertical: "top" },
});
