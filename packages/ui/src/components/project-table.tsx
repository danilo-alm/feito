"use client";

import { useDraggable } from "@dnd-kit/core";
import { Fragment, useEffect, useState, type CSSProperties, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode, type TouchEvent as ReactTouchEvent } from "react";
import type { Priority, ProjectPage, TaskItem } from "@feito/core/types";
import { tagColor } from "../client/colors";
import { dueLabel, dueTone } from "../client/dates";
import type { InsertDefaults } from "../client/editor-store";
import { isTemporaryTask } from "../client/task-mutations";
import { getLocale } from "../client/locale";
import { maxOverviewDepth, sectionName, unnamedColumnTitle, type KeyAction } from "../client/tree";
import { useTaskView } from "./app";
import { groupKey, isDragActive, useTaskGroupDrop } from "./drag-pointer";
import { IconArrowUp, IconCalendar, IconCheck, IconFlag, IconMore, IconPlus, IconRepeat, IconSub, IconTable, IconTag } from "./icons";
import { useT } from "./language";
import { PriorityMenu } from "./pickers";
import { TaskDatePicker } from "./task-schedule";
import { SectionCollapseButton, SectionContents } from "./section-disclosure";
import { useCarrySource } from "./task-carry";
import { SectionDropGap, SectionGrip, useDraggedSection, useLandingSection } from "./section-order";
import { useTaskActions } from "./task-actions";
import { AddTaskSlot } from "./task-editor";
import { Checkbox, clearTaskSelection, taskMenu, TaskRing, type ArrangeItem } from "./task-row";
import { MenuButton, Popover, useContextMenu, useMediaQuery } from "./ui";
import { ViewTools } from "./view-tools";
import { ProjectEmptyState } from "./project-empty-state";

type Actions = ReturnType<typeof useTaskActions>;
export type TableColumn = "date" | "priority" | "labels" | "subtasks" | "description";
export type TableSort = { key: "title" | "date" | "priority"; dir: "asc" | "desc" } | null;

export const TABLE_COLUMNS: { key: TableColumn; label: string }[] = [
  { key: "date", label: "Data" },
  { key: "priority", label: "Prioridade" },
  { key: "labels", label: "Etiquetas" },
  { key: "subtasks", label: "Subtarefas" },
  { key: "description", label: "Descrição" },
];
const DEFAULT_COLUMNS: TableColumn[] = ["date", "priority", "labels", "subtasks"];
const COLUMNS_KEY = "feito:table-columns";
const PRIORITY_LABEL: Record<Priority, string> = { 1: "P1", 2: "P2", 3: "P3", 4: "P4" };

/** As colunas são uma preferência de exibição do aparelho; sem armazenamento, valem as padrão. */
function storedColumns(): TableColumn[] {
  try {
    const saved = JSON.parse(localStorage.getItem(COLUMNS_KEY) ?? "null") as unknown;
    if (!Array.isArray(saved)) return DEFAULT_COLUMNS;
    return TABLE_COLUMNS.map(({ key }) => key).filter((key) => saved.includes(key));
  } catch {
    return DEFAULT_COLUMNS;
  }
}

function storeColumns(columns: TableColumn[]) {
  try {
    localStorage.setItem(COLUMNS_KEY, JSON.stringify(columns));
  } catch {
    // Sem armazenamento local, a escolha vale só nesta visita.
  }
}

/** Coluna com largura ajustável: a da tarefa e as opcionais. A última visível fica com o espaço que sobra. */
type SizedColumn = "title" | TableColumn;
type ColumnWidths = Partial<Record<SizedColumn, number>>;
const WIDTHS_KEY = "feito:table-widths";
const DEFAULT_WIDTHS: Record<SizedColumn, number> = { title: 420, date: 150, priority: 110, labels: 180, subtasks: 110, description: 260 };
const MIN_WIDTH: Record<SizedColumn, number> = { title: 200, date: 96, priority: 80, labels: 96, subtasks: 80, description: 120 };
/** Largura mínima da última coluna, que absorve o resto. */
const LAST_MIN = 120;
const RESIZE_STEP = 16;

