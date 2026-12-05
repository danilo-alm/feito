"use client";

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { focusState, type FocusState } from "@feito/core/domain/focus";
import type { FocusCompletion, FocusSession, FocusSessionView, ProjectSummary, TaskItem, TodayView } from "@feito/core/types";
import { defaultFocusSettings, maxFocusNoteLength, maxFocusPlanTasks, type FocusPhase, type FocusSettings } from "@feito/core/validation/focus";
import { api } from "../client/api";
import {
  commandFocus, currentFocusKey, editFocus, notifyFocus, playFocusChime, removeFocus, startFocus, useNow,
} from "../client/focus";
import { intlLocale } from "../client/locale";
import { useQuery } from "../client/store";
import { Link, usePathname } from "../navigation";
import { useApp } from "./app";
import { IconCheck, IconCheckCircle, IconChevronRight, IconFocus, IconInbox, IconPause, IconPlay, IconX } from "./icons";
import { useT } from "./language";
import { ProjectGlyph } from "./project-style";
import { SidebarName } from "./sidebar-resize";
import { Dialog, ReadFallback, useToast } from "./ui";

/** What the start dialog comes filled with: a task from its menu, or the project on screen. */
export type FocusDefaults = { tasks?: { id: string; title: string }[]; projectId?: string };

export const PHASE_NAMES: Record<FocusPhase, string> = { focus: "Foco", break: "Pausa", longBreak: "Pausa longa" };
const START_LABELS: Record<FocusPhase, string> = { focus: "Começar foco", break: "Começar pausa", longBreak: "Começar pausa longa" };
const CYCLES: readonly FocusSettings[] = [
  { ...defaultFocusSettings, focusMinutes: 15, breakMinutes: 3 },
  defaultFocusSettings,
  { ...defaultFocusSettings, focusMinutes: 50, breakMinutes: 10, longBreakMinutes: 20 },
];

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
  const { data } = useCurrentFocus();
  const state = useFocusClock(data?.session);
  return (
    <Link href="/focus" className={`nav${active ? " on" : ""}`} aria-current={active ? "page" : undefined}>
      <IconFocus /><SidebarName>{t("Foco")}</SidebarName>
      {state && <span className={`count focus-nav-clock${state.status === "waiting" ? " due" : ""}`}
        aria-label={`${t(PHASE_NAMES[state.phase])}: ${clockText(t, state)}`}>{clockText(t, state)}</span>}
    </Link>
  );
}

