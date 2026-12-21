"use client";

import {
  DndContext, DragOverlay, MouseSensor, useDraggable, useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragCancelEvent, type DragEndEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ProjectPage, TaskItem } from "@feito/core/types";
import {
  addDays, agendaTime, clockNow, formatTime, longDate, monthHeading, timeRange, weekday, weekdayShort, weekHead,
} from "../client/dates";
import { agendaDate } from "@feito/core/domain/product";
import { isTemporaryTask } from "../client/task-mutations";
import { useTaskView } from "./app";
import { placeByTime } from "./day-timeline";
import { RescheduleGroupAction } from "./flat-list";
import { exitingProps, flipFrom, usePresence, useSticky } from "./motion";
import { IconChevronLeft, IconChevronRight, IconClock, IconPanelRight, IconPlus, IconRepeat, IconX } from "./icons";
import { useT } from "./language";
import { useTaskActions } from "./task-actions";
import { attachCarry, releaseCarry } from "./task-carry";
import { TaskRow } from "./task-row";
import { SkeletonBlock } from "./skeleton";
import { Popover } from "./ui";
import { WeekDatePicker } from "./week-strip";

/** Sentido da última navegação: a grade nova entra deslizando desse lado. */
type Direction = "next" | "prev" | "none";

type Actions = ReturnType<typeof useTaskActions>;
/** Destino de um arraste: a faixa sem horário ou um horário exato. */
type CalendarDropTarget = { date: string; time: string | null };

const OVERDUE_KEY = "feito:calendar-overdue";
/** Altura de uma hora na grade da semana, em px (`--pcal-hour` no CSS). */
export const CALENDAR_HOUR = 56;
/** Precisão da grade, em minutos. */
const SNAP = 15;
const CALENDAR_TASK_MINUTES = 30;
const CALENDAR_TASK_HEIGHT = CALENDAR_TASK_MINUTES / 60 * CALENDAR_HOUR;
type AddOnDate = (date: string, time?: string) => void;
type CalendarSlot = { date: string; time: string };
/** Tarefas sem horário visíveis por dia antes de “+N mais”. */
const MAX_UNTIMED = 2;
/** Prefixo dos itens do painel Atrasadas: a mesma tarefa pode estar na grade de uma semana passada. */
const LATE_PREFIX = "late:";

const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const minutesOf = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};
const blockMinutes = (task: TaskItem) => Math.max(CALENDAR_TASK_MINUTES, task.durationMinutes ?? 0);
const blockEnd = (start: number, task: TaskItem) => Math.min(start + blockMinutes(task), 24 * 60);

function stored(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Sem armazenamento local, a preferência vale só nesta visita.
  }
}

/** Domingo da semana que contém a data. */
export function calendarWeekStart(date: string) {
  return addDays(date, -weekday(date));
}

/** Sem horário primeiro (por prioridade), depois as tarefas com horário em ordem. */
export function calendarOrder(a: TaskItem, b: TaskItem) {
  const [left, right] = [agendaTime(a), agendaTime(b)];
  if (!left !== !right) return left ? 1 : -1;
  if (left && right && left !== right) return left < right ? -1 : 1;
  if (a.status !== b.status) return a.status === "active" ? -1 : 1;
  return a.priority - b.priority;
}

/** Data e horário que um arraste grava; `null` quando nada muda. */
export function calendarDrop(task: Pick<TaskItem, "dueDate" | "dueTime">, drop: CalendarDropTarget) {
  if (drop.date === task.dueDate && drop.time === task.dueTime) return null;
  return { dueDate: drop.date, dueTime: drop.time };
}

/** Horário de um ponto da coluna do dia (px a partir da meia-noite), em passos de 15 minutos. */
export function calendarDropTime(offset: number) {
  const snapped = Math.round(offset / CALENDAR_HOUR * 60 / SNAP) * SNAP;
  return clock(Math.min(Math.max(snapped, 0), 24 * 60 - SNAP));
}

/** Hora atual no fuso da conta, em minutos desde a meia-noite; atualiza a cada minuto. */
function useNowMinutes(timezone?: string) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!timezone) return;
    const tick = () => setNow(minutesOf(clockNow(timezone)));
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, [timezone]);
  return now;
}

/** O painel Atrasadas abre e fecha como preferência do aparelho; começa fechado. */
function useOverdueOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(stored(OVERDUE_KEY) === "open"), []);
  return [open, (next: boolean) => {
    setOpen(next);
    store(OVERDUE_KEY, next ? "open" : "closed");
  }] as const;
}

function calendarTargetAt({ x, y }: { x: number; y: number }) {
  return document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-pcal-drop]") ?? null;
}

