import {
  childrenByParent, type CompletedOccurrence, type Label, type OccurrenceReference, type Product, type Project, type Section,
  type Task,
} from "../domain/product";
import { walkTaskTree } from "../domain/task-tree";
import type { MutationHistory } from "./port";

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