function storedWidths(): ColumnWidths {
  try {
    const saved = JSON.parse(localStorage.getItem(WIDTHS_KEY) ?? "null") as unknown;
    if (!saved || typeof saved !== "object") return {};
    const widths: ColumnWidths = {};
    for (const key of Object.keys(DEFAULT_WIDTHS) as SizedColumn[]) {
      const value = (saved as Record<string, unknown>)[key];
      if (typeof value === "number" && Number.isFinite(value)) widths[key] = Math.max(MIN_WIDTH[key], Math.round(value));
    }
    return widths;
  } catch {
    return {};
  }
}

function storeWidths(widths: ColumnWidths) {
  try {
    localStorage.setItem(WIDTHS_KEY, JSON.stringify(widths));
  } catch {
    // Sem armazenamento local, a largura vale só nesta visita.
  }
}

/** Ordena irmãs pela coluna escolhida; sem ordenação, mantém a ordem da resposta (manual, data ou prioridade). */
export function sortSiblings(tasks: TaskItem[], sort: TableSort) {
  if (!sort) return tasks;
  const factor = sort.dir === "asc" ? 1 : -1;
  const compare = (a: TaskItem, b: TaskItem) => {
    if (sort.key === "title") return a.title.localeCompare(b.title, getLocale(), { sensitivity: "base" });
    if (sort.key === "priority") return a.priority - b.priority;
    // Sem data vai para o fim nos dois sentidos.
    if (!a.dueDate || !b.dueDate) return a.dueDate ? -factor : b.dueDate ? factor : 0;
    const left = `${a.dueDate} ${a.dueTime ?? "99:99"}`;
    const right = `${b.dueDate} ${b.dueTime ?? "99:99"}`;
    return left < right ? -1 : left > right ? 1 : 0;
  };
  return [...tasks].sort((a, b) => factor * compare(a, b));
}

/** Linhas de um grupo: cada tarefa seguida das subtarefas, até a profundidade exibida nas outras visões. */
export function tableRows(roots: TaskItem[], tasks: Map<string, TaskItem>, sort: TableSort) {
  const rows: { task: TaskItem; depth: number }[] = [];
  const walk = (list: TaskItem[], depth: number) => {
    for (const task of sortSiblings(list, sort)) {
      rows.push({ task, depth });
      if (depth < maxOverviewDepth) {
        walk(task.childIds.map((id) => tasks.get(id)).filter((child): child is TaskItem => !!child), depth + 1);
      }
    }
  };
  walk(roots, 0);
  return rows;
}

type Editing = { taskId: string; field: "date" | "priority"; anchor: HTMLElement } | null;

/** Grupo de linhas da tabela: uma seção de projeto ou um dia de agenda. */
export type TableGroup = {
  key: string; title?: string; roots: TaskItem[];
  sectionId?: string | null;
  /** Mostrado no corpo do grupo quando ele não tem tarefas. */
  empty?: ReactNode;
  add?: { slot: string; defaults: InsertDefaults };
};

type TableArrangement = {
  sourceId?: string;
  /** Há uma tarefa em arraste, desta tabela ou trazida de outra tela. */
  dragging: boolean;
  moving: ReadonlySet<string>;
  dropGap: (sectionId: string | null, afterId: string | null) => ReactNode;
  onKeyArrange: (task: TaskItem) => (event: KeyboardEvent<HTMLElement>) => void;
  onArrange: (taskId: string, action: KeyAction) => void;
  menuItems: (task: TaskItem) => ArrangeItem[];
};