// A faixa fixa cobre parte das colunas. O alvo é a célula visível sob o ponteiro.
const calendarCollision: CollisionDetection = ({ pointerCoordinates, droppableContainers }) => {
  const id = pointerCoordinates && calendarTargetAt(pointerCoordinates)?.dataset.pcalDrop;
  return id && droppableContainers.some((container) => container.id === id) ? [{ id }] : [];
};

/**
 * Na grade, a faixa All day remove o horário e a posição do ponteiro na coluna define o novo horário.
 * O ponto de pega de um bloco fica no lugar: o topo do bloco marca o horário novo.
 */
function useCalendarDrag(tasks: TaskItem[], flipKey: (id: string) => string, onDrop?: (task: TaskItem, change: NonNullable<ReturnType<typeof calendarDrop>>) => void) {
  const scroll = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<TaskItem | null>(null);
  const [preview, setPreview] = useState<CalendarSlot | null>(null);
  const grab = useRef(0);
  const pointer = useRef({ x: 0, y: 0 });
  const taskOf = (id: string | number) => {
    const key = String(id);
    const taskId = key.startsWith(LATE_PREFIX) ? key.slice(LATE_PREFIX.length) : key;
    return tasks.find((task) => task.id === taskId);
  };
  const targetAtPointer = (): CalendarDropTarget | null => {
    const target = calendarTargetAt(pointer.current);
    if (!target?.dataset.pcalDrop || !scroll.current?.contains(target)) return null;
    const [kind, date] = target.dataset.pcalDrop.split("|");
    if (kind === "allday") return { date, time: null };
    return { date, time: calendarDropTime(pointer.current.y - grab.current - target.getBoundingClientRect().top) };
  };
  useEffect(() => {
    if (!dragging) return;
    const updatePreview = () => {
      const drop = targetAtPointer();
      const next = drop?.time ? { date: drop.date, time: drop.time } : null;
      setPreview((current) => current?.date === next?.date && current?.time === next?.time ? current : next);
    };
    const track = (event: MouseEvent) => {
      pointer.current = { x: event.clientX, y: event.clientY };
      updatePreview();
    };
    window.addEventListener("mousemove", track, true);
    window.addEventListener("mouseup", track, true);
    window.addEventListener("scroll", updatePreview, true);
    return () => {
      window.removeEventListener("mousemove", track, true);
      window.removeEventListener("mouseup", track, true);
      window.removeEventListener("scroll", updatePreview, true);
    };
  }, [dragging]);
  const reset = () => {
    setDragging(null);
    setPreview(null);
  };
  return {
    dragging, preview, scroll,
    autoScroll: {
      layoutShiftCompensation: false,
      // A faixa fixa fica na borda da grade, mas soltar nela não deve fazer as horas rolarem.
      canScroll: (element: Element) => element === scroll.current
        && !calendarTargetAt(pointer.current)?.closest(".pcal-wtop"),
    },
    onDragStart: (event: DragStartEvent) => {
      const dragged = taskOf(event.active.id);
      setDragging(dragged ?? null);
      if (dragged) attachCarry(dragged, event.activatorEvent, reset);
      const { clientX, clientY } = event.activatorEvent as MouseEvent;
      pointer.current = { x: clientX, y: clientY };
      const top = event.active.rect.current.initial?.top;
      grab.current = event.active.data.current?.timed && top !== undefined ? clientY - top : 8;
    },
    onDragCancel: (event: DragCancelEvent) => {
      releaseCarry(event.activatorEvent, false);
      reset();
    },
    onDragEnd: (event: DragEndEvent) => {
      const task = taskOf(event.active.id);
      const drop = targetAtPointer();
      const carried = releaseCarry(event.activatorEvent);
      reset();
      if (carried) return;
      if (!task || !drop) return;
      const change = calendarDrop(task, drop);
      if (!change) return;
      const slot = drop.time ? scroll.current?.querySelector<HTMLElement>(".pcal-drop") : null;
      flipFrom(flipKey(task.id), slot ?? document.querySelector<HTMLElement>(".pcal-drag"));
      onDrop?.(task, change);
    },
  };
}

function ChipBody({ task }: { task: TaskItem }) {
  const { timeFormat } = useTaskView();
  const t = useT();
  return (
    <>
      <span className="pcal-ring" aria-hidden="true" />
      <span className="pcal-name">{task.title}</span>
      {task.recurrence && <IconRepeat className="sm pcal-rep" label={t("Recorrente")} />}
      {agendaTime(task) && <span className="pcal-time">{formatTime(agendaTime(task)!, timeFormat)}</span>}
    </>
  );
}

const chipClasses = (base: string, task: TaskItem, dragging = false) => [base, `p${task.priority}`,
  task.status === "completed" ? "done" : "", task.overdue ? "late" : "", dragging ? "drag-src" : ""].filter(Boolean).join(" ");