/** Row of the mobile Browse tab, with the same live timer. */
export function FocusBrowseRow() {
  const t = useT();
  const { data } = useCurrentFocus();
  const state = useFocusClock(data?.session);
  return (
    <li>
      <Link href="/focus" className="b-row">
        <span className="b-ico"><IconFocus /></span>
        <span className="b-name">{t("Foco")}</span>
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

/** “Começar foco”: what to work on and the length of the cycle. */
export function FocusStartDialog({ defaults, onClose }: { defaults: FocusDefaults | null; onClose: () => void }) {
  const t = useT();
  const app = useApp();
  const open = defaults !== null;
  const [scope, setScope] = useState<Scope>("tasks");
  const [picked, setPicked] = useState<{ id: string; title: string }[]>([]);
  const [projectId, setProjectId] = useState("");
  const [cycle, setCycle] = useState(1);
  const [busy, setBusy] = useState(false);
  const today = useQuery<TodayView>(open && scope === "tasks" ? "focus:today" : null, () => api.views.today());
  const current = useCurrentFocus(open);

  useEffect(() => {
    if (!defaults) return;
    setPicked(defaults.tasks ?? []);
    setProjectId(defaults.projectId ?? "");
    setScope(defaults.tasks?.length ? "tasks" : defaults.projectId ? "project" : "tasks");
  }, [defaults]);

  const projects: Pick<ProjectSummary, "id" | "name">[] = app.nav
    ? [{ id: app.nav.inbox.projectId, name: t("Entrada") }, ...app.nav.projects] : [];
  const candidates = [...picked, ...(today.data ? [...today.data.overdue, ...today.data.today] : [])
    .filter((task) => task.status === "active" && !picked.some(({ id }) => id === task.id))
    .map(({ id, title }) => ({ id, title }))];
  const toggle = (task: { id: string; title: string }) => setPicked((items) => items.some(({ id }) => id === task.id)
    ? items.filter(({ id }) => id !== task.id) : items.length >= maxFocusPlanTasks ? items : [...items, task]);
  const ready = scope === "free" || (scope === "tasks" ? picked.length > 0 : !!projectId);

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const started = await app.run(() => startFocus({
      settings: CYCLES[cycle],
      scope: scope === "tasks" ? { kind: "tasks", taskIds: picked.map(({ id }) => id) }
        : scope === "project" ? { kind: "project", projectId } : { kind: "free" },
    }));
    setBusy(false);
    if (started) onClose();
  };

  const scopes: [Scope, string][] = [["tasks", t("Tarefas")], ["project", t("Projeto")], ["free", t("Livre")]];
  return (
    <Dialog open={open} onClose={onClose} title={t("Começar foco")} footer={(
      <>
        <button type="button" className="btn ghost" onClick={onClose}>{t("Cancelar")}</button>
        <button type="button" className="btn primary" disabled={!ready || busy} onClick={() => void submit()}>
          <IconPlay />{t("Começar foco")}
        </button>
      </>
    )}>
      <div className="dialog-b focus-start">
        <fieldset>
          <legend className="lbl">{t("No que você vai trabalhar?")}</legend>
          <div className="seg compact" role="radiogroup" aria-label={t("No que você vai trabalhar?")}>
            {scopes.map(([value, label]) => (
              <button key={value} type="button" role="radio" aria-checked={scope === value}
                className={`seg-o${scope === value ? " on" : ""}`} onClick={() => setScope(value)}>{label}</button>
            ))}
          </div>
        </fieldset>
        {scope === "tasks" && (
          <div className="focus-pick" role="group" aria-label={t("Tarefas do plano")}>
            {candidates.map((task) => {
              const checked = picked.some(({ id }) => id === task.id);
              return (
                <label key={task.id} className="focus-pick-row">
                  <input type="checkbox" checked={checked} onChange={() => toggle(task)} />
                  <span>{task.title}</span>
                </label>
              );
            })}
            {!candidates.length && (today.data
              ? <p className="hint">{t("Nada para hoje. Use “Focar nesta tarefa” no menu de uma tarefa, ou escolha um projeto.")}</p>
              : <ReadFallback error={today.error} loading={today.loading} onRetry={today.reload} />)}
          </div>
        )}
        {scope === "project" && (
          <div className="field">
            <label htmlFor="focus-project">{t("Projeto")}</label>
            <select id="focus-project" className="input" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
              <option value="" disabled>{t("Escolha um projeto")}</option>
              {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
            <p className="hint">{t("As tarefas dos subprojetos também contam.")}</p>
          </div>
        )}
        {scope === "free" && <p className="hint">{t("Sem plano: tudo o que você concluir durante a sessão aparece no resumo.")}</p>}
        <fieldset>
          <legend className="lbl">{t("Ciclo")}</legend>
          <div className="seg compact" role="radiogroup" aria-label={t("Ciclo")}>
            {CYCLES.map((settings, index) => (
              <button key={settings.focusMinutes} type="button" role="radio" aria-checked={cycle === index}
                className={`seg-o${cycle === index ? " on" : ""}`} onClick={() => setCycle(index)}>
                {t("{0} min + {1}", [settings.focusMinutes, settings.breakMinutes])}
              </button>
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
        {!view || !session || !state ? <ReadFallback error={query.error} loading={query.loading} onRetry={query.reload} /> : <>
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
    <div className="empty focus-empty">
      <IconFocus />
      <strong>{t("Nenhuma sessão de foco em andamento")}</strong>
      {t("Escolha tarefas ou um projeto e trabalhe em ciclos de foco e pausa.")}
      <div><button type="button" className="btn primary" aria-keyshortcuts="F" onClick={() => app.openFocus()}>
        <IconPlay />{t("Começar foco")}</button></div>
      {children}
    </div>
  );
}
