"use client";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import type { TaskItem } from "@feito/core/types";
import { projectStyle } from "../client/colors";
import { isTemporaryTask } from "../client/task-mutations";
import { clockNow, formatTime, recurrenceLabel } from "../client/dates";
import { useApp } from "./app";
import { swallowNextClick } from "./drag-pointer";
import { attachCarry, releaseCarry, useCarrySource } from "./task-carry";
import { FlatGroup } from "./flat-list";
import { IconFlag, IconRepeat } from "./icons";
import { useT } from "./language";
import { flipFrom } from "./motion";
import { ProjectGlyph } from "./project-style";
import { Checkbox, type TaskActions } from "./task-row";

const HOUR = 48;
// Cada bloco ocupa visualmente uns 50 minutos; tarefas mais próximas que isso dividem a largura.
const SPAN = 50;

/** Precisão do arraste para a régua, em minutos. */
const SNAP = 15;
/** Distância que o ponteiro precisa andar para o clique virar arraste. */
const DRAG_THRESHOLD = 5;

const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

const minutesOf = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

/** Hora atual no fuso da conta, como HH:MM. */
function useNow(timezone: string) {
  const read = () => clockNow(timezone);
  const [now, setNow] = useState(read);
  useEffect(() => {
    const timer = setInterval(() => setNow(read()), 30_000);
    return () => clearInterval(timer);
    // `read` só depende do fuso.
  }, [timezone]);
  return now;
}

type Placed = { task: TaskItem; start: number; lane: number; lanes: number };

/** Distribui as tarefas em faixas: as que se sobrepõem no tempo ficam lado a lado. */
export function placeByTime(tasks: TaskItem[], spanFor: (task: TaskItem) => number = () => SPAN): Placed[] {
  const sorted = tasks.map((task) => ({ task, start: minutesOf(task.dueTime!) })).sort((a, b) => a.start - b.start);
  const placed: Placed[] = [];
  let cluster: Placed[] = [];
  let clusterEnd = -1;
  let laneEnds: number[] = [];
  const close = () => {
    const lanes = Math.max(1, laneEnds.length);
    cluster.forEach((item) => { item.lanes = lanes; });
    cluster = [];
    laneEnds = [];
  };
  for (const { task, start } of sorted) {
    const end = start + spanFor(task);
    if (start >= clusterEnd) close();
    let lane = laneEnds.findIndex((end) => end <= start);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = end;
    const item = { task, start, lane, lanes: 1 };
    cluster.push(item);
    placed.push(item);
    clusterEnd = Math.max(clusterEnd, end);
  }
  close();
  return placed;
}

// A ausência de destino cancela o arraste; "untimed" remove só o horário.
type DropTarget = number | "untimed" | null;
type Drag = { task: TaskItem; x: number; y: number; target: DropTarget };

/** Rolagem mais próxima (a página rola dentro do conteúdo, não na janela). */
function scrollerOf(node: HTMLElement | null) {
  for (let parent = node?.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && parent.scrollHeight > parent.clientHeight) return parent;
  }
  return document.scrollingElement as HTMLElement | null;
}

/**
 * A régua define o horário em passos de 15 minutos. A lista Sem horário o remove.
 * Uma atrasada solta em qualquer um dos dois passa para hoje.
 * Só com mouse ou caneta: no toque, o toque prolongado abre o menu e o horário fica no detalhe.
 */