function CalendarChip({ task, disabled, flip }: { task: TaskItem; disabled: boolean; flip: string }) {
  const app = useTaskView();
  const locked = disabled || task.status !== "active" || isTemporaryTask(task.id);
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: task.id, disabled: locked });
  return (
    <button ref={setNodeRef} type="button" className={chipClasses("pcal-chip", task, isDragging)} data-task-id={task.id} data-flip={flip}
      onClick={() => app.openTask(task.id)} {...listeners} aria-describedby={locked ? undefined : attributes["aria-describedby"]}>
      <ChipBody task={task} />
    </button>
  );
}

/** Chip sem arraste, para o celular. */
function StaticChip({ task }: { task: TaskItem }) {
  const app = useTaskView();
  return (
    <button type="button" className={chipClasses("pcal-chip", task)} data-task-id={task.id} onClick={() => app.openTask(task.id)}>
      <ChipBody task={task} />
    </button>
  );
}

function BlockBody({ task }: { task: TaskItem }) {
  const { timeFormat } = useTaskView();
  const t = useT();
  const time = agendaTime(task);
  const wraps = (task.durationMinutes ?? 0) >= 45;
  return (
    <>
      <span className="pcal-block-head" data-wrap={wraps || undefined}>
        <span className="pcal-ring" aria-hidden="true" /><span className="pcal-name">{task.title}</span>
      </span>
      <span className="pcal-block-meta">
        {time && timeRange(time, task.durationMinutes, timeFormat)}
        {task.recurrence && <IconRepeat className="sm" label={t("Recorrente")} />}
      </span>
    </>
  );
}

/** Tarefa com horário na coluna do dia: começa no minuto marcado e divide a largura com as que se sobrepõem. */
function CalendarBlock({ task, disabled, flip, style }: { task: TaskItem; disabled: boolean; flip: string; style: CSSProperties }) {
  const app = useTaskView();
  const locked = disabled || task.status !== "active" || isTemporaryTask(task.id);
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: task.id, disabled: locked, data: { timed: true } });
  return (
    <button ref={setNodeRef} type="button" className={chipClasses("pcal-block", task, isDragging)} style={style} data-task-id={task.id}
      data-flip={flip} onClick={() => app.openTask(task.id)} {...listeners} aria-describedby={locked ? undefined : attributes["aria-describedby"]}>
      <BlockBody task={task} />
    </button>
  );
}

function StaticBlock({ task, style }: { task: TaskItem; style: CSSProperties }) {
  const app = useTaskView();
  return (
    <button type="button" className={chipClasses("pcal-block", task)} style={style} data-task-id={task.id} onClick={() => app.openTask(task.id)}>
      <BlockBody task={task} />
    </button>
  );
}

/** Posição de cada tarefa com horário na coluna, a partir de `first` horas. */
export function calendarBlocks(tasks: TaskItem[], first = 0) {
  return placeByTime(tasks, blockMinutes).map(({ task, start, lane, lanes }) => ({
    task,
    style: {
      top: (start - first * 60) / 60 * CALENDAR_HOUR,
      height: hourOffset(blockEnd(start, task) - start),
      left: `calc(100% * ${lane} / ${lanes} + 3px)`,
      width: `calc(100% / ${lanes} - 6px)`,
    } satisfies CSSProperties,
  }));
}

function DayDrop({ id, className, label, children }: { id: string; className: string; label?: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return <div ref={setNodeRef} data-pcal-drop={id} className={`${className}${isOver ? " target" : ""}`} role="group" aria-label={label}>{children}</div>;
}

type Chip = (task: TaskItem) => ReactNode;
type Block = (task: TaskItem, style: CSSProperties) => ReactNode;

/** Coluna de um dia na grade da semana: recebe tarefas soltas em qualquer altura. */
function DayColumn({ date, label, weekend, children }: { date: string; label: string; weekend: boolean; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: `col|${date}` });
  return (
    <div ref={setNodeRef} data-pcal-drop={`col|${date}`} data-pcal-col={date} className={`pcal-col${weekend ? " weekend" : ""}`} role="group" aria-label={label}>
      {children}
    </div>
  );
}

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const hourOffset = (minutes: number) => minutes / 60 * CALENDAR_HOUR;

function CalendarClock({ now, top }: { now: number; top: number }) {
  const t = useT();
  const { timeFormat } = useTaskView();
  const label = formatTime(clock(now), timeFormat);
  return <span className="pcal-now-label" style={{ top }} role="img" aria-label={t("Agora, {0}", [label])}>{label}</span>;
}

function calendarSlotAt(target: EventTarget | null, clientY: number): CalendarSlot | null {
  if (!(target instanceof HTMLElement) || !target.dataset.pcalCol) return null;
  return { date: target.dataset.pcalCol, time: calendarDropTime(clientY - target.getBoundingClientRect().top) };
}

