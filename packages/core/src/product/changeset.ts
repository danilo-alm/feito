import type { FocusSession } from "../domain/focus";
import {
  childrenByParent, type CompletedOccurrence, type Label, type OccurrenceReference, type Product, type Project, type Section,
  type Task, type TaskComment,
} from "../domain/product";
import { walkTaskTree } from "../domain/task-tree";
import type { Preferences } from "../types";
import type { MutationHistory } from "./port";
import type { Workspace } from "./local-workspace";
import type { SnapshotChanges } from "./replica";

/** Records written whole and IDs removed. */
export type RecordChanges<T> = { upsert: T[]; remove: string[] };

/** Rows a product command writes, the same plan for every storage. */
export type ProductChangeset = {
  projects: RecordChanges<Project>;
  sections: RecordChanges<Section>;
  /**
   * Removals list dependents before their parents. A removed task also takes its labels, occurrences,
   * comments and attachments with it.
   */
  tasks: RecordChanges<Task>;
  labels: RecordChanges<Label>;
  /** Full label list of each task whose labels changed; `remove` clears the list. */
  taskLabels: RecordChanges<[taskId: string, labelIds: string[]]>;
  occurrences: { insert?: CompletedOccurrence; remove?: OccurrenceReference };
};

/** Records are copied on write, so an unchanged record is the same object in both maps. */
function diff<T>(original: ReadonlyMap<string, T>, current: ReadonlyMap<string, T>) {
  const upsert: [string, T][] = [];
  const remove: string[] = [];
  for (const [id, next] of current) if (original.get(id) !== next) upsert.push([id, next]);
  for (const id of original.keys()) if (!current.has(id)) remove.push(id);
  return { upsert, remove };
}

function records<T>(original: ReadonlyMap<string, T>, current: ReadonlyMap<string, T>): RecordChanges<T> {
  const { upsert, remove } = diff(original, current);
  return { upsert: upsert.map(([, next]) => next), remove };
}

/** Removes dependents before their parents, so no statement cascades through a deep tree. */
function removalOrder(original: Product, ids: string[]) {
  if (ids.length < 2) return ids;
  const removed = new Set(ids);
  const deleted = ids.map((id) => original.tasks.get(id)!);
  const children = childrenByParent(deleted);
  const roots = deleted.filter((task) => !task.parentId || !removed.has(task.parentId));
  return Array.from(walkTaskTree(roots, (task) => children.get(task.id) ?? []), ({ task }) => task.id).reverse();
}

export function productChangeset(
  original: Product, draft: Product, history: Pick<MutationHistory, "completion"> = {},
  options: { removeOccurrence?: OccurrenceReference } = {},
): ProductChangeset {
  const tasks = records(original.tasks, draft.tasks);
  return {
    projects: records(original.projects, draft.projects),
    sections: records(original.sections, draft.sections),
    tasks: { upsert: tasks.upsert, remove: removalOrder(original, tasks.remove) },
    labels: records(original.labels, draft.labels),
    taskLabels: diff(original.taskLabels, draft.taskLabels),
    occurrences: {
      ...history.completion && { insert: history.completion },
      ...options.removeOccurrence && { remove: options.removeOccurrence },
    },
  };
}

function applyRecords<T extends { id: string }>(current: readonly T[], { upsert, remove }: RecordChanges<T>): T[] {
  if (!upsert.length && !remove.length) return [...current];
  const map = new Map(current.map((item) => [item.id, item]));
  for (const id of remove) map.delete(id);
  for (const item of upsert) map.set(item.id, item);
  return Array.from(map.values());
}

