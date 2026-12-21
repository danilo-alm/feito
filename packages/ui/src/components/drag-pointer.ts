"use client";
import { useEffect } from "react";
import { useDroppable, type DragMoveEvent } from "@dnd-kit/core";

export const groupKey = (sectionId: string | null) => sectionId ?? "none";

export function useTaskGroupDrop(sectionId: string | null, disabled = false) {
  const key = groupKey(sectionId);
  const { setNodeRef } = useDroppable({ id: `group:${key}`, disabled });
  return { ref: setNodeRef, "data-drop-group": key };
}

// Posição real do ponteiro durante o arraste (o delta da biblioteca inclui a rolagem automática).
let lastPointerY: number | null = null;
let lastPointerX: number | null = null;
export const trackPointer = (event: PointerEvent | TouchEvent) => {
  lastPointerY = "touches" in event ? event.touches[0]?.clientY ?? lastPointerY : event.clientY;
  lastPointerX = "touches" in event ? event.touches[0]?.clientX ?? lastPointerX : event.clientX;
};

function startPoint(event: Pick<DragMoveEvent, "activatorEvent">) {
  const start = event.activatorEvent as MouseEvent & TouchEvent;
  return "touches" in start && start.touches?.length ? start.touches[0] : start as MouseEvent;
}

export function pointerY(event: DragMoveEvent) {
  if (lastPointerY !== null) return lastPointerY;
  return startPoint(event).clientY + event.delta.y;
}

export function pointerX(event: DragMoveEvent) {
  if (lastPointerX !== null) return lastPointerX;
  return startPoint(event).clientX + event.delta.x;
}

/** Onde o ponteiro estava quando o arraste começou. */
export function startX(event: Pick<DragMoveEvent, "activatorEvent">) {
  return startPoint(event).clientX;
}

export function startY(event: Pick<DragMoveEvent, "activatorEvent">) {
  return startPoint(event).clientY;
}

/** Posição do ponteiro agora; `null` sem arraste ou antes do primeiro movimento. */
export function dragPointer() {
  return lastPointerX === null || lastPointerY === null ? null : { x: lastPointerX, y: lastPointerY };
}

/** Horizontal distance from where the drag began (the page does not scroll sideways). */
export function pointerDeltaX(event: DragMoveEvent) {
  const start = startPoint(event).clientX;
  return lastPointerX === null ? event.delta.x : lastPointerX - start;
}

// Enquanto um arraste por toque está ativo, a rolagem nativa da página fica bloqueada.
// O ouvinte é registrado antes do gesto (não passivo) para que o navegador aceite o preventDefault;
// antes da ativação por toque prolongado, a rolagem continua normal.
let dragActive = false;
const blockScroll = (event: TouchEvent) => {
  if (dragActive && event.cancelable) event.preventDefault();
};

/** Há um arraste em andamento (de tarefa, projeto ou etiqueta). */
export const isDragActive = () => dragActive;

export function useTouchScrollGuard() {
  useEffect(() => {
    document.addEventListener("touchmove", blockScroll, { passive: false });
    return () => {
      document.removeEventListener("touchmove", blockScroll);
      listenPointer(false);
    };
  }, []);
}

// Uma tarefa levada de uma tela para outra: a tela que sai não encerra o acompanhamento do ponteiro.
let held = false;
export function holdPointer(on: boolean) {
  held = on;
  listenPointer(on);
}

export function listenPointer(on: boolean) {
  if (!on && held) return;
  dragActive = on;
  const method = on ? "addEventListener" : "removeEventListener";
  window[method]("pointermove", trackPointer as EventListener, { capture: true, passive: true } as AddEventListenerOptions);
  window[method]("touchmove", trackPointer as EventListener, { capture: true, passive: true } as AddEventListenerOptions);
  if (!on) {
    lastPointerY = null;
    lastPointerX = null;
  }
}

/** Toque prolongado sem mover: mesmo tempo e tolerância do arraste por toque. */
export const LONG_PRESS_MS = 400;
export const LONG_PRESS_TOLERANCE = 8;

/**
 * Depois de um toque prolongado que abriu um menu, descarta o clique que o navegador gera ao soltar o dedo
 * (abriria a tarefa ou fecharia a folha recém-aberta).
 */
export function swallowReleaseClick() {
  const release = () => {
    window.clearTimeout(timeout);
    window.removeEventListener("click", swallow, true);
    window.removeEventListener("pointerdown", release, true);
  };
  const swallow = (event: MouseEvent) => {
    if (event.detail === 0) return;
    event.preventDefault();
    event.stopPropagation();
    release();
  };
  const timeout = window.setTimeout(release, 600);
  window.addEventListener("click", swallow, true);
  // Um novo toque ou clique já pertence a outro gesto, mesmo se a soltura não gerou clique.
  window.addEventListener("pointerdown", release, true);
}

/** Abre o menu ⋯ da tarefa depois que a prévia do arraste sai da tela. */
export function openTaskMenu(taskId: string) {
  window.setTimeout(() => {
    document.querySelector(`[data-task-id="${CSS.escape(taskId)}"]`)
      ?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  }, 0);
}

/** Depois de soltar um arraste, descarta o clique que o navegador gera sobre o link ou botão de origem. */
export function swallowNextClick() {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
}