function WeekGrid({ dates, reference, byDate, chip, block, preview, dragging, onAdd, loading = false }: {
  dates: string[]; reference: string; byDate: Map<string, TaskItem[]>; chip: Chip; block: Block;
  preview: CalendarSlot | null; dragging: TaskItem | null; onAdd?: AddOnDate; loading?: boolean;
}) {
  const t = useT();
  const { timeFormat, timezone } = useTaskView();
  const now = useNowMinutes(timezone);
  const showsToday = dates.includes(reference);
  const nowTop = now === null ? null : hourOffset(now);
  const week = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const [hoverSlot, setHoverSlot] = useState<CalendarSlot | null>(null);
  const clearHover = () => {
    pointer.current = null;
    setHoverSlot(null);
  };
  const updateHover = (target: EventTarget | null, y: number) => {
    const slot = calendarSlotAt(target, y);
    setHoverSlot((current) => current?.date === slot?.date && current?.time === slot?.time ? current : slot);
  };
  const timed = (date: string) => (byDate.get(date) ?? []).filter((task) => agendaTime(task));
  const untimed = (date: string) => (byDate.get(date) ?? []).filter((task) => !agendaTime(task));
  const earliest = Math.min(7, ...dates.flatMap((date) => timed(date).map((task) => Math.floor(minutesOf(task.dueTime!) / 60))));
  useEffect(() => {
    // Abre a grade no começo do dia (07:00 ou a primeira tarefa antes disso), sem mexer na rolagem da página.
    const box = week.current?.closest<HTMLElement>(".pcal-scroll");
    if (!box) return;
    box.scrollTop = earliest * CALENDAR_HOUR;
    box.scrollLeft = 0;
    // Só ao abrir a semana: tarefas novas não puxam a rolagem.
  }, []);
  useEffect(() => {
    const scroll = week.current?.closest(".pcal-scroll");
    if (!scroll || !onAdd || dragging) return;
    const onScroll = () => {
      const point = pointer.current;
      if (!point) return;
      const target = document.elementFromPoint(point.x, point.y);
      updateHover(scroll.contains(target) ? target : null, point.y);
    };
    scroll.addEventListener("scroll", onScroll);
    return () => scroll.removeEventListener("scroll", onScroll);
  }, [onAdd, dragging]);
  return (
    <div className="pcal-week" ref={week} data-days={dates.length} style={{ "--pcal-days": dates.length, "--pcal-hour": `${CALENDAR_HOUR}px` } as CSSProperties}>
      <div className="pcal-wtop" data-flip-sticky-start="">
        <div className="pcal-wrow pcal-whead">
          <span />
          {dates.map((date) => (
            <div key={date} className={`pcal-wday${date === reference ? " today" : ""}`}>
              <span className="pcal-wd">{weekdayShort(date)}</span>
              <span className="pcal-dnum" aria-current={date === reference ? "date" : undefined}>{Number(date.slice(8))}</span>
              {onAdd && (
                <button type="button" className="pcal-add" aria-label={t("Adicionar tarefa em {0}", [longDate(date)])}
                  onClick={() => onAdd(date)}><IconPlus /></button>
              )}
            </div>
          ))}
        </div>
        <div className="pcal-wrow pcal-allday">
          <span className="pcal-hour" lang="en">All day</span>
          {dates.map((date) => {
            const list = untimed(date);
            return (
              <DayDrop key={date} id={`allday|${date}`} className={`pcal-wcell${weekday(date) % 6 === 0 ? " weekend" : ""}`}
                label={t("{0}, sem horário", [longDate(date)])}>
                {loading && <PlaceholderChips index={dates.indexOf(date)} />}
                {(expanded ? list : list.slice(0, MAX_UNTIMED)).map(chip)}
                {list.length > MAX_UNTIMED && (
                  <button type="button" className="pcal-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                    {expanded ? t("Mostrar menos") : t("+{0} mais", [list.length - MAX_UNTIMED])}
                  </button>
                )}
              </DayDrop>
            );
          })}
        </div>
      </div>
      <div className={`pcal-wbody${onAdd ? " can-add" : ""}`}
        onPointerMove={(event) => {
          if (!onAdd || dragging || event.pointerType === "touch" || event.buttons) return;
          pointer.current = { x: event.clientX, y: event.clientY };
          updateHover(event.target, event.clientY);
        }}
        onPointerDown={clearHover} onPointerLeave={clearHover}
        onClick={(event) => {
          if (!onAdd || dragging) return;
          const slot = calendarSlotAt(event.target, event.clientY);
          if (!slot) return;
          clearHover();
          onAdd(slot.date, slot.time);
        }}>
        <div className="pcal-hours">
          {HOURS.map((hour) => <span key={hour} className="pcal-hour" aria-hidden="true">{hour ? formatTime(clock(hour * 60), timeFormat) : ""}</span>)}
          {now !== null && nowTop !== null && <CalendarClock now={now} top={nowTop} />}
        </div>
        {dates.map((date) => (
          <DayColumn key={date} date={date} label={longDate(date)} weekend={weekday(date) % 6 === 0}>
            {loading && <PlaceholderBlocks index={dates.indexOf(date)} />}
            {calendarBlocks(timed(date)).map(({ task, style }) => block(task, style))}
            {preview?.date === date && dragging && (
              <div className="pcal-drop" style={{
                top: hourOffset(minutesOf(preview.time)),
                height: hourOffset(blockEnd(minutesOf(preview.time), dragging) - minutesOf(preview.time)),
              }} aria-hidden="true">
                <span className="pcal-time">{timeRange(preview.time, dragging.durationMinutes, timeFormat)}</span>
                <span className="pcal-name">{dragging.title}</span>
              </div>
            )}
            {nowTop !== null && date === reference && <span className="pcal-now" style={{ top: nowTop }} aria-hidden="true" />}
          </DayColumn>
        ))}
        {nowTop !== null && !showsToday && <span className="pcal-now across" style={{ top: nowTop }} aria-hidden="true" />}
        {onAdd && !dragging && hoverSlot && (
          <div className="pcal-create-track" aria-hidden="true">
            <div className="pcal-create-line" style={{
              transform: `translate(${dates.indexOf(hoverSlot.date) * 100}%, ${hourOffset(minutesOf(hoverSlot.time))}px)`,
            }}>
              <span className="pcal-time">{formatTime(hoverSlot.time, timeFormat)}</span>
            </div>
          </div>
        )}
      </div>
      <p className="sr-only" aria-live="polite">{preview ? t("Horário: {0}", [formatTime(preview.time, timeFormat)]) : ""}</p>
    </div>
  );
}

