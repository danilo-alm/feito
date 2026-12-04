import { normalizeSearchText } from "@feito/core/domain/search";
import { taskAncestors } from "@feito/core/domain/task-tree";
import type { ProjectPage, TaskItem } from "@feito/core/types";

/**
 * Filtro por título ou descrição. As listas só trazem a primeira linha da descrição: `found` são as tarefas
 * que a busca encontrou pelo texto completo.
 */
export function taskMatcher(text: string, found: ReadonlySet<string>) {
  const term = normalizeSearchText(text.trim());
  return (task: Pick<TaskItem, "id" | "title" | "descriptionExcerpt">) => !term || found.has(task.id)
    || normalizeSearchText(task.title).includes(term) || normalizeSearchText(task.descriptionExcerpt ?? "").includes(term);
}

/** Página só com as tarefas encontradas; com `ancestors`, também as tarefas acima delas, que dão o lugar na hierarquia. */
export function filterProjectPage(page: ProjectPage, matches: (task: TaskItem) => boolean, ancestors: boolean): ProjectPage {
  const tasks = new Map(page.tasks.map((task) => [task.id, task]));
  const shown = new Set<string>();
  for (const task of page.tasks) {
    if (!matches(task)) continue;
    shown.add(task.id);
    if (ancestors) for (const ancestor of taskAncestors(task, tasks)) shown.add(ancestor.id);
  }
  return { ...page, tasks: page.tasks.filter((task) => shown.has(task.id)) };
}