export function TableLayout({ page, actions, archived, arrangement, filtering = false, filterEmpty, collapsedSections, onToggleSection }: {
  page: ProjectPage; actions: Actions; archived: boolean; arrangement?: TableArrangement;
  collapsedSections: ReadonlySet<string>; onToggleSection?: (sectionId: string | null) => void;
  /** Com o filtro da tela em uso, as seções sem tarefas saem da tabela. */
  filtering?: boolean;
  /** Com o filtro da tela em uso: o aviso de que nada foi encontrado. */
  filterEmpty?: ReactNode;
}) {
  const t = useT();
  const { project } = page;
  const tasks = new Map(page.tasks.map((task) => [task.id, task]));
  const showGroupHeaders = !project.isInbox && (page.sections.length > 0 || !!project.defaultSectionName);
  const groups = page.groups.flatMap((group): TableGroup[] => {
    const roots = group.rootIds.map((id) => tasks.get(id)).filter((task): task is TaskItem => !!task);
    if (filtering && !roots.length) return [];
    if (showGroupHeaders && group.sectionId === null && !project.defaultSectionName && !roots.length) return [];
    const name = group.sectionId === null ? project.defaultSectionName : sectionName(page, group.sectionId);
    return [{
      key: groupKey(group.sectionId), sectionId: group.sectionId,
      title: showGroupHeaders ? name ?? t(unnamedColumnTitle) : undefined, roots,
      add: { slot: `add:${project.id}:${group.sectionId ?? "none"}`, defaults: { projectId: project.id, sectionId: group.sectionId } },
    }];
  });
  return (
    <TaskTable groups={groups} tasks={page.tasks} actions={actions} archived={archived} arrangement={arrangement}
      collapsedSections={collapsedSections} onToggleSection={onToggleSection} label={t("Tarefas do projeto")}
      empty={page.tasks.length === 0 && (filterEmpty ||
        <ProjectEmptyState projectId={project.id} isInbox={project.isInbox} />
      )} />
  );
}

