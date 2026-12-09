"use client";
import type { ReactNode } from "react";
import type { Layout, Navigation, ProjectView, TaskItem } from "@feito/core/types";
import type { AgendaView } from "./agenda-preferences";
import { useApp } from "./app";
import { AgendaCalendar } from "./project-calendar";
import { TaskTable } from "./project-table";
import { IconInbox, IconPlus } from "./icons";
import { ProjectGlyph } from "./project-style";
import { BoardFrame } from "./board-frame";
import { useT } from "./language";
import { useTaskActions } from "./task-actions";
import { AddTaskSlot } from "./task-editor";
import { markColumnScroll } from "./column-scroll";
import { TaskRow } from "./task-row";
import { RescheduleGroupAction } from "./flat-list";
import { ViewMenu } from "./view-menu";

type Actions = ReturnType<typeof useTaskActions>;

/**
 * Grupo fixo de uma agenda: “Atrasadas”, um dia ou, no Painel de Hoje, um projeto.
 * O usuário não edita os grupos, só vê as tarefas neles.
 */
export type AgendaGroup = {
  key: string; title: string; tasks: TaskItem[]; date?: string; late?: boolean;
  project?: { id: string; inbox: boolean };
  /** Estado vazio do grupo sem tarefas, no lugar de “Nada planejado.”; um Painel só com esse grupo mostra só ele. */
  empty?: ReactNode;
};

/**
 * Painel de Hoje: uma coluna por projeto com tarefa no dia, na ordem da barra lateral e com a Entrada primeiro.
 * As atrasadas ficam no próprio projeto, com a data em destaque. Num dia vazio, só a Entrada aparece, ou o seu `empty`.
 */
export function groupByProject(tasks: TaskItem[], nav: Navigation | undefined, date: string, inboxTitle: string): AgendaGroup[] {
  const order = nav ? [nav.inbox.projectId, ...nav.projects.map((project) => project.id)] : [];
  const byProject = new Map<string, TaskItem[]>();
  // Dia vazio: a coluna da Entrada fica para mostrar “Nada planejado.” e o botão de adicionar.
  if (!tasks.length && nav) byProject.set(nav.inbox.projectId, []);
  for (const task of tasks) byProject.set(task.projectId, [...byProject.get(task.projectId) ?? [], task]);
  const rank = (id: string) => { const index = order.indexOf(id); return index < 0 ? order.length : index; };
  return [...byProject].sort(([a], [b]) => rank(a) - rank(b)).map(([id, list]) => {
    const origin = list[0]?.origin;
    const inbox = nav ? id === nav.inbox.projectId : !!origin?.isInbox;
    const name = inbox ? inboxTitle : nav?.projects.find((project) => project.id === id)?.name ?? origin?.projectName ?? "";
    return { key: `project:${id}`, title: name, tasks: list, date, project: { id, inbox } };
  });
}

/** Botão Mostrar das agendas: só o layout, com os dias como grupos. */
export function AgendaViewMenu({ layout, onChange, withTimeline = false }: {
  layout: AgendaView; onChange: (layout: AgendaView) => void; withTimeline?: boolean;
}) {
  const view: ProjectView = { layout: layout === "timeline" ? "list" : layout, sortMode: "date", showCompleted: false };
  return <ViewMenu view={view} scope="agenda" onChange={(patch) => patch.layout && onChange(patch.layout)}
    timeline={withTimeline ? { on: layout === "timeline", onPick: () => onChange("timeline") } : undefined}
    hideCalendar={withTimeline} />;
}

/** Quadro somente leitura: uma coluna por grupo da agenda. Para mudar de projeto, use “Mover para…” no cartão. */
function AgendaBoard({ groups, actions }: { groups: AgendaGroup[]; actions: Actions }) {
  const t = useT();
  const [only] = groups;
  if (groups.length === 1 && !only.tasks.length && only.empty) {
    return (
      <div className="board agenda-board agenda-clear">
        {only.empty}
        {only.date && (
          <AddTaskSlot slot={`add:agenda:${only.key}`} defaults={{ dueDate: only.date, projectId: only.project?.id }}>
            {(start) => (
              <button type="button" className="btn agenda-clear-add" data-flip={`col-add:agenda:${only.key}`} onClick={start}>
                <IconPlus />{t("Adicionar tarefa")}</button>
            )}
          </AddTaskSlot>
        )}
      </div>
    );
  }
  return (
    <BoardFrame className="agenda-board">
      {groups.map((group) => {
        const active = group.tasks.filter((task) => task.status === "active");
        return (
          <section key={group.key} className="column" aria-label={t("Coluna {0}", [group.title])} data-flip={`agenda-col:${group.key}`}>
            <div className={`col-h${group.late ? " late" : ""}`}>
              {group.project && (group.project.inbox ? <IconInbox className="ic-inbox" /> : <ProjectGlyph id={group.project.id} />)}
              {group.title}<span className="count">{active.length}</span>
              {group.late && <RescheduleGroupAction tasks={group.tasks} actions={actions} />}</div>
            <div className="col-body" onScroll={markColumnScroll}>
              {group.tasks.map((task) => <TaskRow key={task.id} task={task} actions={actions} variant="card" showOrigin={!group.project}
                timeOnly={!!group.date && task.dueDate === group.date} />)}
              {!group.tasks.length && (group.empty ?? <p className="hint agenda-empty">{t("Nada planejado.")}</p>)}
              {group.date && (
                <AddTaskSlot slot={`add:agenda:${group.key}`} defaults={{ dueDate: group.date, projectId: group.project?.id }}>
                  {(start) => (
                    <button type="button" className="col-add" data-flip={`col-add:agenda:${group.key}`} onClick={start}>
                      <IconPlus className="plus" />{t("Adicionar tarefa")}</button>
                  )}
                </AddTaskSlot>
              )}
            </div>
          </section>
        );
      })}
    </BoardFrame>
  );
}

/** Hoje e Em breve em Painel, Calendário ou Tabela, com os mesmos grupos da Lista. Só é usado quando `isWideAgenda`. */
export function AgendaLayout({ layout, groups, dates, actions, mobile }: {
  layout: Layout; groups: AgendaGroup[]; dates: string[]; actions: Actions; mobile: boolean;
}) {
  const t = useT();
  const app = useApp();
  if (layout === "board") return <AgendaBoard groups={groups} actions={actions} />;
  if (layout === "calendar") {
    const late = groups.find((group) => group.late);
    return (
      <AgendaCalendar dates={dates} tasks={groups.filter((group) => !group.late).flatMap((group) => group.tasks)}
        side={late && { title: late.title, tasks: late.tasks }} actions={actions} mobile={mobile}
        onAdd={(date) => app.openQuickAdd({ dueDate: date })} />
    );
  }
  if (layout === "table") {
    return (
      <TaskTable flat label={t("Tarefas")} actions={actions} archived={false} tasks={groups.flatMap((group) => group.tasks)}
        groups={groups.map((group) => ({
          key: group.key, title: group.title, roots: group.tasks, empty: group.empty,
          add: group.date ? { slot: `add:agenda:${group.date}`, defaults: { dueDate: group.date } } : undefined,
        }))} />
    );
  }
  return null;
}