function useScheduleDrag({ tasks, reference, grid, untimedZone, range, mobile, onDrop }: {
  tasks: TaskItem[]; reference: string; grid: RefObject<HTMLDivElement | null>; untimedZone: RefObject<HTMLDivElement | null>;
  range: { first: number; last: number }; mobile: boolean; onDrop: (task: TaskItem, time: string | null) => void;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const cancelDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelDrag.current?.(), [mobile]);
  const latest = useRef({ tasks, reference, range, onDrop });
  latest.current = { tasks, reference, range, onDrop };

  /** Se soltar nesse destino muda a data ou o horário. */
  const changes = (task: TaskItem, time: string | null) => task.dueDate !== latest.current.reference || task.dueTime !== time;

  const targetAt = (x: number, y: number, offset: number, canDropUntimed: boolean): DropTarget => {
    const zone = canDropUntimed ? untimedZone.current?.getBoundingClientRect() : null;
    if (zone && x >= zone.left && x <= zone.right && y >= zone.top && y <= zone.bottom) return "untimed";

    const rect = grid.current?.getBoundingClientRect();
    if (!rect || x < rect.left || x > rect.right || y < rect.top - HOUR / 2 || y > rect.bottom) return null;
    const { first, last } = latest.current.range;
    const raw = first * 60 + (y - rect.top - offset) / HOUR * 60;
    const snapped = Math.round(raw / SNAP) * SNAP;
    return Math.min(Math.max(snapped, first * 60), Math.min(24 * 60 - SNAP, (last + 1) * 60 - SNAP));
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || event.pointerType === "touch" || cancelDrag.current) return;
    const target = event.target as Element;
    if (target.closest(".t-acts, .chk, .t-meta button, .t-origin, input, textarea, [contenteditable=true]")) return;
    const row = target.closest<HTMLElement>(".task[data-task-id], .tl-block[data-task-id]");
    const task = row && latest.current.tasks.find((item) => item.id === row.dataset.taskId);
    if (!task || task.status !== "active") return;
    const start = { x: event.clientX, y: event.clientY };
    const pointerId = event.pointerId;
    const gesture = event.nativeEvent;
    const rect = grid.current?.getBoundingClientRect();
    if (!rect) return;
    // Mantém o ponto de pega do bloco em relação à linha do horário original. Linhas da lista lateral não têm essa linha.
    const offset = row.matches(".tl-block") && task.dueTime
      ? start.y - rect.top - (minutesOf(task.dueTime) - latest.current.range.first * 60) / 60 * HOUR : 0;
    let active = false;
    let cancelled = false;
    let point = start;
    let frame = 0;
    const scroller = scrollerOf(grid.current);

    const dropTarget = () => targetAt(point.x, point.y, offset, changes(task, null));
    const update = () => setDrag({ task, x: point.x, y: point.y, target: dropTarget() });
    // Perto da borda da área rolável, a página rola para alcançar as horas fora da tela.
    const scroll = () => {
      frame = 0;
      if (!active || !scroller) return;
      const box = scroller === document.scrollingElement ? { top: 0, bottom: innerHeight } : scroller.getBoundingClientRect();
      const edge = 48;
      const speed = point.y < box.top + edge ? -(box.top + edge - point.y) : point.y > box.bottom - edge ? point.y - (box.bottom - edge) : 0;
      if (!speed) return;
      scroller.scrollTop += Math.max(-18, Math.min(18, speed / 3));
      update();
      frame = requestAnimationFrame(scroll);
    };
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId || cancelled) return;
      point = { x: moveEvent.clientX, y: moveEvent.clientY };
      if (!active) {
        if (Math.hypot(point.x - start.x, point.y - start.y) < DRAG_THRESHOLD) return;
        active = true;
        document.documentElement.classList.add("tl-dragging");
        row.classList.add("tl-source");
        getSelection()?.removeAllRanges();
        attachCarry(task, gesture, () => finish(false));
      }
      moveEvent.preventDefault();
      update();
      if (!frame) frame = requestAnimationFrame(scroll);
    };
    const clearPreview = () => {
      active = false;
      cancelAnimationFrame(frame);
      document.documentElement.classList.remove("tl-dragging");
      row.classList.remove("tl-source");
      setDrag(null);
    };
    const finish = (drop: boolean) => {
      cancelDrag.current = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      if (active || cancelled) swallowNextClick();
      if (!active) return;
      const carried = releaseCarry(gesture, drop);
      clearPreview();
      if (carried) return;
      const target = drop ? dropTarget() : null;
      if (target === null) return;
      const time = target === "untimed" ? null : clock(target);
      const current = latest.current.tasks.find((item) => item.id === task.id);
      if (current?.status === "active" && changes(current, time)) latest.current.onDrop(current, time);
    };
    const up = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return;
      point = { x: upEvent.clientX, y: upEvent.clientY };
      finish(true);
    };
    const cancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId === pointerId) finish(false);
    };
    const key = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== "Escape" || !active) return;
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      cancelled = true;
      releaseCarry(gesture, false);
      clearPreview();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
    cancelDrag.current = () => finish(false);
  };

  return { drag, onPointerDown };
}

