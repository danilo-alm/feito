"use client";
import {
  useEffect, useEffectEvent, useLayoutEffect, useRef, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type TouchEvent as ReactTouchEvent,
} from "react";
import type { TaskItem } from "@feito/core/types";
import { carryChanges, carryKey, carryTarget, type CarryTarget } from "../client/task-carry";
import { editTask } from "../client/task-mutations";
import { usePathname, useRouter } from "../navigation";
import { useApp } from "./app";
import { isColumnBody } from "./column-scroll";
import {
  dragPointer, holdPointer, LONG_PRESS_MS, LONG_PRESS_TOLERANCE, openTaskMenu, swallowNextClick, swallowReleaseClick, trackPointer,
} from "./drag-pointer";
import { useT } from "./language";
import { flipFrom, refreshFlip } from "./motion";
import { useTaskActions } from "./task-actions";
import { TaskRing } from "./task-row";
import { useToast } from "./ui";

/** Tempo parado sobre um projeto do menu lateral, com a tarefa na mão, até ele abrir. */
const HOLD_MS = 700;
/** Distância que o mouse precisa andar para o clique virar arraste. */
const DISTANCE = 6;
/** Faixa junto às bordas em que o arraste rola, e a maior velocidade (px por quadro). */
const EDGE = 48;
const MAX_STEP = 12;

/**
 * Tarefa na mão do usuário. Enquanto a tela de origem conduz o arraste, este módulo só cuida do menu lateral.
 * Quando um projeto se abre no meio do gesto (ou numa lista sem arraste próprio, desde o começo), o arraste fica `detached`:
 * a tela de origem pode sair e o gesto continua daqui.
 */
type Carry = {
  task: TaskItem;
  touch: boolean;
  detached: boolean;
  /** Projeto aberto no meio do gesto, que recebe a tarefa solta no conteúdo. */
  opened: string | null;
  target: CarryTarget | null;
  /** O destino é um projeto que se abre se o usuário continuar segurando. */
  opening: boolean;
  overSidebar: boolean;
};
type Host = {
  drop: (task: TaskItem, target: CarryTarget) => void;
  isAt: (projectId: string) => boolean;
  open: (projectId: string) => void;
  cancelled: () => void;
};

let carry: Carry | null = null;
let host: Host | null = null;
let landing: { projectId: string; land: () => boolean } | null = null;
let gesture: { event: Event; onDetach?: () => void; stop: () => void } | null = null;
let holdTimer: number | undefined;
/** Gestos que seguiram para outra tela: a biblioteca de arraste da origem ainda avisa o fim deles. */
const handedOver = new WeakSet<Event>();
const listeners = new Set<() => void>();
const movers = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
function setCarry(next: Carry | null) {
  carry = next;
  for (const listener of listeners) listener();
}

export const useTaskCarry = () => useSyncExternalStore(subscribe, () => carry, () => null);

/** Avisa a cada movimento do ponteiro, inclusive quando o toque começou num elemento que já saiu da tela. */
export function onCarryMove(listener: () => void) {
  movers.add(listener);
  return () => { movers.delete(listener); };
}

/** Tela que recebe a tarefa solta no conteúdo; `land` responde falso quando não há um lugar escolhido. */
export function registerLanding(projectId: string, land: () => boolean) {
  const current = { projectId, land };
  landing = current;
  return () => { if (landing === current) landing = null; };
}

export const inSidebar = (x: number, y: number) => !!document.elementFromPoint(x, y)?.closest(".app > .side");

function opens(target: CarryTarget | null) {
  return !!carry && target?.kind === "project" && carry.opened !== target.id && (carry.detached || !host?.isAt(target.id));
}

function retarget() {
  const point = dragPointer();
  if (!carry || !point) return;
  const node = document.elementFromPoint(point.x, point.y);
  const target = carryTarget(node?.closest<HTMLElement>(".app > .side [data-task-drop]")?.dataset.taskDrop);
  const overSidebar = !!node?.closest(".app > .side");
  const same = (target && carryKey(target)) === (carry.target && carryKey(carry.target));
  if (same && overSidebar === carry.overSidebar) return;
  const opening = same ? carry.opening : opens(target);
  if (!same) {
    window.clearTimeout(holdTimer);
    if (opening && target?.kind === "project") holdTimer = window.setTimeout(() => openProject(target.id), HOLD_MS);
  }
  setCarry({ ...carry, target: same ? carry.target : target, opening, overSidebar });
}

