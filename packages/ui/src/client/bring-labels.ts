import { translate as t } from "./locale";

/** The button that brings the local space along: into an empty account, or merged into one with tasks. */
export function bringLabel(accountEmpty: boolean, tasks: number) {
  if (accountEmpty) return tasks === 1 ? t("Levar 1 tarefa") : t("Levar {0} tarefas", [tasks]);
  return tasks === 1 ? t("Juntar 1 tarefa") : t("Juntar {0} tarefas", [tasks]);
}

/** The word under a count on the cards that compare the two spaces. */
export function countWord(kind: "tasks" | "projects", count: number, empty = false) {
  if (kind === "projects") return count === 1 ? t("projeto") : t("projetos");
  if (empty) return t("tarefas — vazia");
  return count === 1 ? t("tarefa") : t("tarefas");
}
