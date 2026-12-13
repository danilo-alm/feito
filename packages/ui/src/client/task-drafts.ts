"use client";
// Rascunhos do título e da descrição de tarefas sendo criadas ou editadas. Ficam só neste dispositivo, no
// armazenamento local do espaço aberto (SQLite em OPFS no navegador, SQLCipher no desktop), e nunca vão ao servidor.
// Cada app fornece o armazenamento já preso à conta aberta; trocar de espaço cancela as gravações agendadas.
import { useCallback, useEffect, useRef, useState } from "react";
import { cacheScope, onCacheClear } from "./store";

import type { DraftFields, StoredDraft } from "@feito/core/types";

/** Armazenamento do espaço aberto. Uma leitura ou gravação de outra seleção não devolve nem grava nada. */
export type DraftStore = {
  read(context: string): Promise<StoredDraft | null>;
  write(context: string, draft: StoredDraft): Promise<void>;
  remove(context: string): Promise<void>;
};

export const DRAFT_DELAY = 500;

let store: DraftStore | null = null;
/** Uma operação por vez: uma remoção nunca passa à frente de uma gravação anterior. */
let chain: Promise<unknown> = Promise.resolve();
const scheduled = new Map<string, { timer: ReturnType<typeof setTimeout>; scope: number; fields: DraftFields }>();

export function configureDrafts(next: DraftStore | null) {
  cancelScheduled();
  store = next;
}

function cancelScheduled() {
  for (const { timer } of scheduled.values()) clearTimeout(timer);
  scheduled.clear();
}

// Outra conta ou outro espaço: o que estava agendado pertence ao anterior.
onCacheClear(cancelScheduled);

function enqueue<T>(scope: number, run: (target: DraftStore) => Promise<T>): Promise<T | undefined> {
  const next = chain.then(async () => {
    const target = store;
    if (!target || scope !== cacheScope()) return undefined;
    return await run(target);
  }).catch(() => undefined);
  chain = next;
  return next;
}

const isBlank = (fields: DraftFields) => !fields.title?.trim() && !fields.description?.trim();

function persist(context: string, fields: DraftFields, scope: number) {
  if (isBlank(fields)) return enqueue(scope, (target) => target.remove(context));
  const draft: StoredDraft = { savedAt: new Date().toISOString() };
  if (fields.title !== undefined) draft.title = fields.title;
  if (fields.description !== undefined) draft.description = fields.description;
  return enqueue(scope, (target) => target.write(context, draft));
}

/** Agenda a gravação do rascunho; campos em branco apagam o guardado. */
export function scheduleDraft(context: string, fields: DraftFields) {
  const previous = scheduled.get(context);
  if (previous) clearTimeout(previous.timer);
  const scope = cacheScope();
  const timer = setTimeout(() => {
    scheduled.delete(context);
    void persist(context, fields, scope);
  }, DRAFT_DELAY);
  scheduled.set(context, { timer, scope, fields });
}

/** Grava já o que está agendado, por exemplo quando a página vai sair de vista. */
export function flushDrafts() {
  const pending = [...scheduled.entries()];
  cancelScheduled();
  return Promise.all(pending.map(([context, { fields, scope }]) => persist(context, fields, scope)));
}

/** Salvou ou cancelou: apaga o rascunho e o que estava agendado para ele. */
export function discardDraft(context: string) {
  const previous = scheduled.get(context);
  if (previous) clearTimeout(previous.timer);
  scheduled.delete(context);
  return enqueue(cacheScope(), (target) => target.remove(context));
}

export function readDraft(context: string) {
  return enqueue(cacheScope(), (target) => target.read(context)).then((draft) => draft ?? null);
}

// No React Native `window` existe sem eventos de página: o app nativo chama `flushDrafts` ao ir para o fundo.
if (typeof document !== "undefined") {
  // Fechar a aba ou mandar o app para o fundo não espera os 500 ms.
  window.addEventListener("pagehide", () => void flushDrafts());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flushDrafts();
  });
}

/**
 * Rascunho de um contexto (criação em um lugar ou edição de uma tarefa). Lê o guardado ao abrir e o entrega a
 * `restore` só se ninguém digitou antes de a leitura terminar; `restore` diz se algo voltou ao campo.
 * `save` recebe o rascunho completo a cada mudança; antes da leitura, um rascunho em branco não apaga o guardado.
 */
export function useTaskDraft(context: string | null, restore: (draft: StoredDraft) => boolean) {
  const [restored, setRestored] = useState<string | null>(null);
  const typed = useRef(false);
  const ready = useRef(false);
  const restoreRef = useRef(restore);
  restoreRef.current = restore;

  useEffect(() => {
    typed.current = false;
    ready.current = false;
    setRestored(null);
    if (!context) return;
    let active = true;
    void readDraft(context).then((draft) => {
      if (!active) return;
      ready.current = true;
      if (draft && !typed.current && restoreRef.current(draft)) setRestored(context);
    });
    return () => { active = false; };
  }, [context]);

  const save = useCallback((fields: DraftFields) => {
    if (!context) return;
    const blank = isBlank(fields);
    if (!ready.current && blank) return;
    if (!blank) typed.current = true;
    scheduleDraft(context, fields);
  }, [context]);

  const discard = useCallback(() => {
    setRestored(null);
    if (context) void discardDraft(context);
  }, [context]);

  const dismissNotice = useCallback(() => setRestored(null), []);

  return { restored: !!context && restored === context, save, discard, dismissNotice };
}
