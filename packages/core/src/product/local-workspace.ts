import { Temporal } from "@js-temporal/polyfill";
import type { Preferences } from "../types";
import { defaultPreferences, referenceDate } from "../domain/preferences";
import {
  countComments, inboxName, isActive, type CompletedOccurrence, type Label, type OccurrenceReference,
  type Product, type Project, type Section, type Task, type TaskComment,
} from "../domain/product";
import type { FocusSession } from "../domain/focus";
import type {
  CommentTarget, CommentWrite, CommentContext, FocusContext, FocusWrite, HistoryView, MutationHistory, ProductCalendar, ProductProjection, ProductSummary,
  TaskView, TaskViewScope,
} from "./port";
import { notFound } from "./errors";
import { defaultsForView } from "../validation/product";

export type Workspace = {
  preferences: Preferences;
  projects: Project[];
  sections: Section[];
  tasks: Task[];
  labels: Label[];
  taskLabels: [string, string[]][];
  occurrences: CompletedOccurrence[];
  /** Absent in workspaces saved before comments existed. */
  comments?: TaskComment[];
  focusSessions: FocusSession[];
};

export function newWorkspace(): Workspace {
  const preferences = { ...defaultPreferences };
  return {
    preferences,
    projects: [{
      id: globalThis.crypto.randomUUID(), revision: 1, isInbox: true,
      data: {
        name: inboxName, description: "", color: null, icon: "hash", archived: false,
        view: { ...defaultsForView }, createdAt: Temporal.Now.instant().toString(),
      },
    }],
    sections: [], tasks: [], labels: [], taskLabels: [], occurrences: [], comments: [], focusSessions: [],
  };
}

function records<T extends { id: string }>(items: T[]) {
  return new Map(items.map((item) => [item.id, item]));
}

export function asProduct(workspace: Workspace, now = Temporal.Now.instant()): Product {
  const { timezone } = workspace.preferences;
  return {
    projects: records(workspace.projects), sections: records(workspace.sections),
    tasks: records(workspace.tasks), labels: records(workspace.labels), taskLabels: new Map(workspace.taskLabels),
    commentCounts: countComments(workspace.comments ?? []), now, timezone, referenceDate: referenceDate(timezone, now),
  };
}

export type ProductAccess = {
  workspace: Workspace;
  revision: number;
  authoredAt?: string;
  amends?: string;
  allocateId: (slot: number) => string;
};

/** The next revision counts from `original`, so stepping it back keeps the current one. */
function holdRevision<T extends { revision: number }>(records: Map<string, T>, id: string) {
  const record = records.get(id);
  if (record) records.set(id, { ...record, revision: record.revision - 1 });
}

function occurrenceMatches(record: OccurrenceReference, reference: OccurrenceReference) {
  return record.taskId === reference.taskId && record.occurrenceId === reference.occurrenceId;
}

// Shared callbacks use copy-on-write on the record maps. Publish a workspace
// only after the whole callback (including its invariant checks) succeeds.
export async function mutateProduct<T>(
  access: ProductAccess,
  apply: (draft: Product, original: Product, history: MutationHistory, revision: number) => T,
  occurrence?: OccurrenceReference,
  options: { removeOccurrence?: OccurrenceReference } = {},
): Promise<T> {
  const workspace = access.workspace;
  const now = access.authoredAt ? Temporal.Instant.from(access.authoredAt) : Temporal.Now.instant();
  const original = asProduct(workspace, now);
  const draft = asProduct(workspace, now);
  if (access.amends) {
    holdRevision(original.projects, access.amends);
    holdRevision(original.sections, access.amends);
    holdRevision(original.tasks, access.amends);
    holdRevision(original.labels, access.amends);
  }
  const previousCompletion = occurrence
    ? workspace.occurrences.find((record) => occurrenceMatches(record, occurrence)) : undefined;
  const history: MutationHistory = { recorded: previousCompletion !== undefined, previousCompletion };
  const value = apply(draft, original, history, access.revision);
  const occurrences = workspace.occurrences.filter((record) => draft.tasks.has(record.taskId)
    && !(options.removeOccurrence && occurrenceMatches(record, options.removeOccurrence)));
  if (history.completion) occurrences.push(history.completion);
  access.workspace = {
    preferences: workspace.preferences,
    projects: Array.from(draft.projects.values()), sections: Array.from(draft.sections.values()),
    tasks: Array.from(draft.tasks.values()), labels: Array.from(draft.labels.values()),
    taskLabels: Array.from(draft.taskLabels), occurrences,
    comments: (workspace.comments ?? []).filter((comment) => draft.tasks.has(comment.taskId)),
    focusSessions: workspace.focusSessions,
  };
  return value;
}

export async function readComments(access: ProductAccess, taskId: string) {
  if (!access.workspace.tasks.some((task) => task.id === taskId)) throw notFound();
  return (access.workspace.comments ?? []).filter((comment) => comment.taskId === taskId);
}