function TimelineBlock({ task, actions, style, compact }: { task: TaskItem; actions: TaskActions; style?: CSSProperties; compact?: boolean }) {
  const t = useT();
  const app = useApp();
  const source = useCarrySource(task, task.status === "active" && !isTemporaryTask(task.id) && "touch");
  const color = projectStyle(task.origin?.isInbox ? null : task.projectId).color ?? "var(--text-2)";
  const project = task.origin ? (task.origin.isInbox ? t("Entrada") : task.origin.projectName) : null;
  return (
    <div className={`tl-block${task.status === "completed" ? " done-t" : ""}${source.carried ? " drag-src" : ""}`} {...source.handlers} data-task-id={task.id} style={{ "--proj": color, ...style } as CSSProperties}>
      <Checkbox task={task} onToggle={() => actions.toggle(task)} />
      <span className="tl-time">{task.dueTime && formatTime(task.dueTime, app.timeFormat)}</span>
      <button type="button" className="tl-title" onClick={() => app.openTask(task.id)}>{task.title}</button>
      {task.status === "active" && task.priority < 4 && (
        <span className={`tl-prio p${task.priority}`} aria-label={t("Prioridade {0}", [task.priority])}>
          <IconFlag className={task.priority === 1 ? "fill" : undefined} />P{task.priority}
        </span>
      )}
      {task.recurrence && (
        <span className="tl-repeat" role="img" aria-label={t("Repetir: {0}", [recurrenceLabel(task.recurrence)])}><IconRepeat /></span>
      )}
      {project && (
        <span className="tl-project" data-tooltip={compact ? project : undefined}>
          <ProjectGlyph id={task.origin?.isInbox ? null : task.projectId} />{!compact && <span>{project}</span>}
        </span>
      )}
    </div>
  );
}

/**
 * Agenda: as tarefas com horário de hoje numa régua de horas, com a hora atual marcada.
 * Atrasadas e sem horário ficam ao lado (abaixo, no celular).
 */