/** Tabela de tarefas em grupos, com colunas configuráveis e edição de data e prioridade na própria célula. */
export function TaskTable({ groups, tasks: list, actions, archived, label, empty, flat = false, arrangement, collapsedSections, onToggleSection }: {
  groups: TableGroup[]; tasks: TaskItem[];
  /** Ausente na página pública: a tabela só mostra as tarefas. */
  actions?: Actions;
  archived: boolean; label: string; empty?: ReactNode;
  /** Agendas: cada tarefa é uma linha, sem repetir subtarefas que também aparecem no grupo. */
  flat?: boolean;
  arrangement?: TableArrangement;
  collapsedSections?: ReadonlySet<string>; onToggleSection?: (sectionId: string | null) => void;
}) {
  const t = useT();
  const draggedSection = useDraggedSection();
  const [columns, setColumnsState] = useState<TableColumn[]>(DEFAULT_COLUMNS);
  const [sort, setSort] = useState<TableSort>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [columnsAnchor, setColumnsAnchor] = useState<HTMLButtonElement | null>(null);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [widths, setWidths] = useState<ColumnWidths>({});
  // Com mouse, as colunas têm largura fixa e ajustável; no toque, a tabela distribui a largura sozinha.
  const resizable = useMediaQuery("(min-width: 600px) and (pointer: fine)");
  useEffect(() => {
    setColumnsState(storedColumns());
    setWidths(storedWidths());
  }, []);

  const tasks = new Map(list.map((task) => [task.id, task]));
  const rowsOf = (roots: TaskItem[]) => flat
    ? sortSiblings(roots, sort).map((task) => ({ task, depth: 0 })) : tableRows(roots, tasks, sort);
  const editingTask = editing ? tasks.get(editing.taskId) : undefined;
  const show = (column: TableColumn) => columns.includes(column);
  const span = columns.length + 1;
  const manual = sort === null ? arrangement : undefined;
  const gap = (sectionId: string | null, afterId: string | null) => !!manual?.dragging && (
    <tr className="ptable-gap" aria-hidden="true"><td colSpan={span}>{manual.dropGap(sectionId, afterId)}</td></tr>
  );
  const setColumns = (next: TableColumn[]) => {
    setColumnsState(next);
    storeColumns(next);
  };
  const toggleColumn = (column: TableColumn) =>
    setColumns(TABLE_COLUMNS.map(({ key }) => key).filter((key) => key === column ? !show(key) : show(key)));
  const cycleSort = (key: NonNullable<TableSort>["key"]) => setSort((current) =>
    current?.key !== key ? { key, dir: "asc" } : current.dir === "asc" ? { key, dir: "desc" } : null);
  const visible: SizedColumn[] = ["title", ...TABLE_COLUMNS.map(({ key }) => key).filter(show)];
  const last = visible[visible.length - 1];
  const widthOf = (key: SizedColumn) => widths[key] ?? DEFAULT_WIDTHS[key];
  const resizeTo = (key: SizedColumn, width: number, save: boolean) => setWidths((current) => {
    const next = { ...current, [key]: Math.max(MIN_WIDTH[key], Math.round(width)) };
    if (save) storeWidths(next);
    return next;
  });
  const resetWidth = (key: SizedColumn) => setWidths((current) => {
    const next = { ...current };
    delete next[key];
    storeWidths(next);
    return next;
  });
  const resizer = (key: SizedColumn, label: string) => resizable && key !== last && (
    <span className="ptable-resize" role="separator" aria-orientation="vertical" tabIndex={0}
      aria-label={t("Largura da coluna {0}", [label])} aria-valuenow={widthOf(key)} aria-valuemin={MIN_WIDTH[key]}
      data-tooltip={t("Arraste para ajustar a largura; clique duas vezes para voltar ao padrão")}
      onDoubleClick={() => resetWidth(key)}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        resizeTo(key, widthOf(key) + (event.key === "ArrowRight" ? RESIZE_STEP : -RESIZE_STEP), true);
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        const handle = event.currentTarget;
        const startX = event.clientX;
        const start = handle.parentElement?.getBoundingClientRect().width ?? widthOf(key);
        handle.setPointerCapture(event.pointerId);
        handle.classList.add("on");
        const move = (moveEvent: PointerEvent) => resizeTo(key, start + moveEvent.clientX - startX, false);
        const end = (endEvent: PointerEvent) => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", end);
          handle.removeEventListener("pointercancel", end);
          handle.classList.remove("on");
          resizeTo(key, start + endEvent.clientX - startX, true);
        };
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", end);
        handle.addEventListener("pointercancel", end);
      }} />
  );
  const ariaSort = (key: NonNullable<TableSort>["key"]) => sort?.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : "none";
  const header = (key: NonNullable<TableSort>["key"], label: string) => (
    <th scope="col" aria-sort={ariaSort(key)}>
      <button type="button" className={`ptable-sort${sort?.key === key ? " on" : ""}`} onClick={() => cycleSort(key)}>
        {/* Uma seta só, que gira entre crescente e decrescente. */}
        {label}{sort?.key === key && <IconArrowUp className={`ptable-arrow${sort.dir === "desc" ? " desc" : ""}`} />}
      </button>
      {resizer(key, label)}
    </th>
  );

  const row = ({ task, depth }: { task: TaskItem; depth: number }, arrange?: TableArrangement, collapsed?: boolean) => (
    <TaskTableRow key={task.id} task={task} depth={depth} actions={actions} archived={archived}
      columns={columns} setEditing={setEditing} arrangement={arrange} collapsed={collapsed} />
  );

  return (
    <div className="content ptable">
      <ViewTools className="ptable-bar">
        <button ref={setColumnsAnchor} type="button" className={`btn${columnsOpen ? " on" : ""}`} aria-haspopup="dialog" aria-expanded={columnsOpen}
          onClick={() => setColumnsOpen((open) => !open)}><IconTable />{t("Colunas")}</button>
      </ViewTools>
      <Popover anchor={columnsAnchor} open={columnsOpen} onClose={() => setColumnsOpen(false)} label={t("Colunas da tabela")} align="end" width={240}>
        <div className="menu" role="group" aria-label={t("Colunas da tabela")}>
          <div className="mi" aria-disabled="true" style={{ color: "var(--text-2)" }}>
            <span style={{ flex: 1 }}>{t("Tarefa")}</span><IconCheck />
          </div>
          {TABLE_COLUMNS.map(({ key, label }) => (
            <button key={key} type="button" role="menuitemcheckbox" aria-checked={show(key)} className="mi" onClick={() => toggleColumn(key)}>
              <span style={{ flex: 1 }}>{t(label)}</span>{show(key) && <IconCheck />}
            </button>
          ))}
        </div>
      </Popover>
      <div className="ptable-scroll">
        <table className={`ptable-grid${resizable ? " sized" : ""}`} aria-label={label}
          style={resizable ? { minWidth: visible.filter((key) => key !== last).reduce((sum, key) => sum + widthOf(key), LAST_MIN) } : undefined}>
          {resizable && (
            <colgroup>
              {visible.map((key) => <col key={key} style={key === last ? undefined : { width: widthOf(key) }} />)}
            </colgroup>
          )}
          <thead>
            <tr>
              {header("title", t("Tarefa"))}
              {show("date") && header("date", t("Data"))}
              {show("priority") && header("priority", t("Prioridade"))}
              {show("labels") && <th scope="col">{t("Etiquetas")}{resizer("labels", t("Etiquetas"))}</th>}
              {show("subtasks") && <th scope="col">{t("Subtarefas")}{resizer("subtasks", t("Subtarefas"))}</th>}
              {show("description") && <th scope="col">{t("Descrição")}{resizer("description", t("Descrição"))}</th>}
            </tr>
          </thead>
          {groups.map((group) => {
            const active = group.roots.filter((task) => task.status === "active");
            const done = group.roots.filter((task) => task.status === "completed");
            const sectionId = group.sectionId ?? null;
            const canCollapse = group.title !== undefined && group.sectionId !== undefined && !!collapsedSections;
            const sectionCollapsed = canCollapse ? collapsedSections.has(group.key) : undefined;
            const source = draggedSection === sectionId;
            const bodyCollapsed = source || sectionCollapsed;
            const content = (
              <>
                {group.title !== undefined && (
                  <tr className="ptable-group">
                    <TableCell header colSpan={span} collapsed={canCollapse && sectionId !== null ? source : undefined}
                      flip={sectionId === null ? undefined : `sec:${sectionId}`}>
                      <SectionGrip id={sectionId} title={group.title} />
                      {canCollapse && onToggleSection && <SectionCollapseButton collapsed={sectionCollapsed ?? false} onToggle={() => onToggleSection(sectionId)} />}
                      {group.title}<span className="count">{active.length}</span>
                    </TableCell>
                  </tr>
                )}
                {gap(sectionId, null)}
                {!group.roots.length && group.empty && (
                  <tr className="ptable-empty-row"><td colSpan={span}>{group.empty}</td></tr>
                )}
                {rowsOf(active).map((entry) => (
                  <Fragment key={entry.task.id}>
                    {row(entry, manual, bodyCollapsed)}
                    {!bodyCollapsed && !manual?.moving.has(entry.task.id) && gap(sectionId, entry.task.id)}
                  </Fragment>
                ))}
                {!archived && group.add && (
                  <tr className="ptable-add" inert={bodyCollapsed} aria-hidden={bodyCollapsed || undefined}>
                    <TableCell colSpan={span} collapsed={bodyCollapsed}>
                      <AddTaskSlot slot={group.add.slot} defaults={group.add.defaults}>
                        {(start) => (
                          <button type="button" className="add-task" onClick={start}><span className="plus"><IconPlus /></span>{t("Adicionar tarefa")}</button>
                        )}
                      </AddTaskSlot>
                    </TableCell>
                  </tr>
                )}
                {done.length > 0 && (
                  <Fragment>
                    <tr className="ptable-group ptable-done-h" inert={bodyCollapsed} aria-hidden={bodyCollapsed || undefined}>
                      <TableCell header colSpan={span} collapsed={bodyCollapsed}>{t("Concluídas")}<span className="count">{done.length}</span></TableCell>
                    </tr>
                    {rowsOf(done).map((entry) => row(entry, undefined, bodyCollapsed))}
                  </Fragment>
                )}
              </>
            );
            return group.sectionId !== undefined ? (
              <Fragment key={group.key}>
                {sectionId !== null && <SectionDropGap before={sectionId} columns={span} />}
                <TableSection sectionId={sectionId} title={group.title} disabled={!manual} source={source}>{content}</TableSection>
              </Fragment>
            ) : (
              <tbody key={group.key} aria-label={group.title}>{content}</tbody>
            );
          })}
          <SectionDropGap before={null} columns={span} />
        </table>
      </div>
      {empty}
      <Popover anchor={editing?.anchor ?? null} open={!!editing && !!editingTask} onClose={() => setEditing(null)}
        label={editing?.field === "priority" ? t("Prioridade") : t("Agendar")}>
        {actions && editing && editingTask && (editing.field === "date"
          ? <TaskDatePicker task={editingTask} onClose={() => setEditing(null)} allowClear={!editingTask.recurrence}
            onPick={(date) => void actions.reschedule(editingTask, date)} />
          : <PriorityMenu value={editingTask.priority} onPick={(priority) => {
            setEditing(null);
            void actions.setPriority(editingTask, priority);
          }} />)}
      </Popover>
    </div>
  );
}