function openProject(id: string) {
  if (!carry || !gesture) return;
  if (!carry.detached) {
    handedOver.add(gesture.event);
    gesture.onDetach?.();
  }
  setCarry({ ...carry, detached: true, opened: id, opening: false });
  host?.open(id);
}

function finish() {
  window.clearTimeout(holdTimer);
  gesture?.stop();
  gesture = null;
  holdPointer(false);
  setCarry(null);
}

/** Solta uma tarefa que já não pertence à tela de origem. */
function release() {
  if (!carry) return;
  retarget();
  const { task, target, opened, overSidebar } = carry;
  const land = landing?.projectId === opened ? landing?.land : undefined;
  refreshFlip();
  flipFrom(task.id, document.querySelector<HTMLElement>(".carry-overlay"));
  finish();
  if (target) host?.drop(task, target);
  // Solta no projeto aberto fora de qualquer seção, ou antes de ele carregar: vale como soltar no menu lateral.
  else if (opened && !overSidebar && !land?.()) host?.drop(task, { kind: "project", id: opened });
}

function cancel() {
  finish();
  host?.cancelled();
}

function start(task: TaskItem, event: Event, detached: boolean, onDetach?: () => void) {
  if (carry) finish();
  const touch = event.type === "touchstart";
  // O toque continua chegando ao elemento em que começou, mesmo depois de ele sair da página.
  const node: EventTarget = touch ? event.target! : window;
  const move = (moveEvent: Event) => {
    if (!carry) return;
    if (carry.detached && !touch && (moveEvent as PointerEvent).buttons === 0) return cancel();
    if (carry.detached && moveEvent.cancelable) moveEvent.preventDefault();
    trackPointer(moveEvent as PointerEvent | TouchEvent);
    retarget();
    for (const listener of movers) listener();
  };
  const end = () => {
    if (!carry?.detached) return;
    if (touch) swallowReleaseClick();
    else swallowNextClick();
    release();
  };
  const abort = () => { if (carry?.detached) cancel(); };
  const key = (keyEvent: KeyboardEvent) => {
    if (keyEvent.key !== "Escape" || !carry?.detached) return;
    keyEvent.preventDefault();
    keyEvent.stopPropagation();
    cancel();
    // O botão ainda está apertado: soltá-lo não pode abrir a tarefa sob o ponteiro.
    window.addEventListener("pointerup", swallowNextClick, { capture: true, once: true });
  };
  const [moveType, endType, cancelType] = touch ? ["touchmove", "touchend", "touchcancel"] : ["pointermove", "pointerup", "pointercancel"];
  node.addEventListener(moveType, move, { capture: true, passive: false });
  node.addEventListener(endType, end, true);
  node.addEventListener(cancelType, abort, true);
  window.addEventListener("keydown", key, true);
  document.addEventListener("visibilitychange", abort);
  gesture = {
    event, onDetach,
    stop: () => {
      node.removeEventListener(moveType, move, true);
      node.removeEventListener(endType, end, true);
      node.removeEventListener(cancelType, abort, true);
      window.removeEventListener("keydown", key, true);
      document.removeEventListener("visibilitychange", abort);
    },
  };
  holdPointer(true);
  setCarry({ task, touch, detached, opened: null, target: null, opening: false, overSidebar: false });
}

/**
 * Começo de um arraste conduzido pela própria tela (projeto, calendário, régua do dia).
 * `onDetach` limpa a prévia dela quando a tarefa segue para um projeto aberto no meio do gesto.
 */
export function attachCarry(task: TaskItem, event: Event, onDetach: () => void) {
  start(task, event, false, onDetach);
}

/** Fim desse arraste. Verdadeiro quando a tela não deve mover nada: a tarefa caiu no menu lateral ou seguiu para outro projeto. */
export function releaseCarry(event: Event, drop = true) {
  if (handedOver.has(event)) return true;
  if (!carry || gesture?.event !== event) return false;
  retarget();
  const { task, target } = carry;
  finish();
  if (!drop || !target) return false;
  host?.drop(task, target);
  return true;
}

const sidebarShown = () => !!document.querySelector<HTMLElement>(".app > .side")?.offsetWidth;