/** Mês e ano do período, com o ano mais leve: “Dezembro 2026”. */
function PeriodTitle({ date, direction }: { date: string; direction: Direction }) {
  return (
    <h2 className="pcal-title" aria-live="polite">
      <span key={date.slice(0, 7)} className="pcal-title-text" data-dir={direction}>
        {monthHeading(date, false)} <span className="pcal-year">{date.slice(0, 4)}</span>
      </span>
    </h2>
  );
}

type CalendarNav = {
  onToday: () => void; onPrevious?: () => void; onNext: () => void;
};

function NavControls({ nav }: { nav: CalendarNav }) {
  const t = useT();
  return (
    <div className="pcal-nav" role="group" aria-label={t("Calendário")}>
      <button type="button" className="icon-btn" aria-label={t("Semana anterior")}
        disabled={!nav.onPrevious} onClick={nav.onPrevious}><IconChevronLeft /></button>
      <button type="button" className="btn ghost" onClick={nav.onToday}>{t("Hoje")}</button>
      <button type="button" className="icon-btn" aria-label={t("Próxima semana")} onClick={nav.onNext}><IconChevronRight /></button>
    </div>
  );
}

/** Item arrastável do painel Atrasadas: a linha da tarefa inteira, solta num dia ou horário da grade. */
function OverdueRow({ task, actions }: { task: TaskItem; actions: Actions }) {
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: `${LATE_PREFIX}${task.id}`, disabled: isTemporaryTask(task.id) });
  return (
    <div ref={setNodeRef} className={`pcal-overdue-row${isDragging ? " drag-src" : ""}`} {...listeners} aria-describedby={attributes["aria-describedby"]}>
      <TaskRow task={task} actions={actions} showOrigin />
    </div>
  );
}

/**
 * Atrasadas: no computador, um painel à direita com a altura da janela, que empurra o conteúdo; no celular, uma folha.
 * O botão fica na barra do calendário e some quando não há atrasadas.
 */