function TableSection({ sectionId, title, disabled, source, children }: {
  sectionId: string | null; title?: string; disabled: boolean; source: boolean; children: ReactNode;
}) {
  const drop = useTaskGroupDrop(sectionId, disabled);
  const landing = useLandingSection() === sectionId;
  return <tbody {...drop} data-section-source={source || undefined} data-section-landing={landing || undefined} inert={source} aria-hidden={source || undefined} aria-label={title}>{children}</tbody>;
}

function TableCell({ children, collapsed, header, colSpan, flip }: {
  children: ReactNode; collapsed?: boolean; header?: boolean; colSpan?: number; flip?: string;
}) {
  const Cell = header ? "th" : "td";
  return (
    <Cell colSpan={colSpan} scope={header ? "colgroup" : undefined} data-flip={flip} className={collapsed !== undefined ? "ptable-section-cell" : undefined}>
      {collapsed !== undefined ? (
        <SectionContents collapsed={collapsed}><div className="ptable-section-cell-content">{children}</div></SectionContents>
      ) : children}
    </Cell>
  );
}

function isDragTarget(row: HTMLElement, target: EventTarget) {
  if (!(target instanceof Element) || !row.contains(target)) return false;
  const control = target.closest("button, input, a, textarea, select, [contenteditable]");
  return !control || control.classList.contains("ptable-title");
}

