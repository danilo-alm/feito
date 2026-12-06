"use client";

import { ListSkeleton, Skeleton, SkeletonBlock } from "./skeleton";
import { FocusSkeleton } from "../screens/skeletons";
import { useEffect, useEffectEvent, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { focusState, type FocusState } from "@feito/core/domain/focus";
import type { FocusCompletion, FocusSession, FocusSessionView, ProjectSummary, SearchResult, TaskItem, TodayView } from "@feito/core/types";
import {
  defaultFocusSettings, focusSettings, maxFocusNoteLength, maxFocusPlanTasks, type FocusPhase, type FocusSettings,
} from "@feito/core/validation/focus";
import { api } from "../client/api";
import {
  commandFocus, currentFocusKey, editFocus, notifyFocus, playFocusChime, removeFocus, startFocus, stepMinutes, useNow,
} from "../client/focus";
import { intlLocale } from "../client/locale";
import { useQuery } from "../client/store";
import { Link, usePathname } from "../navigation";
import { useApp } from "./app";
import {
  IconCheck, IconCheckCircle, IconChevronRight, IconFocus, IconInbox, IconHelp, IconMinus, IconPause, IconPlay, IconPlus, IconSearch, IconX,
} from "./icons";
import { useContentResize } from "./motion";
import { useT } from "./language";
import { ProjectGlyph } from "./project-style";
import { SidebarName } from "./sidebar-resize";
import { Dialog, ReadFallback, useIsMobile, useToast } from "./ui";
import { EmptyState } from "./empty-state";

/** What the start dialog comes filled with: a task from its menu, or the project on screen. */
export type FocusDefaults = { tasks?: { id: string; title: string }[]; projectId?: string };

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
export function focusMinutes(ms: number) {
  const minutes = Math.floor(ms / 60_000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min` : `${minutes} min`;
}

export const timeOfDay = (instant: string, timezone: string) =>
  new Intl.DateTimeFormat(intlLocale(), { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(new Date(instant));

export function useCurrentFocus(enabled = true) {
  return useQuery<FocusSessionView>(enabled ? currentFocusKey : null, api.focus.current);
}

/** The timer of the running session, ticking every second. */
export function useFocusClock(session: FocusSession | null | undefined) {
  const now = useNow(1000, !!session);
  return session ? focusState(session, now) : undefined;
}

/** What the clock shows: time left, the overtime while waiting, or the pause. */
function clockText(t: ReturnType<typeof useT>, state: FocusState) {
  if (state.status === "waiting") return `+${clock(state.overtimeMs)}`;
  return clock(state.remainingMs) + (state.status === "paused" ? ` · ${t("pausado")}` : "");
}

function statusLine(t: ReturnType<typeof useT>, state: FocusState, settings: FocusSettings) {
  if (state.status === "waiting") return state.phase === "focus" ? t("Foco concluído") : t("Pausa concluída");
  if (state.status === "paused") return t("Pausado");
  return state.phase === "focus" ? t("Ciclo {0} de {1}", [state.cycle, settings.longBreakEvery]) : t(PHASE_NAMES[state.phase]);
}

/** Large timer with its controls. Nothing starts on its own: each phase waits for the click. */
export function FocusTimer({ session, onEnded }: { session: FocusSession; onEnded: (session: FocusSession) => void }) {
  const t = useT();
  const app = useApp();
  const state = useFocusClock(session)!;
  const [busy, setBusy] = useState(false);
  const send = async (command: "pause" | "resume" | "next" | "end") => {
    setBusy(true);
    const saved = await app.run(() => commandFocus(session, command));
    setBusy(false);
    if (command === "end" && saved) onEnded(saved);
  };
  const progress = state.durationMs ? 1 - state.remainingMs / state.durationMs : 1;
  const radius = 88;
  const length = 2 * Math.PI * radius;
  return (
    <section className="focus-timer" data-phase={state.phase} data-status={state.status} aria-labelledby="focus-phase">
      <div className="focus-ring">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <circle cx="100" cy="100" r={radius} className="focus-ring-track" />
          <circle cx="100" cy="100" r={radius} className="focus-ring-fill" strokeDasharray={length}
            strokeDashoffset={length * (1 - Math.min(1, progress))} />
        </svg>
        <div className="focus-ring-text">
          <span id="focus-phase" className="focus-phase">{t(PHASE_NAMES[state.phase])}</span>
          <span className="focus-clock" role="timer" aria-live="off">{state.status === "waiting" ? `+${clock(state.overtimeMs)}` : clock(state.remainingMs)}</span>
          <span className="focus-status" aria-live="polite">{statusLine(t, state, session.settings)}</span>
        </div>
      </div>
      {state.status === "waiting" && (
        <p className="hint focus-overtime">{t("O tempo a mais aparece só como informação e não conta como foco.")}</p>
      )}
      <div className="focus-actions">
        {state.status === "waiting" ? (
          <button type="button" className="btn primary" disabled={busy} onClick={() => void send("next")}>
            <IconPlay />{t(START_LABELS[state.nextPhase])}
          </button>
        ) : state.status === "paused" ? (
          <button type="button" className="btn primary" disabled={busy} onClick={() => void send("resume")}><IconPlay />{t("Retomar")}</button>
        ) : (
          <button type="button" className="btn" disabled={busy} onClick={() => void send("pause")}><IconPause />{t("Pausar")}</button>
        )}
        {state.status === "running" && (
          <button type="button" className="btn ghost" disabled={busy} onClick={() => void send("next")}>
            {state.phase === "focus" ? t("Encerrar este foco") : t("Pular pausa")}
          </button>
        )}
        <button type="button" className="btn ghost" disabled={busy} onClick={() => void send("end")}><IconX />{t("Encerrar sessão")}</button>
      </div>
      <p className="focus-tally">
        {state.pomodoros === 1 ? t("1 pomodoro") : t("{0} pomodoros", [state.pomodoros])} · {t("{0} de foco", [focusMinutes(state.focusedMs)])}
      </p>
    </section>
  );
}

/** Sidebar entry with the live timer, so the session stays in sight on every screen. */
export function FocusNavItem({ active }: { active: boolean }) {
  const t = useT();
  const { data, error } = useCurrentFocus();
  const state = useFocusClock(data?.session);
  return (
    <Link href="/focus" className={`nav${active ? " on" : ""}`} aria-current={active ? "page" : undefined}>
      <IconFocus /><SidebarName>{t("Foco")}</SidebarName>
      {!data && !error && <div className="count" aria-hidden="true"><Skeleton><SkeletonBlock width={35} /></Skeleton></div>}
      {state && <span className={`count focus-nav-clock${state.status === "waiting" ? " due" : ""}`}
        aria-label={`${t(PHASE_NAMES[state.phase])}: ${clockText(t, state)}`}>{clockText(t, state)}</span>}
    </Link>
  );
}

/** Row of the mobile Browse tab, with the same live timer. */
export function FocusBrowseRow() {
  const t = useT();
  const { data, error } = useCurrentFocus();
  const state = useFocusClock(data?.session);
  return (
    <li>
      <Link href="/focus" className="b-row">
        <span className="b-ico"><IconFocus /></span>
        <span className="b-name">{t("Foco")}</span>
        {!data && !error && <div className="b-count" aria-hidden="true"><Skeleton><SkeletonBlock width={35} /></Skeleton></div>}
        {state && <span className={`b-count focus-nav-clock${state.status === "waiting" ? " due" : ""}`}>{clockText(t, state)}</span>}
        <IconChevronRight className="b-chev" />
      </Link>
    </li>
  );
}

/** “Focar” in the top bar: starts a session, or goes to the running one. */
export function FocusButton() {
  const t = useT();
  const app = useApp();
  const pathname = usePathname();
  const { data } = useCurrentFocus();
  const state = useFocusClock(data?.session);
  if (state) {
    return (
      <Link href="/focus" className="btn ghost focus-top" data-status={state.status}>
        <IconFocus />{clockText(t, state)}
      </Link>
    );
  }
  const projectId = /^\/projects\/([^/]+)$/.exec(pathname)?.[1];
  return (
    <button type="button" className="btn ghost" aria-keyshortcuts="F" data-tooltip={t("Começar foco (F)")}
      onClick={() => app.openFocus(projectId ? { projectId } : {})}><IconFocus />{t("Focar")}</button>
  );
}

/** Sound and notification when a phase reaches its length. Each device warns once per phase it saw running. */
export function FocusAlerts() {
  const t = useT();
  const toast = useToast();
  const { data } = useCurrentFocus();
  const session = data?.session;
  const warned = useRef(new Set<string>());
  const warn = useEffectEvent((current: FocusSession) => {
    const state = focusState(current, Date.now());
    const key = `${current.id}:${state.segment}`;
    if (state.status !== "waiting" || warned.current.has(key)) return;
    warned.current.add(key);
    const focus = state.phase === "focus";
    const title = focus ? t("Foco concluído") : t("Pausa concluída");
    const body = focus ? t("Hora de uma pausa. Ela começa quando você clicar.") : t("Hora de voltar ao foco. Ele começa quando você clicar.");
    playFocusChime();
    void notifyFocus({ title, body });
    toast(title);
  });
  useEffect(() => {
    if (!session) return;
    const state = focusState(session, Date.now());
    if (state.status !== "running") return;
    const timer = window.setTimeout(() => warn(session), state.remainingMs + 50);
    return () => window.clearTimeout(timer);
  }, [session]);
  return null;
}

type Scope = "tasks" | "project" | "free";
type PlanTask = { id: string; title: string; projectId: string };
type DurationKey = "focusMinutes" | "breakMinutes" | "longBreakMinutes";

/** Limits of each length, the same the session contract accepts. */
const DURATIONS: readonly { key: DurationKey; label: string; max: number }[] = [
  { key: "focusMinutes", label: "Foco", max: 180 },
  { key: "breakMinutes", label: "Pausa", max: 60 },
  { key: "longBreakMinutes", label: "Pausa longa", max: 90 },
];
const SETTINGS_KEY = "feito.focus-settings";
const SCOPES: readonly Scope[] = ["free", "project", "tasks"];
const SCOPE_LABELS: Record<Scope, string> = { tasks: "Tarefas", project: "Projeto", free: "Livre" };

/** Lengths last used on this device. Settings that no longer pass the contract fall back to the defaults. */
function savedSettings(): FocusSettings {
  try {
    const parsed = focusSettings.safeParse(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null"));
    if (parsed.success) return parsed.data;
  } catch {
    // Without storage, each dialog starts from the defaults.
  }
  return defaultFocusSettings;
}

function saveSettings(settings: FocusSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // The session starts all the same; only the memory of the lengths is lost.
  }
}

/** One digit of the minutes, rolled in from below when the value grows and from above when it shrinks. */
function Reel({ digit, direction }: { digit: string; direction: 1 | -1 }) {
  const [state, setState] = useState({ digit, previous: null as string | null, direction, turn: 0 });
  if (state.digit !== digit) setState({ digit, previous: state.digit, direction, turn: state.turn + 1 });
  const style = { "--dir": state.direction } as CSSProperties;
  return (
    <span className="focus-reel" style={style}>
      {state.previous !== null && <span key={`out-${state.turn}`} className="focus-reel-out">{state.previous}</span>}
      <span key={`in-${state.turn}`} className={state.turn ? "focus-reel-in" : undefined}>{state.digit}</span>
    </span>
  );
}

/** The minutes as rolling digits, keyed from the right so the units keep their reel when a digit is added. */
function MinutesRoll({ value }: { value: number }) {
  const [last, setLast] = useState({ value, direction: 1 as 1 | -1 });
  if (last.value !== value) setLast({ value, direction: value > last.value ? 1 : -1 });
  const digits = [...String(value)];
  return (
    <span className="focus-roll" aria-hidden="true">
      {digits.map((digit, index) => <Reel key={digits.length - index} digit={digit} direction={last.direction} />)}
    </span>
  );
}

function DurationField({ id, label, value, max, onChange }: {
  id: string; label: string; value: number; max: number; onChange: (value: number) => void;
}) {
  const t = useT();
  const [text, setText] = useState(String(value));
  // While the person types, the field shows the text itself; otherwise the digits roll.
  const [typing, setTyping] = useState(false);
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const parsed = Number.parseInt(text, 10);
    const next = Number.isFinite(parsed) ? Math.min(max, Math.max(1, parsed)) : value;
    setText(String(next));
    setTyping(false);
    if (next !== value) onChange(next);
  };
  const step = (direction: 1 | -1) => {
    setTyping(false);
    onChange(stepMinutes(value, direction, max));
  };
  return (
    <div className="focus-duration">
      <label htmlFor={id}>{t(label)}</label>
      <button type="button" className="focus-step" aria-label={t("Diminuir {0}", [t(label)])}
        disabled={value <= 1} onClick={() => step(-1)}><IconMinus /></button>
      <span className="focus-minutes">
        <span className="focus-dial" data-typing={typing || undefined}>
          <input id={id} type="text" inputMode="numeric" autoComplete="off" value={text}
            onChange={(event) => {
              setTyping(true);
              setText(event.target.value.replace(/\D/g, "").slice(0, 3));
            }} onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === "Enter") commit();
              if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                event.preventDefault();
                step(event.key === "ArrowUp" ? 1 : -1);
              }
            }} />
          {!typing && <MinutesRoll value={value} />}
        </span>
        <span aria-hidden="true">min</span>
      </span>
      <button type="button" className="focus-step" aria-label={t("Aumentar {0}", [t(label)])}
        disabled={value >= max} onClick={() => step(1)}><IconPlus /></button>
    </div>
  );
}

/** Projects in sidebar order, each with its depth under the parent. */
function projectTree(projects: readonly ProjectSummary[]) {
  const children = new Map<string | null, ProjectSummary[]>();
  const ids = new Set(projects.map(({ id }) => id));
  for (const project of projects) {
    const parent = project.parentId && ids.has(project.parentId) ? project.parentId : null;
    children.set(parent, [...children.get(parent) ?? [], project]);
  }
  const rows: { project: ProjectSummary; depth: number }[] = [];
  const visit = (parent: string | null, depth: number) => {
    for (const project of children.get(parent) ?? []) {
      rows.push({ project, depth });
      visit(project.id, depth + 1);
    }
  };
  visit(null, 0);
  return rows;
}

/** “Começar foco”: what to work on and the lengths of focus and breaks. */
export function FocusStartDialog({ defaults, onClose }: { defaults: FocusDefaults | null; onClose: () => void }) {
  const t = useT();
  const app = useApp();
  const mobile = useIsMobile();
  const open = defaults !== null;
  const panel = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const [scope, setScope] = useState<Scope>("free");
  const [picked, setPicked] = useState<PlanTask[]>([]);
  const [projectId, setProjectId] = useState("");
  const [settings, setSettings] = useState<FocusSettings>(defaultFocusSettings);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const query = text.trim();
  const today = useQuery<TodayView>(open && scope === "tasks" ? "focus:today" : null, () => api.views.today());
  const search = useQuery<SearchResult>(open && scope === "tasks" && query ? `focus:search:${query}` : null,
    () => api.search({ text: query, limit: 20 }));
  const current = useCurrentFocus(open);

  useEffect(() => {
    if (!defaults) return;
    setPicked((defaults.tasks ?? []).map((task) => ({ projectId: "", ...task })));
    setProjectId(defaults.projectId ?? "");
    setScope(defaults.tasks?.length ? "tasks" : defaults.projectId ? "project" : "free");
    setSettings(savedSettings());
    setText("");
  }, [defaults]);

  const nav = app.nav;
  const projectName = (id: string) => id === nav?.inbox.projectId ? t("Entrada") : nav?.projects.find((project) => project.id === id)?.name;
  const loading = query ? search : today;
  const fresh = query ? search.data?.results : today.data && [...today.data.overdue, ...today.data.today];
  // While a search loads, the last list stays on screen so the dialog does not jump to the loading state and back.
  const shown = useRef(fresh);
  if (fresh) shown.current = fresh;
  const source = fresh ?? (loading.error ? undefined : shown.current);
  const listed = (source ?? []).filter((task) => task.status === "active").map(({ id, title, projectId }) => ({ id, title, projectId }));
  const candidates = query ? listed : [...picked, ...listed.filter((task) => !picked.some(({ id }) => id === task.id))];
  // Each new list, empty state or loading state of the search also resizes the dialog with animation.
  const tasksContent = candidates.length ? candidates.map(({ id }) => id).join(",") : source ? "empty" : loading.error ? "error" : "loading";
  useContentResize(panel, open, scope === "tasks" ? `tasks:${tasksContent}` : scope);
  const toggle = (task: PlanTask) => setPicked((items) => items.some(({ id }) => id === task.id)
    ? items.filter(({ id }) => id !== task.id) : items.length >= maxFocusPlanTasks ? items : [...items, task]);
  const ready = scope === "free" || (scope === "tasks" ? picked.length > 0 : !!projectId);
  const projects = nav ? [
    { id: nav.inbox.projectId, name: t("Entrada"), count: nav.inbox.activeCount, depth: 0, inbox: true },
    ...projectTree(nav.projects).map(({ project, depth }) => ({ id: project.id, name: project.name, count: project.activeCount, depth, inbox: false })),
  ] : [];

  const choose = (next: Scope, focusTab = false) => {
    setScope(next);
    if (focusTab) tabs.current[SCOPES.indexOf(next)]?.focus();
  };
  const onTabKey = (event: KeyboardEvent) => {
    const index = SCOPES.indexOf(scope);
    const moves: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: SCOPES.length - 1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    choose(SCOPES[(moves[event.key] + SCOPES.length) % SCOPES.length], true);
  };
  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    saveSettings(settings);
    const started = await app.run(() => startFocus({
      settings,
      scope: scope === "tasks" ? { kind: "tasks", taskIds: picked.map(({ id }) => id) }
        : scope === "project" ? { kind: "project", projectId } : { kind: "free" },
    }));
    setBusy(false);
    if (started) onClose();
  };

  const count = picked.length === 1 ? t("1 escolhida") : t("{0} escolhidas", [picked.length]);
  return (
    <Dialog open={open} onClose={onClose} title={t("Começar foco")} panelRef={panel} className="focus-start-dialog" footer={(
      <>
        {!mobile && <span className="focus-key hint"><kbd className="kbd">F</kbd>{t("abre esta janela")}</span>}
        <button type="button" className="btn ghost" onClick={onClose}>{t("Cancelar")}</button>
        <button type="button" className="btn primary" disabled={!ready || busy} onClick={() => void submit()}>
          <IconPlay />{t("Começar {0} min", [settings.focusMinutes])}
        </button>
      </>
    )}>
      <div className="dialog-b focus-start">
        <p className="sub">{t("Escolha no que vai trabalhar e por quanto tempo.")}</p>
        <div className="focus-tabs" role="tablist" aria-label={t("No que você vai trabalhar?")}
          style={{ "--tab-i": SCOPES.indexOf(scope) } as CSSProperties} onKeyDown={onTabKey}>
          <span className="focus-tab-ind" aria-hidden="true" />
          {SCOPES.map((value, index) => (
            <button key={value} ref={(node) => { tabs.current[index] = node; }} type="button" role="tab" id={`focus-tab-${value}`}
              aria-selected={scope === value} aria-controls={value === "free" ? undefined : "focus-scope"} tabIndex={scope === value ? 0 : -1}
              data-autofocus={scope === value || undefined}
              className="focus-tab" onClick={() => choose(value)}>{t(SCOPE_LABELS[value])}</button>
          ))}
        </div>

        {scope !== "free" && <div key={scope} id="focus-scope" role="tabpanel" aria-labelledby={`focus-tab-${scope}`} className="focus-scope">
          {scope === "tasks" && <>
            <label className="focus-search">
              <IconSearch />
              <input type="search" value={text} placeholder={t("Buscar tarefas em qualquer lista")} aria-label={t("Buscar tarefas")}
                onChange={(event) => setText(event.target.value)} />
            </label>
            <div className="focus-list-h">
              <span>{query ? t("Resultados") : t("De Hoje")}</span>
              <span>{count}</span>
            </div>
            {candidates.length ? (
              <div className="focus-list" role="group" aria-label={t("Tarefas do plano")}>
                {candidates.map((task) => {
                  const checked = picked.some(({ id }) => id === task.id);
                  const name = task.projectId ? projectName(task.projectId) : undefined;
                  return (
                    <label key={task.id} className="focus-opt" data-on={checked || undefined}>
                      <input type="checkbox" checked={checked} onChange={() => toggle(task)} />
                      <span className="focus-opt-name">{task.title}</span>
                      {name && <span className="focus-opt-meta">
                        {task.projectId === nav?.inbox.projectId ? <IconInbox /> : <ProjectGlyph id={task.projectId} />}<span>{name}</span>
                      </span>}
                    </label>
                  );
                })}
              </div>
            ) : source
              ? <p className="focus-free">{query ? t("Nenhuma tarefa aberta encontrada.")
                : t("Nada para hoje. Busque uma tarefa ou escolha um projeto.")}</p>
              : <ReadFallback error={loading.error} loading={loading.loading} onRetry={loading.reload} skeleton={<ListSkeleton kind="menu" rows={3} />} />}
          </>}

          {scope === "project" && <>
            <div className="focus-list-h" id="focus-project-h"><span>{t("Projeto")}</span></div>
            {!nav && <ReadFallback {...app.navRead} skeleton={<ListSkeleton kind="menu" rows={3} />} />}
            <div className="focus-list" role="radiogroup" aria-labelledby="focus-project-h">
              {projects.map((project) => {
                const checked = projectId === project.id;
                return (
                  <button key={project.id} type="button" role="radio" aria-checked={checked} className="focus-opt"
                    data-on={checked || undefined} style={{ "--depth": project.depth } as CSSProperties}
                    onClick={() => setProjectId(project.id)}>
                    {project.inbox ? <IconInbox /> : <ProjectGlyph id={project.id} />}
                    <span className="focus-opt-name">{project.name}</span>
                    <span className="focus-opt-meta">{project.count === 1 ? t("1 aberta") : t("{0} abertas", [project.count])}</span>
                    <IconCheck className="focus-opt-check" />
                  </button>
                );
              })}
            </div>
            <p className="hint">{t("Inclui as tarefas abertas dos subprojetos, na ordem do projeto.")}</p>
          </>}
        </div>}

        <fieldset className="focus-time">
          <legend className="focus-list-h focus-time-h">
            {t("Tempo")}
            <button type="button" className="focus-help" data-tooltip-tap aria-label={t("Como funciona o Pomodoro")}
              data-tooltip={t("Você foca pelo tempo escolhido e depois faz uma pausa curta. A cada {0} focos, a pausa é longa. Ao fim de cada fase, um som e uma notificação avisam, e você começa a próxima quando quiser.", [settings.longBreakEvery])}>
              <IconHelp />
            </button>
          </legend>
          <div className="focus-durations">
            {DURATIONS.map(({ key, label, max }) => (
              <DurationField key={key} id={`focus-${key}`} label={label} value={settings[key]} max={max}
                onChange={(value) => setSettings((current) => ({ ...current, [key]: value }))} />
            ))}
          </div>
        </fieldset>
        {current.data?.session && <p className="hint">{t("A sessão em andamento será encerrada.")}</p>}
      </div>
    </Dialog>
  );
}

function CompletionList({ items, timezone, empty }: { items: readonly FocusCompletion[]; timezone: string; empty: string }) {
  const t = useT();
  if (!items.length) return <p className="hint">{empty}</p>;
  return (
    <ul className="focus-done">
      {items.map((item) => (
        <li key={`${item.taskId}:${item.occurrenceId ?? ""}`}>
          <IconCheckCircle /><span>{item.title}</span>
          {item.subtask && <span className="sub">{t("subtarefa")}</span>}
          <time dateTime={item.completedAt}>{timeOfDay(item.completedAt, timezone)}</time>
        </li>
      ))}
    </ul>
  );
}

/** Tasks completed during the session, split between the plan and what came up. */
export function FocusCompletions({ view }: { view: FocusSessionView }) {
  const t = useT();
  const planned = view.completions.filter(({ planned }) => planned);
  const outside = view.completions.filter(({ planned }) => !planned);
  const free = view.session?.scope.kind === "free";
  return (
    <>
      {!free && <>
        <h3 className="sec-h">{t("Do plano")}<span className="count">{planned.length}</span></h3>
        <CompletionList items={planned} timezone={view.timezone} empty={t("Nenhuma tarefa do plano concluída ainda.")} />
      </>}
      <h3 className="sec-h">{free ? t("Concluídas") : t("Fora do plano")}<span className="count">{outside.length}</span></h3>
      <CompletionList items={outside} timezone={view.timezone} empty={t("Nenhuma.")} />
    </>
  );
}

/** Plan of the session: the chosen tasks or the open tasks of the project. */
export function FocusPlan({ view }: { view: FocusSessionView }) {
  const t = useT();
  const app = useApp();
  if (!view.plan.length) return null;
  const project = (task: TaskItem) => view.projects.find(({ id }) => id === task.projectId);
  return (
    <ul className="focus-plan" aria-label={t("Plano")}>
      {view.plan.map((task) => {
        const origin = project(task);
        return (
          <li key={task.id} data-done={task.status === "completed" || undefined}>
            <button type="button" className="focus-plan-task" onClick={() => app.openTask(task.id, view.plan.map(({ id }) => id))}>
              {task.status === "completed" ? <IconCheck /> : origin?.isInbox ? <IconInbox /> : <ProjectGlyph id={task.projectId} />}
              <span>{task.title}</span>
              {task.status === "completed" && <span className="sr-only">{t("concluída")}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Summary of an ended session: time, pomodoros, completions and a note. */
export function FocusSummaryDialog({ sessionId, onClose }: { sessionId: string | null; onClose: () => void }) {
  const t = useT();
  const app = useApp();
  const query = useQuery<FocusSessionView>(sessionId ? `focus:session:${sessionId}` : null, () => api.focus.get(sessionId!));
  const view = query.data?.session?.id === sessionId ? query.data : undefined;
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
    const ok = await app.confirm({
      title: t("Excluir esta sessão?"), body: t("As tarefas continuam concluídas. Só o registro da sessão sai do histórico."),
      confirmLabel: t("Excluir sessão"), danger: true,
    });
    if (ok && await app.run(() => removeFocus(session.id, session.revision).then(() => true), { success: t("Sessão excluída") })) onClose();
  };

  return (
    <Dialog open={sessionId !== null} onClose={onClose} title={t("Resumo da sessão")} footer={session && (
      <>
        <button type="button" className="btn ghost focus-delete" onClick={() => void remove()}>{t("Excluir sessão")}</button>
        <button type="button" className="btn primary" onClick={() => void (changed ? save().then(onClose) : onClose())} disabled={saving}>
          {changed ? t("Salvar e fechar") : t("Fechar")}
        </button>
      </>
    )}>
      <div className="dialog-b focus-summary">
        {!view || !session || !state ? <ReadFallback error={query.error} loading={query.loading} onRetry={query.reload} skeleton={<FocusSkeleton />} /> : <>
          <p className="focus-summary-when">
            {timeOfDay(session.startedAt, view.timezone)}–{session.endedAt ? timeOfDay(session.endedAt, view.timezone) : t("agora")}
          </p>
          <div className="focus-summary-numbers">
            <p><strong>{state.pomodoros}</strong> {state.pomodoros === 1 ? t("pomodoro") : t("pomodoros")}</p>
            <p><strong>{focusMinutes(state.focusedMs)}</strong> {t("de foco")}</p>
            <p><strong>{view.completions.length}</strong> {view.completions.length === 1 ? t("tarefa concluída") : t("tarefas concluídas")}</p>
          </div>
          <FocusCompletions view={view} />
          <div className="field">
            <label htmlFor="focus-note">{t("Nota")}</label>
            <textarea id="focus-note" className="input focus-note" rows={3} maxLength={maxFocusNoteLength} value={note}
              placeholder={t("Como foi? O que ficou para depois?")} onChange={(event) => setNote(event.target.value)} />
          </div>
        </>}
      </div>
    </Dialog>
  );
}

export function FocusEmpty({ children }: { children?: ReactNode }) {
  const t = useT();
  const app = useApp();
  return (
    <EmptyState image="focus" className="focus-empty" title={t("Nenhuma sessão de foco em andamento")}>
      {t("Escolha tarefas ou um projeto e trabalhe em ciclos de foco e pausa.")}
      <div><button type="button" className="btn primary" aria-keyshortcuts="F" onClick={() => app.openFocus()}>
        <IconPlay />{t("Começar foco")}</button></div>
      {children}
    </EmptyState>
  );
}