function OverdueControl({ tasks, actions, mobile }: { tasks: TaskItem[]; actions: Actions; mobile: boolean }) {
  const t = useT();
  const [open, setOpen] = useOverdueOpen();
  const [sheetOpen, setSheetOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const hasTasks = tasks.length > 0;
  const shown = hasTasks && (mobile ? sheetOpen : open);
  const closePanel = () => {
    setOpen(false);
    button.current?.focus();
  };
  return (
    <>
      {hasTasks && (
        <button ref={button} type="button" className={`btn pcal-late${shown ? " on" : ""}`} aria-expanded={shown}
          aria-controls={mobile || !shown ? undefined : "pcal-overdue"} aria-haspopup={mobile ? "dialog" : undefined}
          onClick={() => mobile ? setSheetOpen(!sheetOpen) : setOpen(!open)}>
          <IconClock className="pcal-late-icon" />
          <span className="pcal-btn-label">{t("Atrasadas")}</span>
          <span key={tasks.length} className="badge late pcal-count">{tasks.length}</span>
          {!mobile && <IconPanelRight className="pcal-late-panel" />}
        </button>
      )}
      {mobile ? (
        <Popover anchor={button.current} open={shown} onClose={() => setSheetOpen(false)} label={t("Atrasadas")} align="end" width={380} sheet>
          <div className="pcal-overdue-sheet">
            <div className="pcal-overdue-sub">
              <span className="badge late">{tasks.length}</span>
              <RescheduleGroupAction tasks={tasks} actions={actions} />
            </div>
            {tasks.map((task) => <TaskRow key={task.id} task={task} actions={actions} showOrigin />)}
            {!tasks.length && <p className="hint">{t("Nenhuma tarefa atrasada.")}</p>}
          </div>
        </Popover>
      ) : (
        <OverduePanel open={shown} tasks={tasks} actions={actions} onClose={closePanel} />
      )}
    </>
  );
}

function OverduePanel({ open, tasks, actions, onClose }: { open: boolean; tasks: TaskItem[]; actions: Actions; onClose: () => void }) {
  const t = useT();
  const { mounted, state } = usePresence(open, { enter: "slow", exit: "slow", appear: false });
  const visibleTasks = useSticky(tasks, open);
  const probe = useRef<HTMLSpanElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  // O painel vai para o lado da área principal, na casca do app, para ocupar a altura toda da janela.
  useEffect(() => setHost(probe.current?.closest<HTMLElement>(".app") ?? null), []);
  return (
    <>
      <span ref={probe} hidden />
      {host && mounted && createPortal(
        <aside id="pcal-overdue" className="pcal-overdue" aria-label={t("Atrasadas")} data-state={state} {...exitingProps(state)}>
          <div className="pcal-overdue-body">
            <div className="pcal-overdue-h">
              <h2>{t("Atrasadas")}</h2>
              <span className="badge late">{visibleTasks.length}</span>
              <RescheduleGroupAction tasks={visibleTasks} actions={actions} />
              <button type="button" className="icon-btn" aria-label={t("Fechar painel {0}", [t("Atrasadas")])} onClick={onClose}><IconX /></button>
            </div>
            <div className="pcal-overdue-list">
              {visibleTasks.map((task) => <OverdueRow key={task.id} task={task} actions={actions} />)}
              <p className="hint">{t("Arraste para um horário para reagendar.")}</p>
            </div>
          </div>
        </aside>,
        host,
      )}
    </>
  );
}

/**
 * Carregando: a grade já é a de verdade (datas, horas e agora não dependem da leitura); só as tarefas
 * aparecem como blocos neutros, num desenho fixo por dia da semana.
 */
const PLACEHOLDER_UNTIMED = [2, 1, 0, 1, 0, 0, 2];
const PLACEHOLDER_TIMED = [[510, 600], [600], [], [540], [], [780], []];
const PLACEHOLDER_WIDTHS = ["72%", "54%", "86%", "62%", "48%", "78%"];

function PlaceholderChips({ index, count = PLACEHOLDER_UNTIMED[index % 7] }: { index: number; count?: number }) {
  return Array.from({ length: count }, (_, item) => (
    <span key={item} className="pcal-chip pcal-sk" aria-hidden="true">
      <span className="pcal-ring" />
      <span className="pcal-name"><SkeletonBlock width={PLACEHOLDER_WIDTHS[(index + item) % PLACEHOLDER_WIDTHS.length]} height={10} /></span>
    </span>
  ));
}

function PlaceholderBlocks({ index, first = 0 }: { index: number; first?: number }) {
  return PLACEHOLDER_TIMED[index % 7].map((minutes, item) => (
    <span key={item} className="pcal-block pcal-sk" aria-hidden="true"
      style={{ top: hourOffset(minutes - first * 60), height: CALENDAR_TASK_HEIGHT, left: 3, width: "calc(100% - 6px)" }}>
      <span className="pcal-block-head">
        <span className="pcal-ring" />
        <span className="pcal-name"><SkeletonBlock width={PLACEHOLDER_WIDTHS[(index + item + 2) % PLACEHOLDER_WIDTHS.length]} height={10} /></span>
      </span>
      <span className="pcal-block-meta"><SkeletonBlock width={34} height={8} /></span>
    </span>
  ));
}

/** Leitura do calendário em andamento: a barra continua ativa, e a grade vazia recebe as tarefas quando chegarem. */
export function CalendarSkeleton({ dates, mobile }: { dates: string[]; mobile: boolean }) {
  const t = useT();
  const { reference } = useTaskView();
  const none = useMemo(() => new Map<string, TaskItem[]>(), []);
  const grid = mobile ? <MobileCalendar dates={dates} byDate={none} loading /> : (
    <WeekGrid dates={dates} reference={reference} byDate={none} chip={() => null} block={() => null}
      preview={null} dragging={null} loading />
  );
  return (
    <div className={mobile ? "pcal-loading" : "pcal-scroll pcal-loading"} role="status" aria-busy="true" aria-label={t("Carregando")}>
      <div className="pcal-view" inert aria-hidden="true">{grid}</div>
    </div>
  );
}

/** Celular: a semana no topo, e o dia escolhido com a faixa All day e a régua de horas. */
function MobileCalendar({ dates, byDate, onAdd, loading = false }: {
  dates: string[]; byDate: Map<string, TaskItem[]>;
  onAdd?: AddOnDate; loading?: boolean;
}) {
  const t = useT();
  const app = useTaskView();
  const clockMinutes = useNowMinutes(app.timezone);
  const reference = app.reference;
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked ?? (dates.includes(reference) ? reference : dates[0]);
  const tasks = byDate.get(selected) ?? [];
  const untimed = tasks.filter((task) => !agendaTime(task));
  const timed = tasks.filter((task) => agendaTime(task));
  const hours = timed.map((task) => Math.floor(minutesOf(task.dueTime!) / 60));
  const clockHour = clockMinutes === null ? null : Math.floor(clockMinutes / 60);
  const first = Math.min(7, ...hours, clockHour ?? 24);
  const last = Math.max(20, ...timed.map((task) => Math.ceil(blockEnd(minutesOf(task.dueTime!), task) / 60) - 1), clockHour ?? 0);
  const nowTop = clockMinutes === null ? null : hourOffset(clockMinutes - first * 60);
  const heads = weekHead();
  return (
    <>
      <div className="pcal-mgrid">
        {dates.map((date) => <span key={date} className="pcal-mdow" aria-hidden="true">{heads[weekday(date)]}</span>)}
        {dates.map((date) => {
          const dots = (byDate.get(date) ?? []).filter((task) => task.status === "active").slice(0, 3);
          const classes = `pcal-mday${date === reference ? " today" : ""}${date === selected ? " sel" : ""}`;
          return (
            <button key={date} type="button" className={classes} aria-pressed={date === selected}
              aria-label={t("{0}, {1} tarefas", [longDate(date), (byDate.get(date) ?? []).length])} onClick={() => setPicked(date)}>
              <span className="n">{Number(date.slice(8))}</span>
              <span className="pcal-dots" aria-hidden="true">{dots.map((task) => <span key={task.id} className={`p${task.priority}`} />)}</span>
            </button>
          );
        })}
      </div>
      <section key={selected} className="pcal-agenda" aria-label={longDate(selected)}>
        <div className="pcal-mallday" role="group" aria-label={t("{0}, sem horário", [longDate(selected)])}>
          <span className="pcal-hour" lang="en">All day</span>
          <div className="pcal-mallday-list">
            {loading && <PlaceholderChips index={0} count={3} />}
            {untimed.map((task) => <StaticChip key={task.id} task={task} />)}
          </div>
        </div>
        <div className="pcal-mday-tl" style={{ "--pcal-hour": `${CALENDAR_HOUR}px` } as CSSProperties}>
          <div className="pcal-hours">
            {Array.from({ length: last - first + 1 }, (_, index) => first + index).map((hour) => (
              <span key={hour} className="pcal-hour" aria-hidden="true">{formatTime(clock(hour * 60), app.timeFormat)}</span>
            ))}
            {clockMinutes !== null && nowTop !== null && <CalendarClock now={clockMinutes} top={nowTop} />}
          </div>
          <div className="pcal-col" role="group" aria-label={longDate(selected)} style={{ height: (last - first + 1) * CALENDAR_HOUR }}>
            {loading && <PlaceholderBlocks index={0} first={first} />}
            {calendarBlocks(timed, first).map(({ task, style }) => <StaticBlock key={task.id} task={task} style={style} />)}
            {nowTop !== null && <span className="pcal-now" style={{ top: nowTop }} aria-hidden="true" />}
          </div>
        </div>
        {!tasks.length && !loading && <p className="hint pcal-empty">{t("Nenhuma tarefa neste dia.")}</p>}
        {onAdd && (
          <button type="button" className="add-task" onClick={() => onAdd(selected)}>
            <span className="plus"><IconPlus /></span>{t("Adicionar tarefa em {0}", [longDate(selected)])}</button>
        )}
      </section>
    </>
  );
}

const overdueOf = (tasks: TaskItem[]) => tasks.filter((task) => task.overdue && task.status === "active");

type ProjectCalendarProps = {
  page: { project: Pick<ProjectPage["project"], "id">; tasks: TaskItem[] };
  mobile: boolean;
} & ({ actions: Actions; archived: boolean } | {
  /** Página pública: sem ações nem arraste. */
  actions?: undefined; archived: true;
});

export function ProjectCalendar({ page, actions, archived, mobile }: ProjectCalendarProps) {
  const t = useT();
  const app = useTaskView();
  const reference = app.reference;
  const [start, setStart] = useState(() => calendarWeekStart(reference));
  const [direction, setDirection] = useState<Direction>("none");
  const dates = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(start, index)), [start]);
  const move = (step: number) => {
    setDirection(step > 0 ? "next" : "prev");
    setStart((current) => addDays(current, step * 7));
  };
  const nav: CalendarNav = {
    onToday: () => {
      const currentWeek = calendarWeekStart(reference);
      if (currentWeek === start) return;
      setDirection(currentWeek > start ? "next" : "prev");
      setStart(currentWeek);
    },
    onPrevious: () => move(-1), onNext: () => move(1),
  };
  return (
    <CalendarView dates={dates} direction={direction}
      tasks={page.tasks} overdue={archived ? [] : overdueOf(page.tasks)} nav={nav} actions={actions} mobile={mobile}
      onAdd={archived ? undefined : (date, time) =>
        app.openQuickAdd({ projectId: page.project.id, sectionId: null, dueDate: date, dueTime: time })} />
  );
}