function TaskTableRow({ task, depth, actions, archived, columns, setEditing, arrangement, collapsed }: {
  task: TaskItem; depth: number; actions?: Actions; archived: boolean; columns: TableColumn[];
  setEditing: (editing: NonNullable<Editing>) => void;
  arrangement?: TableArrangement; collapsed?: boolean;
}) {
  const t = useT();
  const app = useTaskView();
  const menuEnabled = !!actions && !archived && !isTemporaryTask(task.id);
  const contextMenu = useContextMenu(menuEnabled);
  const tone = task.dueDate ? dueTone(task.dueDate, app.reference, task.overdue) : null;
  const done = task.status === "completed";
  const locked = archived || done;
  const canArrange = !!arrangement && menuEnabled && !done && !collapsed;
  const { setNodeRef, listeners } = useDraggable({ id: task.id, disabled: !canArrange });
  const portable = menuEnabled && !done && !collapsed && !canArrange;
  const carry = useCarrySource(task, portable);
  const dragClass = carry.carried ? " drag-src" : arrangement?.moving.has(task.id) ? " drag-hidden" : arrangement?.sourceId === task.id ? " drag-src" : "";
  const open = () => app.openTask(task.id);
  // A chave troca com o valor: o novo entra com a transição de `.ptable-val`.
  const dateValue = (
    <span key={`${task.dueDate}:${task.dueTime}`} className="ptable-val">
      {task.dueDate ? <><IconCalendar />{dueLabel(task.dueDate, task.dueTime, app.reference, app.timeFormat)}</> : <span className="ptable-empty">{t("Sem data")}</span>}
    </span>
  );
  const priorityValue = (
    <span key={task.priority} className="ptable-val"><IconFlag style={{ color: "var(--pc)" }} />{PRIORITY_LABEL[task.priority]}</span>
  );
  return (
    <tr ref={setNodeRef} className={`ptable-row${done ? " done-t" : ""}${dragClass}`} data-task-id={task.id}
      data-draggable={canArrange || undefined} inert={collapsed} aria-hidden={collapsed || undefined}
      {...carry.handlers}
      {...listeners && {
        onMouseDown: (event: ReactMouseEvent<HTMLElement>) => {
          if (event.button === 0 && !event.ctrlKey && isDragTarget(event.currentTarget, event.target)) listeners.onMouseDown?.(event);
        },
        onTouchStart: (event: ReactTouchEvent<HTMLElement>) => {
          if (isDragTarget(event.currentTarget, event.target)) listeners.onTouchStart?.(event);
        },
      }}
      onContextMenu={(event) => {
        if (isDragActive()) {
          event.preventDefault();
          return;
        }
        if (!contextMenu.onContextMenu) return;
        clearTaskSelection(event.currentTarget);
        contextMenu.onContextMenu(event);
      }}>
      <TableCell collapsed={collapsed}>
        <div className="ptable-task" style={{ "--task-depth": depth } as CSSProperties}>
          {actions ? <Checkbox task={task} disabled={archived} onToggle={() => actions.toggle(task)} /> : <TaskRing task={task} />}
          <button type="button" className="ptable-title t-click" onKeyDown={canArrange ? arrangement.onKeyArrange(task) : undefined}
            onClick={(event) => {
              clearTaskSelection(event.currentTarget);
              open();
            }}><span>{task.title}</span></button>
          {task.recurrence && <IconRepeat className="sm" label={t("Recorrente")} style={{ color: "var(--text-2)" }} />}
          {actions && menuEnabled && (
            <div className="t-acts">
              <MenuButton className="icon-btn t-menu" label={t("Ações de “{0}”", [task.title])} title={task.title} contextMenu={contextMenu}
                items={() => taskMenu({
                  task, actions, reference: app.reference, edit: open,
                  arrange: canArrange ? arrangement.menuItems(task) : undefined,
                  onArrange: canArrange ? (action) => arrangement.onArrange(task.id, action) : undefined,
                  datePicker: (close) => (
                    <TaskDatePicker task={task} onClose={close}
                      allowClear={!task.recurrence} onPick={(date) => void actions.reschedule(task, date)} />
                  ),
                })}>
                <IconMore />
              </MenuButton>
            </div>
          )}
        </div>
      </TableCell>
      {columns.includes("date") && (
        <TableCell collapsed={collapsed}>
          {actions ? (
            <button type="button" className={`ptable-cell m-date${tone ? ` tone-${tone}` : ""}`} disabled={locked}
              aria-haspopup="dialog" aria-label={t("Data de “{0}”: {1}", [task.title, dueLabel(task.dueDate, task.dueTime, app.reference, app.timeFormat) ?? t("Sem data")])}
              onClick={(event) => setEditing({ taskId: task.id, field: "date", anchor: event.currentTarget })}>
              {dateValue}
            </button>
          ) : <span className={`ptable-cell m-date${tone ? ` tone-${tone}` : ""}`}>{dateValue}</span>}
        </TableCell>
      )}
      {columns.includes("priority") && (
        <TableCell collapsed={collapsed}>
          {actions ? (
            <button type="button" className={`ptable-cell p${task.priority}`} disabled={locked} aria-haspopup="listbox"
              aria-label={t("Prioridade de “{0}”: {1}", [task.title, PRIORITY_LABEL[task.priority]])}
              onClick={(event) => setEditing({ taskId: task.id, field: "priority", anchor: event.currentTarget })}>
              {priorityValue}
            </button>
          ) : <span className={`ptable-cell p${task.priority}`}>{priorityValue}</span>}
        </TableCell>
      )}
      {columns.includes("labels") && (
        <TableCell collapsed={collapsed}>
          {task.labels.length
            ? <span className="ptable-labels">{task.labels.map((label) => (
              <span key={label.id} className="ptable-label"><IconTag style={{ color: tagColor(label.id) }} />{label.name}</span>
            ))}</span>
            : <span className="ptable-empty" aria-label={t("Sem etiquetas")}>—</span>}
        </TableCell>
      )}
      {columns.includes("subtasks") && (
        <TableCell collapsed={collapsed}>
          {task.subtasks.total
            ? <span className="ptable-subs"><IconSub />{task.subtasks.completed}/{task.subtasks.total}</span>
            : <span className="ptable-empty" aria-label={t("Sem subtarefas")}>—</span>}
        </TableCell>
      )}
      {columns.includes("description") && (
        <TableCell collapsed={collapsed}><span className="ptable-desc">{task.descriptionExcerpt ?? ""}</span></TableCell>
      )}
    </tr>
  );
}
