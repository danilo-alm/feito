// Onde uma tarefa pode ser solta no menu lateral e o que cada destino muda nela.
import type { MoveTarget, ProjectPage, TaskItem } from "@feito/core/types";

export type CarryTarget =
  /** Um projeto ou a Entrada: a tarefa vai para o fim dele, sem seção. */
  | { kind: "project"; id: string }
  | { kind: "label"; id: string }
  | { kind: "today" }
  | { kind: "completed" };

/** Valor de `data-task-drop` do destino. */
export const carryKey = (target: CarryTarget) => "id" in target ? `${target.kind}:${target.id}` : target.kind;

export function carryTarget(key: string | undefined): CarryTarget | null {
  if (key === "today" || key === "completed") return { kind: key };
  const [, kind, id] = /^(project|label):(.+)$/.exec(key ?? "") ?? [];
  return kind ? { kind: kind as "project" | "label", id } : null;
}

/** Falso quando a tarefa já está no destino e soltar nele não muda nada. */
export function carryChanges(task: TaskItem, target: CarryTarget, reference: string) {
  switch (target.kind) {
    case "project": return task.projectId !== target.id || task.sectionId !== null || task.parentId !== null;
    case "label": return !task.labels.some((label) => label.id === target.id);
    case "today": return task.dueDate !== reference;
    case "completed": return task.status === "active";
  }
}

/** Seção que não existe em projeto nenhum: a tarefa trazida de outro projeto ainda não está em grupo algum. */
const CARRIED_SECTION = "carried";

/** A página com a tarefa trazida de outro projeto, para calcular onde ela cairia; sem mudança quando ela já é da página. */
export function withCarriedTask(page: ProjectPage, task: TaskItem): ProjectPage {
  if (page.tasks.some((item) => item.id === task.id)) return page;
  return {
    ...page,
    tasks: [...page.tasks, { ...task, projectId: page.project.id, sectionId: CARRIED_SECTION, parentId: null, childIds: [] }],
  };
}

/** Uma subtarefa só troca de projeto como tarefa principal: antes, sai de baixo do pai. */
export function carrySteps(task: TaskItem, steps: readonly MoveTarget[]): MoveTarget[] {
  const [first] = steps;
  if (!task.parentId || first?.type !== "position" || first.projectId === task.projectId) return [...steps];
  return [{ type: "position", projectId: task.projectId, sectionId: task.sectionId, parentId: null }, ...steps];
}