/** Grade e interações compartilhadas entre calendários com diferentes intervalos e fontes de tarefas. */
export function CalendarView({
  dates, tasks, overdue, nav, actions, mobile, onAdd, direction = "none", datePicker, fallback,
}: {
  dates: string[]; tasks: TaskItem[]; overdue: TaskItem[]; nav: CalendarNav;
  actions?: Actions; mobile: boolean; onAdd?: AddOnDate; direction?: Direction;
  datePicker?: { min: string; onPick: (date: string) => void }; fallback?: ReactNode;
}) {
  const t = useT();
  const { reference } = useTaskView();
  const byDate = useMemo(() => {
    const map = new Map<string, TaskItem[]>();
    for (const task of tasks) {
      const date = agendaDate(task);
      if (!date) continue;
      const day = map.get(date);
      if (day) day.push(task);
      else map.set(date, [task]);
    }
    for (const day of map.values()) day.sort(calendarOrder);
    return map;
  }, [tasks]);
  const all = useMemo(() => [...tasks, ...overdue], [tasks, overdue]);
  const start = dates[0];
  const flipKey = (id: string) => `cal:${start}:${id}`;
  const drag = useCalendarDrag(all, flipKey, actions && onAdd && ((task, change) =>
    void actions.reschedule(task, change.dueDate, change.dueTime)));
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }));

  const toolbar = (
    <div className="pcal-bar">
      {datePicker ? (
        <div className="pcal-title">
          <WeekDatePicker date={start} reference={reference} {...datePicker} />
        </div>
      ) : <PeriodTitle date={start} direction={direction} />}
      <NavControls nav={nav} />
      {actions && <OverdueControl tasks={overdue} actions={actions} mobile={mobile} />}
    </div>
  );

  if (mobile) {
    return (
      <div className="content pcal">
        {toolbar}
        {fallback ?? <div key={start} className="pcal-view" data-dir={direction}>
          <MobileCalendar dates={dates} byDate={byDate} onAdd={onAdd} />
        </div>}
      </div>
    );
  }

  const chip = (task: TaskItem) => <CalendarChip key={task.id} task={task} disabled={!onAdd} flip={flipKey(task.id)} />;
  const block = (task: TaskItem, style: CSSProperties) => (
    <CalendarBlock key={task.id} task={task} disabled={!onAdd} flip={flipKey(task.id)} style={style} />
  );
  return (
    <DndContext sensors={sensors} collisionDetection={calendarCollision} autoScroll={drag.autoScroll} onDragStart={drag.onDragStart}
      onDragEnd={drag.onDragEnd} onDragCancel={drag.onDragCancel}
      accessibility={{ screenReaderInstructions: { draggable: t("Para mudar a data sem arrastar, abra a tarefa e use o campo de data.") } }}>
      <div className="content pcal">
        {toolbar}
        {fallback ?? <div className="pcal-scroll" ref={drag.scroll}>
          <div key={start} className="pcal-view" data-dir={direction}>
            <WeekGrid dates={dates} reference={reference} byDate={byDate} chip={chip} block={block}
              preview={drag.preview} dragging={drag.dragging} onAdd={onAdd} />
          </div>
        </div>}
      </div>
      <DragOverlay dropAnimation={null} style={{ pointerEvents: "none" }}>
        {drag.dragging && <div className={`drag-overlay pcal-drag p${drag.dragging.priority}`}><ChipBody task={drag.dragging} /></div>}
      </DragOverlay>
    </DndContext>
  );
}