/** Applies a product changeset to an in-memory workspace, including task cascades. */
export function applyChangeset(workspace: Workspace, changes: ProductChangeset): Workspace {
  const removedTasks = new Set(changes.tasks.remove);
  const taskLabels = new Map(workspace.taskLabels);
  for (const id of changes.taskLabels.remove) taskLabels.delete(id);
  for (const id of removedTasks) taskLabels.delete(id);
  for (const [id, ids] of changes.taskLabels.upsert) taskLabels.set(id, ids);

  const removedOccurrence = changes.occurrences.remove;
  const occurrences = workspace.occurrences.filter((record) =>
    !removedTasks.has(record.taskId)
    && !(removedOccurrence && record.taskId === removedOccurrence.taskId && record.occurrenceId === removedOccurrence.occurrenceId),
  );
  if (changes.occurrences.insert) occurrences.push(changes.occurrences.insert);

  const comments = removedTasks.size
    ? workspace.comments.filter((comment) => !removedTasks.has(comment.taskId))
    : workspace.comments;
  const attachmentCounts = removedTasks.size
    ? workspace.attachmentCounts.filter(([taskId]) => !removedTasks.has(taskId))
    : workspace.attachmentCounts;

  return {
    preferences: workspace.preferences,
    projects: applyRecords(workspace.projects, changes.projects),
    sections: applyRecords(workspace.sections, changes.sections),
    tasks: applyRecords(workspace.tasks, changes.tasks),
    labels: applyRecords(workspace.labels, changes.labels),
    taskLabels: Array.from(taskLabels),
    occurrences,
    comments,
    focusSessions: workspace.focusSessions,
    attachmentCounts,
  };
}

/** Unified delta produced by any local command (product, preferences, comments or focus). */
export type LocalChanges = {
  product?: ProductChangeset;
  preferences?: Preferences;
  comments?: { upsert?: TaskComment; remove?: string };
  focusSessions?: { upsert?: FocusSession[]; remove?: string };
};

/** Record IDs written by a queued operation, stored in `pending_operations.touched` for row-by-row reconciliation. */
export type TouchedRecords = {
  preferences?: true;
  projects?: string[];
  sections?: string[];
  tasks?: string[];
  labels?: string[];
  taskLabels?: string[];
  occurrences?: string[];
  comments?: string[];
  focusSessions?: string[];
  /** Task IDs whose attachment count the server reported. */
  attachmentCounts?: string[];
};

function unique(values: Iterable<string>) {
  const list = [...new Set(values)];
  return list.length ? list : undefined;
}

export function touchedRecords(changes: LocalChanges): TouchedRecords {
  const touched: TouchedRecords = {};
  if (changes.preferences) touched.preferences = true;
  if (changes.product) {
    const { projects, sections, tasks, labels, taskLabels, occurrences } = changes.product;
    const projectIds = unique([...projects.upsert.map(({ id }) => id), ...projects.remove]);
    const sectionIds = unique([...sections.upsert.map(({ id }) => id), ...sections.remove]);
    const taskIds = unique([...tasks.upsert.map(({ id }) => id), ...tasks.remove]);
    const labelIds = unique([...labels.upsert.map(({ id }) => id), ...labels.remove]);
    const taskLabelIds = unique([...taskLabels.upsert.map(([id]) => id), ...taskLabels.remove, ...tasks.remove]);
    const occurrenceIds = unique([
      ...tasks.remove,
      ...(occurrences.insert ? [occurrences.insert.taskId] : []),
      ...(occurrences.remove ? [occurrences.remove.taskId] : []),
    ]);
    if (projectIds) touched.projects = projectIds;
    if (sectionIds) touched.sections = sectionIds;
    if (taskIds) touched.tasks = taskIds;
    if (labelIds) touched.labels = labelIds;
    if (taskLabelIds) touched.taskLabels = taskLabelIds;
    if (occurrenceIds) touched.occurrences = occurrenceIds;
  }
  if (changes.comments) {
    const commentIds = unique([
      ...(changes.comments.upsert ? [changes.comments.upsert.id] : []),
      ...(changes.comments.remove ? [changes.comments.remove] : []),
    ]);
    if (commentIds) touched.comments = commentIds;
  }
  if (changes.focusSessions) {
    const focusIds = unique([
      ...(changes.focusSessions.upsert?.map(({ id }) => id) ?? []),
      ...(changes.focusSessions.remove ? [changes.focusSessions.remove] : []),
    ]);
    if (focusIds) touched.focusSessions = focusIds;
  }
  return touched;
}