export async function mutateComments<T>(
  access: ProductAccess, target: CommentTarget, apply: (context: CommentContext) => CommentWrite<T>,
): Promise<T> {
  const workspace = access.workspace;
  const comments = workspace.comments ?? [];
  const comment = "commentId" in target ? comments.find(({ id }) => id === target.commentId) : undefined;
  const taskId = "taskId" in target ? target.taskId : comment?.taskId;
  const task = workspace.tasks.find(({ id }) => id === taskId);
  const project = task && workspace.projects.find(({ id }) => id === task.projectId);
  if (!task || !project) throw notFound();
  const now = access.authoredAt ? Temporal.Instant.from(access.authoredAt) : Temporal.Now.instant();
  const { value, upsert, remove } = apply({
    task, project, comment, now: now.toString(), count: comments.filter((item) => item.taskId === task.id).length,
  });
  // Replaying a creation the server already confirmed keeps the confirmed comment.
  const replayed = upsert?.revision === 1 && comments.some(({ id }) => id === upsert.id);
  if ((upsert && !replayed) || remove) {
    const replaced = comments.filter(({ id }) => id !== upsert?.id && id !== remove?.id);
    access.workspace = { ...workspace, comments: upsert ? [...replaced, upsert] : replaced };
  }
  return value;
}

export async function readFocusSessions(access: ProductAccess) {
  return access.workspace.focusSessions;
}

export async function mutateFocus<T>(
  access: ProductAccess, sessionId: string | null, apply: (context: FocusContext) => FocusWrite<T>,
): Promise<T> {
  const workspace = access.workspace;
  const sessions = workspace.focusSessions;
  const session = sessionId === null ? undefined : sessions.find(({ id }) => id === sessionId);
  if (sessionId !== null && !session) throw notFound();
  const now = access.authoredAt ? Temporal.Instant.from(access.authoredAt) : Temporal.Now.instant();
  const active = sessions.filter((item) => item.data.endedAt === null && item.id !== sessionId);
  const { value, upsert = [], remove } = apply({ session, active, now: now.toString() });
  // Replaying a start the server already confirmed keeps the confirmed session.
  const written = upsert.filter((item) => !(item.revision === 1 && sessions.some(({ id }) => id === item.id)));
  if (written.length < upsert.length) return value;
  if (written.length || remove) {
    const changed = new Map(written.map((item) => [item.id, item]));
    const focusSessions = sessions.filter(({ id }) => id !== remove?.id && !changed.has(id));
    access.workspace = { ...workspace, focusSessions: [...focusSessions, ...changed.values()] };
  }
  return value;
}

export async function readTaskDetail(access: ProductAccess, id: string) {
  const product = asProduct(access.workspace);
  const task = product.tasks.get(id);
  if (!task) throw notFound();
  return { product, task };
}

export async function readProjectView(access: ProductAccess, id: string) {
  const product = asProduct(access.workspace);
  const project = product.projects.get(id);
  if (!project) throw notFound();
  return { product, project };
}

function increment(counts: Map<string, number>, id: string) {
  counts.set(id, (counts.get(id) ?? 0) + 1);
}

export async function readProductSummary<T>(
  access: ProductAccess, projection: ProductProjection, select: (summary: ProductSummary, calendar: ProductCalendar | undefined) => T,
) {
  const product = asProduct(access.workspace);
  const { projects, labels, referenceDate, timezone } = product;
  const summary: ProductSummary = { projects, labels, projectCounts: new Map(), labelCounts: new Map(), todayCount: 0 };
  for (const task of product.tasks.values()) {
    if (!isActive(task) || projects.get(task.projectId)?.data.archived !== false) continue;
    increment(summary.projectCounts, task.projectId);
    if (task.data.dueDate && task.data.dueDate <= referenceDate) summary.todayCount++;
    for (const id of product.taskLabels.get(task.id) ?? []) increment(summary.labelCounts, id);
  }
  return select(summary, projection === "navigation" ? { referenceDate, timezone } : undefined);
}

export async function readTaskView<T>(access: ProductAccess, scope: TaskViewScope, run: (view: TaskView) => Promise<T>) {
  const product = asProduct(access.workspace);
  if (scope.projectId && !product.projects.has(scope.projectId)) throw notFound();
  if (scope.labelId && !product.labels.has(scope.labelId)) throw notFound();
  const page = scope.operation === "label" ? scope.page : undefined;
  const after = page?.after();
  const candidates = [...product.tasks.values()].filter((task) =>
    !scope.skipTasks && product.projects.get(task.projectId)?.data.archived === false
    && (!scope.projectId || task.projectId === scope.projectId)
    && (!scope.labelId || product.taskLabels.get(task.id)?.includes(scope.labelId))
    && (!page || (isActive(task) && (!after || task.id > after))),
  );
  const selected = page
    ? candidates.sort((left, right) => left.id.localeCompare(right.id)).slice(0, page.limit) : candidates;
  return run({
    referenceDate: product.referenceDate, timezone: product.timezone,
    candidates: records(selected), contextFor: async () => product,
  });
}

export async function readHistory({ workspace }: ProductAccess, taskId?: string): Promise<HistoryView> {
  const { projects, tasks, timezone, referenceDate } = asProduct(workspace);
  if (!taskId) return { projects, tasks, timezone, referenceDate, occurrences: workspace.occurrences };
  const task = tasks.get(taskId);
  if (!task) throw notFound();
  return {
    projects, timezone, referenceDate, tasks: new Map([[taskId, task]]),
    occurrences: workspace.occurrences.filter((record) => record.taskId === taskId),
  };
}