export function DayTimeline({ reference, timed, untimed, overdue, actions, mobile, addTask, empty }: {
  reference: string; timed: TaskItem[]; untimed: TaskItem[]; overdue: TaskItem[];
  actions: TaskActions; mobile: boolean; addTask: ReactNode;
  /** Estado vazio do dia, no grupo Sem horário quando ele está vazio. */
  empty?: ReactNode;
}) {
  const t = useT();
  const app = useApp();
  const now = useNow(app.timezone);
  const nowLabel = formatTime(now, app.timeFormat);
  const isToday = reference === app.reference;
  const nowMinutes = minutesOf(now);
  const times = timed.map((task) => minutesOf(task.dueTime!));
  const first = Math.min(8, ...times.map((value) => Math.floor(value / 60)), isToday ? Math.floor(nowMinutes / 60) : 24);
  const last = Math.max(20, ...times.map((value) => Math.floor(value / 60) + 1), isToday ? Math.ceil(nowMinutes / 60) : 0);
  const hours = Array.from({ length: last - first + 1 }, (_, index) => first + index);
  const top = (minutes: number) => (minutes - first * 60) / 60 * HOUR;
  const grid = useRef<HTMLDivElement>(null);
  const untimedZone = useRef<HTMLDivElement>(null);
  const slotPreview = useRef<HTMLDivElement>(null);
  const pointerPreview = useRef<HTMLDivElement>(null);
  const { drag, onPointerDown } = useScheduleDrag({
    tasks: [...overdue, ...timed, ...untimed], reference, grid, untimedZone, range: { first, last }, mobile,
    onDrop: (task, time) => {
      flipFrom(task.id, time === null ? pointerPreview.current : slotPreview.current ?? pointerPreview.current);
      void actions.reschedule(task, reference, time);
    },
  });
  const minutes = typeof drag?.target === "number" ? drag.target : null;
  const overUntimed = drag?.target === "untimed";
  const side = (
    <>
      {overdue.length > 0 && (
        <div className="tl-overdue" onPointerDown={onPointerDown}>
          <FlatGroup title={t("Atrasadas")} late count={overdue.length} tasks={overdue} actions={actions} rescheduleAll collapsible carry={mobile || "touch"} />
        </div>
      )}
      <div ref={untimedZone} className={`tl-untimed${overUntimed ? " drag-over" : ""}`} onPointerDown={onPointerDown}>
        <FlatGroup title={t("Sem horário")} count={untimed.length} tasks={untimed} actions={actions} collapsible carry={mobile || "touch"}
          empty={empty ?? <p className="hint tl-empty">{t("Nada sem horário hoje.")}</p>} footer={addTask} />
      </div>
    </>
  );

  if (mobile) {
    const sorted = [...timed].sort((a, b) => minutesOf(a.dueTime!) - minutesOf(b.dueTime!));
    const nowIndex = isToday ? sorted.findIndex((task) => minutesOf(task.dueTime!) > nowMinutes) : -1;
    const nowLine = <div className="tl-now-row" aria-label={t("Agora, {0}", [nowLabel])}><span>{nowLabel}</span><i /></div>;
    return (
      <div className="tl-mobile">
        {overdue.length > 0 && <FlatGroup title={t("Atrasadas")} late count={overdue.length} tasks={overdue} actions={actions} rescheduleAll collapsible />}
        <section className="tl-list" aria-label={t("Com horário")}>
          <h2 className="tl-h">{t("Com horário")}<span className="count">{timed.length}</span></h2>
          {sorted.map((task, index) => (
            <div key={task.id}>
              {index === nowIndex && nowLine}
              <TimelineBlock task={task} actions={actions} />
            </div>
          ))}
          {isToday && nowIndex < 0 && sorted.length > 0 && nowLine}
        </section>
        <FlatGroup title={t("Sem horário")} count={untimed.length} tasks={untimed} actions={actions} collapsible empty={empty} footer={addTask} />
      </div>
    );
  }

  return (
    <div className="tl-wrap">
      <section className="tl-day" aria-label={t("Com horário")}>
        <h2 className="tl-h">{t("Com horário")}<span className="count">{timed.length}</span></h2>
        <div ref={grid} data-time-format={app.timeFormat} className={`tl-grid${drag ? " drag-over" : ""}`} style={{ height: hours.length * HOUR }} onPointerDown={onPointerDown}>
          {hours.map((hour) => (
            <div key={hour} className="tl-hour" style={{ top: (hour - first) * HOUR }} aria-hidden="true">
              <span>{formatTime(clock(hour * 60), app.timeFormat)}</span><i />
            </div>
          ))}
          {isToday && (
            <div className="tl-now" style={{ top: top(nowMinutes) }} role="img" aria-label={t("Agora, {0}", [nowLabel])}>
              <span>{nowLabel}</span><b /><i />
            </div>
          )}
          {placeByTime(timed).map(({ task, start, lane, lanes }) => (
            <TimelineBlock key={task.id} task={task} actions={actions} compact={lanes > 1}
              style={{ top: top(start) + 2, left: `calc(var(--tl-gutter) + (100% - var(--tl-gutter)) * ${lane} / ${lanes})`, width: `calc((100% - var(--tl-gutter)) / ${lanes} - 4px)`, position: "absolute" }} />
          ))}
          {drag && minutes !== null && (
            <div ref={slotPreview} className="tl-drop" style={{ transform: `translateY(${top(minutes)}px)` }} aria-hidden="true">
              <span className="tl-time">{formatTime(clock(minutes), app.timeFormat)}</span><span className="tl-drop-title">{drag.task.title}</span>
            </div>
          )}
        </div>
      </section>
      <div className="tl-side">{side}</div>
      {drag && (
        <div ref={pointerPreview} className="tl-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          {minutes !== null && <span className="tl-time">{formatTime(clock(minutes), app.timeFormat)}</span>}<span>{drag.task.title}</span>
        </div>
      )}
      <p className="sr-only" aria-live="polite">{minutes !== null ? t("Horário: {0}", [formatTime(clock(minutes), app.timeFormat)]) : overUntimed ? t("Sem horário") : ""}</p>
    </div>
  );
}