export function mergeTouched(left: TouchedRecords | undefined, right: TouchedRecords): TouchedRecords {
  if (!left) return right;
  const merged: TouchedRecords = {};
  if (left.preferences || right.preferences) merged.preferences = true;
  for (const key of ["projects", "sections", "tasks", "labels", "taskLabels", "occurrences", "comments", "focusSessions", "attachmentCounts"] as const) {
    const ids = unique([...(left[key] ?? []), ...(right[key] ?? [])]);
    if (ids) merged[key] = ids;
  }
  return merged;
}

export function touchedFromSnapshotChanges(changes: SnapshotChanges): TouchedRecords {
  const touched: TouchedRecords = {};
  if (changes.preferences) touched.preferences = true;
  const projects = changes.projects && unique([...changes.projects.upsert.map(({ id }) => id), ...changes.projects.remove]);
  const sections = changes.sections && unique([...changes.sections.upsert.map(({ id }) => id), ...changes.sections.remove]);
  const tasks = changes.tasks && unique([...changes.tasks.upsert.map(({ id }) => id), ...changes.tasks.remove]);
  const labels = changes.labels && unique([...changes.labels.upsert.map(({ id }) => id), ...changes.labels.remove]);
  const taskLabels = unique([
    ...(changes.taskLabels?.map(([id]) => id) ?? []),
    ...(changes.tasks?.remove ?? []),
  ]);
  const occurrences = unique([
    ...(changes.occurrences?.map(([id]) => id) ?? []),
    ...(changes.tasks?.remove ?? []),
  ]);
  const comments = changes.comments && unique([...changes.comments.upsert.map(({ id }) => id), ...changes.comments.remove]);
  const focusSessions = changes.focusSessions && unique([
    ...changes.focusSessions.upsert.map(({ id }) => id),
    ...changes.focusSessions.remove,
  ]);
  if (projects) touched.projects = projects;
  if (sections) touched.sections = sections;
  if (tasks) touched.tasks = tasks;
  if (labels) touched.labels = labels;
  if (taskLabels) touched.taskLabels = taskLabels;
  if (occurrences) touched.occurrences = occurrences;
  if (comments) touched.comments = comments;
  if (focusSessions) touched.focusSessions = focusSessions;
  const attachmentCounts = changes.attachmentCounts && unique(changes.attachmentCounts.map(([id]) => id));
  if (attachmentCounts) touched.attachmentCounts = attachmentCounts;
  return touched;
}

/** Converts a full `Workspace` snapshot into the JSON payload expected by `apply-snapshot.sql` with `replace: true`. */
export function snapshotPayloadForWorkspace(workspace: Workspace) {
  const occurrences = new Map<string, CompletedOccurrence[]>();
  for (const occurrence of workspace.occurrences) {
    const list = occurrences.get(occurrence.taskId);
    if (list) list.push(occurrence);
    else occurrences.set(occurrence.taskId, [occurrence]);
  }
  return {
    replace: true,
    preferences: workspace.preferences,
    projects: { upsert: workspace.projects, remove: [] as string[] },
    sections: { upsert: workspace.sections, remove: [] as string[] },
    tasks: { upsert: workspace.tasks, remove: [] as string[] },
    labels: { upsert: workspace.labels, remove: [] as string[] },
    taskLabels: workspace.taskLabels,
    occurrences: [...occurrences],
    comments: { upsert: workspace.comments, remove: [] as string[] },
    focusSessions: { upsert: workspace.focusSessions, remove: [] as string[] },
    attachmentCounts: workspace.attachmentCounts,
  };
}