function press(task: TaskItem, event: MouseEvent | TouchEvent) {
  const touch = "touches" in event;
  const { clientX: x, clientY: y } = touch ? event.touches[0] : event;
  const node: EventTarget = touch ? event.target! : window;
  const [moveType, endType, cancelType] = touch ? ["touchmove", "touchend", "touchcancel"] : ["pointermove", "pointerup", "pointercancel"];
  const stop = () => {
    window.clearTimeout(timer);
    node.removeEventListener(moveType, move, true);
    node.removeEventListener(endType, stop, true);
    node.removeEventListener(cancelType, stop, true);
    window.removeEventListener("dragstart", preventDefault, true);
  };
  const begin = (moved: Event) => {
    stop();
    getSelection()?.removeAllRanges();
    start(task, event, true);
    trackPointer(moved as PointerEvent | TouchEvent);
  };
  const move = (moveEvent: Event) => {
    const point = touch ? (moveEvent as TouchEvent).touches[0] : moveEvent as PointerEvent;
    const distance = Math.hypot(point.clientX - x, point.clientY - y);
    if (touch) {
      if (distance > LONG_PRESS_TOLERANCE) stop();
    } else if (distance > DISTANCE) {
      if (sidebarShown()) begin(moveEvent);
      else stop();
    }
  };
  const hold = () => {
    if (!sidebarShown()) {
      stop();
      swallowReleaseClick();
      openTaskMenu(task.id);
      return;
    }
    begin(event);
    // Solto sem mover, o toque prolongado abre o menu da tarefa, como nas listas dos projetos.
    let moved = false;
    const track = (moveEvent: Event) => {
      const point = (moveEvent as TouchEvent).touches[0];
      moved ||= Math.hypot(point.clientX - x, point.clientY - y) > LONG_PRESS_TOLERANCE;
    };
    node.addEventListener("touchmove", track);
    node.addEventListener("touchend", () => {
      node.removeEventListener("touchmove", track);
      if (!moved) openTaskMenu(task.id);
    }, { once: true });
  };
  const timer = touch ? window.setTimeout(hold, LONG_PRESS_MS) : undefined;
  node.addEventListener(moveType, move, true);
  node.addEventListener(endType, stop, true);
  node.addEventListener(cancelType, stop, true);
  window.addEventListener("dragstart", preventDefault, true);
}

const preventDefault = (event: Event) => event.preventDefault();

/** O gesto começou na própria linha, e não num campo nem num painel que ela abriu. */
function startsHere(event: ReactMouseEvent<HTMLElement> | ReactTouchEvent<HTMLElement>) {
  return event.target instanceof Element && event.currentTarget.contains(event.target)
    && !event.target.closest("input, textarea, select, [contenteditable=true]");
}

/** Linha de uma lista sem arraste próprio: pode ser levada ao menu lateral. Com `"touch"`, a tela já cuida do mouse. */
export function useCarrySource(task: TaskItem, enabled: boolean | "touch") {
  const carried = useSyncExternalStore(subscribe, () => !!enabled && !!carry?.detached && carry.task.id === task.id, () => false);
  return {
    carried,
    handlers: enabled ? {
      onMouseDown: enabled === "touch" ? undefined : (event: ReactMouseEvent<HTMLElement>) => {
        if (event.button === 0 && !event.ctrlKey && startsHere(event)) press(task, event.nativeEvent);
      },
      onTouchStart: (event: ReactTouchEvent<HTMLElement>) => {
        if (event.touches.length === 1 && startsHere(event)) press(task, event.nativeEvent);
      },
    } : {},
  };
}

/** Quanto rolar quando `at` está perto do começo ou do fim de uma área. */
function edgeStep(at: number, start: number, end: number) {
  const edge = Math.min(EDGE, (end - start) / 4);
  const strength = at < start + edge ? (at - start - edge) / edge : at > end - edge ? (at - end + edge) / edge : 0;
  return Math.round(Math.max(-1, Math.min(1, strength)) * MAX_STEP);
}

