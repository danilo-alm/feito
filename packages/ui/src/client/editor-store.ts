"use client";
// Editor rápido em linha: no máximo um aberto por vez, no lugar de uma tarefa ou de um botão "Adicionar tarefa".
import { useSyncExternalStore } from "react";
import type { TaskDraft } from "../components/task-editor";

export type InsertDefaults = {
  projectId?: string;
  sectionId?: string | null;
  parentId?: string | null;
  dueDate?: string | null;
  dueTime?: string | null;
  labelIds?: string[];
  /** Posição da tarefa criada: antes ou depois de uma irmã (só com ordenação manual). */
  beforeId?: string;
  afterId?: string;
};

export type EditorTarget =
  | { kind: "edit"; key: string; taskId: string }
  | { kind: "create"; key: string; defaults: InsertDefaults; /** Rascunho levado quando o editor muda de lugar ou volta à tela. */ text?: Partial<TaskDraft> };

let current: EditorTarget | null = null;
/** Criações deixadas abertas em outras telas, por caminho: voltam quando a tela volta. Só na memória. */
const parked = new Map<string, EditorTarget>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function openEditor(target: EditorTarget) {
  current = target;
  emit();
}

/** Fecha o editor aberto; com `key`, só se for aquele (evita fechar um editor aberto depois). */
export function closeEditor(key?: string) {
  if (!current || (key && current.key !== key)) return;
  current = null;
  emit();
}

export function currentEditor() {
  return current;
}

export function useEditorTarget() {
  return useSyncExternalStore(subscribe, () => current, () => null);
}

export function useEditorOpen(key: string) {
  return useSyncExternalStore(subscribe, () => current?.key === key, () => false);
}

/** Chave da tarefa em edição. Inclui a data: a mesma recorrente pode aparecer em mais de um dia. */
export const editKey = (task: { id: string; dueDate: string | null }) => `edit:${task.id}:${task.dueDate ?? ""}`;
export const insertKey = (side: "above" | "below", taskId: string) => `insert:${side}:${taskId}`;

const isBlank = (draft: Partial<TaskDraft>) => !draft.title?.trim() && !draft.description?.trim() && !draft.files?.length;

/** Troca de tela: a criação aberta fica guardada para `path`, a tela que saiu, e o editor fecha. */
export function leaveScreen(path: string) {
  if (current?.kind === "create" && parked.get(path)?.key !== current.key) parked.set(path, current);
  closeEditor();
}

/**
 * O editor de criação de `path` saiu de vista: guarda o rascunho com a criação, ou a esquece se ele está vazio.
 * Cobre as duas ordens: o editor pode desmontar antes ou depois de `leaveScreen`.
 */
export function keepDraft(path: string, key: string, draft: Partial<TaskDraft>) {
  const target = current?.kind === "create" && current.key === key ? current : parked.get(path);
  if (target?.kind !== "create" || target.key !== key) return;
  if (isBlank(draft)) parked.delete(path);
  else parked.set(path, { ...target, text: draft });
}

/** Devolve (e esquece) a criação guardada para a tela em `path`. */
export function takeParkedEditor(path: string) {
  const target = parked.get(path) ?? null;
  parked.delete(path);
  return target;
}

export function clearParkedEditors() {
  parked.clear();
}
