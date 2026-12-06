import { Temporal } from "@js-temporal/polyfill";
import { civilDateIn } from "../domain/history";
import {
  applyFocusCommand, compareFocusSessions, endFocusSession, isFocusActive, type FocusCommand, type FocusSession,
} from "../domain/focus";
import { compareProjects, isActive, type Project, type Task } from "../domain/product";
import type {
  FocusCompletion, FocusHistory, FocusSession as FocusSessionDto, FocusSessionSummary, FocusSessionView, HistoryProject,
} from "../types";
import type { EditFocusInput, StartFocusInput } from "../validation/focus";
import { ApiError, notFound } from "./errors";
import { historyCompletions } from "./history";
import { taskItemsWithOrigin } from "./product-dto";
import { requireRevision, validation } from "./product-rules";
import type { FocusContext, FocusPort, HistoryView } from "./port";

const MAX_RANGE_DAYS = 31;
/** Most open tasks a project plan lists. */
const maxProjectPlan = 100;

export function focusDto({ id, revision, data }: FocusSession): FocusSessionDto {
  return { id, revision, ...data };
}

function stateChanged(): never {
  throw new ApiError(409, "FOCUS_STATE_CHANGED", "A sessão de foco mudou em outro aparelho.");
}

function historyProjects(view: HistoryView): HistoryProject[] {
  return [...view.projects.values()]
    .sort((a, b) => Number(b.isInbox) - Number(a.isInbox) || compareProjects(a, b))
    .map(({ id, isInbox, data: { name, color, icon, archived } }) => ({ id, name, color, icon, isInbox, archived }));
}

/** The project and every project below it. */
function projectSubtree(projects: ReadonlyMap<string, Project>, rootId: string) {
  const ids = new Set<string>();
  for (const project of projects.values()) {
    const seen = new Set<string>();
    let current: Project | undefined = project;
    while (current && !seen.has(current.id)) {
      if (current.id === rootId) {
        ids.add(project.id);
        break;
      }
      seen.add(current.id);
      current = current.data.parentId ? projects.get(current.data.parentId) : undefined;
    }
  }
  return ids;
}

function planMatcher(session: FocusSession, view: HistoryView) {
  const { scope } = session.data;
  if (scope.kind === "free") return () => false;
  if (scope.kind === "project") {
    const projects = projectSubtree(view.projects, scope.projectId);
    return (task: Task) => projects.has(task.projectId);
  }
  const planned = new Set(scope.taskIds);
  return (task: Task) => {
    const seen = new Set<string>();
    let current: Task | undefined = task;
    while (current && !seen.has(current.id)) {
      if (planned.has(current.id)) return true;
      seen.add(current.id);
      current = current.parentId ? view.tasks.get(current.parentId) : undefined;
    }
    return false;
  };
}

/** Completions recorded between the start and the end of the session, oldest first. */
function sessionCompletions(view: HistoryView, session: FocusSession, now: number): FocusCompletion[] {
  const start = Date.parse(session.data.startedAt);
  const end = session.data.endedAt ? Date.parse(session.data.endedAt) : now;
  const planned = planMatcher(session, view);
  const result: FocusCompletion[] = [];
  for (const entry of historyCompletions(view)) {
    const instant = Date.parse(entry.completedAt);
    if (instant < start || instant > end) continue;
    const task = view.tasks.get(entry.taskId)!;
    result.push({
      taskId: entry.taskId, occurrenceId: entry.occurrenceId, title: entry.title, projectId: entry.projectId,
      completedAt: entry.completedAt, planned: planned(task), subtask: task.parentId !== null,
    });
  }
  return result.sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt) || a.taskId.localeCompare(b.taskId));
}

function sessionWrite(session: FocusSession, data: FocusSession["data"]): FocusSession {
  return { ...session, revision: session.revision + 1, data };
}