function autoScroll() {
  const point = dragPointer();
  const under = point && document.elementFromPoint(point.x, point.y);
  if (!carry || !under) return;
  const side = under.closest(".app > .side");
  // Fora do menu lateral, quem conduz o arraste também rola a tela.
  if (!side && !carry.detached) return;
  for (let node: Element | null = under; node; node = node.parentElement) {
    if (isColumnBody(node)) continue;
    const root = node === document.scrollingElement;
    const style = getComputedStyle(node);
    const box = root ? { left: 0, top: 0, right: innerWidth, bottom: innerHeight } : node.getBoundingClientRect();
    const before = [node.scrollLeft, node.scrollTop];
    if (root || /auto|scroll/.test(style.overflowY)) node.scrollTop += edgeStep(point.y, box.top, box.bottom);
    if (!root && /auto|scroll/.test(style.overflowX)) node.scrollLeft += edgeStep(point.x, box.left, box.right);
    if (node.scrollLeft !== before[0] || node.scrollTop !== before[1]) {
      retarget();
      return;
    }
    if (node === side) return;
  }
}

/** Prévia da tarefa na mão, destaque do destino no menu lateral e o que acontece ao soltar. */
export function TaskCarryLayer() {
  const t = useT();
  const app = useApp();
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const actions = useTaskActions();
  const current = useTaskCarry();
  const preview = useRef<HTMLDivElement>(null);
  const hrefOf = (projectId: string) => projectId === app.me.inboxProjectId ? "/inbox" : `/projects/${projectId}`;

  const drop = useEffectEvent((task: TaskItem, target: CarryTarget) => {
    if (!carryChanges(task, target, app.reference)) return;
    if (target.kind === "today") return void actions.reschedule(task, app.reference);
    if (target.kind === "completed") return void actions.complete(task);
    if (target.kind === "label") {
      const name = app.nav?.labels.find((label) => label.id === target.id)?.name;
      return void app.run(() => editTask(app.taskContext, task, (ids) => [...ids.filter((id) => id !== target.id), target.id]),
        { success: t("Etiqueta “{0}” adicionada", [name]) });
    }
    const name = target.id === app.me.inboxProjectId ? t("Entrada") : app.nav?.projects.find((project) => project.id === target.id)?.name;
    void app.run(() => editTask(app.taskContext, task, { destination: { projectId: target.id, sectionId: null } }),
      { success: t("Movida para “{0}”", [name]) });
  });
  const isAt = useEffectEvent((projectId: string) => pathname === hrefOf(projectId));
  const open = useEffectEvent((projectId: string) => {
    if (!isAt(projectId)) router.push(hrefOf(projectId));
  });
  const cancelled = useEffectEvent(() => toast(t("Arraste cancelado — a tarefa voltou ao lugar")));
  useEffect(() => {
    host = {
      drop: (task, target) => drop(task, target), isAt: (id) => isAt(id), open: (id) => open(id), cancelled: () => cancelled(),
    };
    return () => {
      host = null;
      if (carry) finish();
    };
  }, []);

  const active = !!current;
  useEffect(() => {
    if (!active) return;
    let frame = requestAnimationFrame(function tick() {
      frame = requestAnimationFrame(tick);
      autoScroll();
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);

  const over = current?.target ? carryKey(current.target) : null;
  const holding = !!current?.opening;
  useLayoutEffect(() => {
    const row = over && document.querySelector<HTMLElement>(`.app > .side [data-task-drop="${CSS.escape(over)}"]`);
    if (!row) return;
    row.dataset.carryOver = holding ? "hold" : "";
    return () => { delete row.dataset.carryOver; };
  }, [over, holding]);

  const overSidebar = !!current?.overSidebar;
  useLayoutEffect(() => {
    // Sobre o menu lateral, a prévia grande da tela de origem cobriria o destino.
    document.body.toggleAttribute("data-carry-sidebar", overSidebar);
    return () => document.body.removeAttribute("data-carry-sidebar");
  }, [overSidebar]);

  const shown = !!current && (current.detached || overSidebar);
  useLayoutEffect(() => {
    if (!shown) return;
    const follow = () => {
      const point = dragPointer();
      if (point && preview.current) preview.current.style.transform = `translate(${point.x}px, ${point.y}px)`;
    };
    follow();
    return onCarryMove(follow);
  }, [shown]);

  if (!shown) return null;
  return (
    <div ref={preview} className="drag-overlay carry-overlay" data-touch={current.touch || undefined} aria-hidden="true">
      <div className="carry-chip"><TaskRing task={current.task} /><span>{current.task.title}</span></div>
    </div>
  );
}
