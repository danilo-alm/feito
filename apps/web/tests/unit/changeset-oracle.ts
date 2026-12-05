import {
  childrenByParent, type CompletedOccurrence, type Product,
} from "@feito/core/domain/product";
import { walkTaskTree } from "@feito/core/domain/task-tree";
import type { ProductChangeset } from "@feito/core/product/changeset";
import { asProduct, type Workspace } from "@feito/core/product/local-workspace";

type Change<T> = { id: string; previous?: T; next: T };
type Delta<T> = { upsert: Change<T>[]; removed: string[] };

// Copy of the server plan before the changeset moved to the core (`changes()` in
// apps/web/src/server/db/product.ts at 743ea50). It stays frozen as the oracle.
function diff<T>(original: Map<string, T>, current: Map<string, T>): Delta<T> {
  const upsert: Change<T>[] = [];
  const removed: string[] = [];
  for (const [id, next] of current) {
    const previous = original.get(id);
    if (previous !== next) upsert.push({ id, previous, next });
  }
  for (const id of original.keys()) if (!current.has(id)) removed.push(id);
  return { upsert, removed };
}

function changes(original: Product, current: Product, occurrence?: CompletedOccurrence) {
  const project = diff(original.projects, current.projects);
  const section = diff(original.sections, current.sections);
  const task = diff(original.tasks, current.tasks);
  if (task.removed.length > 1) {
    const removed = new Set(task.removed);
    const deleted = task.removed.map((id) => original.tasks.get(id)!);
    const children = childrenByParent(deleted);
    const roots = deleted.filter((item) => !item.parentId || !removed.has(item.parentId));
    task.removed = Array.from(walkTaskTree(roots, (item) => children.get(item.id) ?? []), ({ task }) => task.id).reverse();
  }
  const label = diff(original.labels, current.labels);
  const links = diff(original.taskLabels, current.taskLabels);
  return { project, section, task, label, links, occurrence };
}

const records = <T>({ upsert, removed }: Delta<T>) => ({ upsert: upsert.map(({ next }) => next), remove: removed });

/**
 * Rebuilds the products before and after a local command and the plan the old server code wrote for
 * them. Unchanged records keep their identity across workspaces, as they do between `original` and `draft`.
 */
export function changesetOracle(before: Workspace, after: Workspace) {
  const original = asProduct(before);
  const current = asProduct(after);
  const completion = after.occurrences.find((occurrence) => !before.occurrences.includes(occurrence));
  // Occurrences of removed tasks go with the cascade; only an explicit removal leaves its task behind.
  const removeOccurrence = before.occurrences
    .find((occurrence) => !after.occurrences.includes(occurrence) && current.tasks.has(occurrence.taskId));
  const plan = changes(original, current, completion);
  const expected: ProductChangeset = {
    projects: records(plan.project),
    sections: records(plan.section),
    tasks: records(plan.task),
    labels: records(plan.label),
    taskLabels: { upsert: plan.links.upsert.map(({ id, next }) => [id, next]), remove: plan.links.removed },
    occurrences: {
      ...completion && { insert: completion },
      ...removeOccurrence && { remove: { taskId: removeOccurrence.taskId, occurrenceId: removeOccurrence.occurrenceId } },
    },
  };
  return { original, current, completion, removeOccurrence: expected.occurrences.remove, expected };
}