export function createFocusService<Access>(port: FocusPort<Access>) {
  const { allocateId, readFocusSessions, mutateFocus, readHistory, readTaskView } = port;

  function existing({ session }: FocusContext) {
    if (!session) throw notFound();
    return session;
  }

  async function plan(access: Access, session: FocusSession, view: HistoryView, completions: FocusCompletion[]) {
    const { scope } = session.data;
    if (scope.kind === "free") return [];
    const projects = scope.kind === "project" ? projectSubtree(view.projects, scope.projectId) : undefined;
    const done = new Set(completions.map(({ taskId }) => taskId));
    const hint = scope.kind === "tasks" ? { taskIds: scope.taskIds } : { projectIds: [...projects!], doneIds: [...done] };
    return readTaskView(access, { operation: "search", ...hint }, async ({ candidates, contextFor }) => {
      let tasks: Task[];
      if (scope.kind === "tasks") {
        tasks = scope.taskIds.flatMap((id) => candidates.get(id) ?? []);
      } else {
        const order = new Map(historyProjects(view).map(({ id }, index) => [id, index]));
        tasks = [...candidates.values()]
          .filter((task) => task.parentId === null && projects!.has(task.projectId) && (isActive(task) || done.has(task.id)))
          .sort((a, b) => (order.get(a.projectId) ?? 0) - (order.get(b.projectId) ?? 0)
            || a.data.position - b.data.position || a.id.localeCompare(b.id))
          .slice(0, maxProjectPlan);
      }
      const item = taskItemsWithOrigin(await contextFor(tasks));
      return tasks.map(item);
    });
  }

  async function sessionView(access: Access, session: FocusSession | null): Promise<FocusSessionView> {
    const view = await readHistory(access);
    const { referenceDate, timezone } = view;
    const projects = historyProjects(view);
    if (!session) return { referenceDate, timezone, session: null, projects, plan: [], completions: [] };
    const completions = sessionCompletions(view, session, Date.now());
    return {
      referenceDate, timezone, session: focusDto(session), projects, completions,
      plan: await plan(access, session, view, completions),
    };
  }

  async function getCurrentFocus(access: Access) {
    const active = (await readFocusSessions(access)).filter(isFocusActive).sort(compareFocusSessions);
    return sessionView(access, active[0] ?? null);
  }

  async function getFocusSession(access: Access, id: string) {
    const session = (await readFocusSessions(access)).find((item) => item.id === id);
    if (!session) throw notFound();
    return sessionView(access, session);
  }

  async function getFocusHistory(access: Access, from: string, to: string): Promise<FocusHistory> {
    const length = Temporal.PlainDate.from(from).until(to, { largestUnit: "days" }).days + 1;
    if (length < 1 || length > MAX_RANGE_DAYS) throw validation("to", "Informe um período de 1 a 31 dias.");
    const [sessions, view] = await Promise.all([readFocusSessions(access), readHistory(access)]);
    const civil = civilDateIn(view.timezone);
    const now = Date.now();
    const selected = sessions.filter((session) => {
      const date = civil(session.data.startedAt);
      return date >= from && date <= to;
    }).sort(compareFocusSessions);
    return {
      referenceDate: view.referenceDate, timezone: view.timezone, from, to, projects: historyProjects(view),
      sessions: selected.map((session): FocusSessionSummary => ({
        ...focusDto(session), completions: sessionCompletions(view, session, now),
      })),
    };
  }

  /** Starts a session. Another session still running ends when the later of the two started. */
  function startFocus(access: Access, input: StartFocusInput) {
    const id = allocateId(access, 0);
    return mutateFocus(access, null, ({ active, now }) => {
      let data: FocusSession["data"] = {
        scope: input.scope, settings: input.settings, startedAt: now, endedAt: null, note: "",
        segments: [{ phase: "focus", startedAt: now, endedAt: null, pausedAt: null, pausedMs: 0 }],
      };
      const upsert: FocusSession[] = [];
      for (const other of active) {
        if (Date.parse(other.data.startedAt) <= Date.parse(now)) {
          upsert.push(sessionWrite(other, endFocusSession(other.data, now)));
        } else {
          data = endFocusSession(data, other.data.startedAt);
        }
      }
      const session: FocusSession = { id, revision: 1, data };
      return { value: focusDto(session), upsert: [session, ...upsert] };
    });
  }

  function commandFocus(access: Access, id: string, command: FocusCommand, segment?: number, startPaused?: boolean) {
    return mutateFocus(access, id, (context) => {
      const session = existing(context);
      const data = applyFocusCommand(session.data, command, segment, context.now, startPaused);
      if (!data) stateChanged();
      const next = sessionWrite(session, data);
      return { value: focusDto(next), upsert: [next] };
    });
  }

  function editFocus(access: Access, id: string, input: EditFocusInput) {
    return mutateFocus(access, id, (context) => {
      const session = existing(context);
      requireRevision(session, input.revision, () => focusDto(session));
      const { scope } = session.data;
      if (input.taskIds && scope.kind !== "tasks") throw validation("taskIds", "Só uma sessão com tarefas escolhidas tem plano de tarefas.");
      const data = {
        ...session.data,
        note: input.note ?? session.data.note,
        scope: input.taskIds ? { kind: "tasks" as const, taskIds: input.taskIds } : scope,
      };
      if (data.note === session.data.note && data.scope === scope) return { value: focusDto(session) };
      const next = sessionWrite(session, data);
      return { value: focusDto(next), upsert: [next] };
    });
  }

  function deleteFocus(access: Access, id: string, revision: number) {
    return mutateFocus(access, id, (context) => {
      const session = existing(context);
      requireRevision(session, revision, () => focusDto(session));
      return { value: undefined, remove: session };
    });
  }

  return { getCurrentFocus, getFocusSession, getFocusHistory, startFocus, commandFocus, editFocus, deleteFocus };
}
