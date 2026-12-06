"use client";
import type { Layout, ProjectView, TaskItem } from "@feito/core/types";
import type { AgendaView } from "./agenda-preferences";
import { useApp } from "./app";
import { AgendaCalendar } from "./project-calendar";
import { TaskTable } from "./project-table";
import { IconPlus } from "./icons";
import { useT } from "./language";
import { useTaskActions } from "./task-actions";
import { AddTaskSlot } from "./task-editor";
import { TaskRow } from "./task-row";
import { RescheduleGroupAction } from "./flat-list";
import { ViewMenu } from "./view-menu";

type Actions = ReturnType<typeof useTaskActions>;

/** Grupo fixo de uma agenda: “Atrasadas” ou um dia. O usuário não edita os grupos, só vê as tarefas neles. */
export type AgendaGroup = { key: string; title: string; tasks: TaskItem[]; date?: string; late?: boolean };

/** Botão Mostrar das agendas: só o layout, com os dias como grupos. */
export function AgendaViewMenu({ layout, onChange, withTimeline = false }: {
  layout: AgendaView; onChange: (layout: AgendaView) => void; withTimeline?: boolean;
}) {
  const view: ProjectView = { layout: layout === "timeline" ? "list" : layout, sortMode: "date", showCompleted: false };
  return <ViewMenu view={view} scope="agenda" onChange={(patch) => patch.layout && onChange(patch.layout)}
    timeline={withTimeline ? { on: layout === "timeline", onPick: () => onChange("timeline") } : undefined}
    hideCalendar={withTimeline} />;
}

/** Quadro somente leitura: uma coluna por grupo da agenda. */
function AgendaBoard({ groups, actions }: { groups: AgendaGroup[]; actions: Actions }) {
  const t = useT();
  return (
    <div className="board agenda-board">
      {groups.map((group) => {
        const active = group.tasks.filter((task) => task.status === "active");
        return (
          <section key={group.key} className="column" aria-label={t("Coluna {0}", [group.title])} data-flip={`agenda-col:${group.key}`}>
            <div className={`col-h${group.late ? " late" : ""}`}>{group.title}<span className="count">{active.length}</span>
              {group.late && <RescheduleGroupAction tasks={group.tasks} actions={actions} />}</div>
            <div className="col-body">
              {group.tasks.map((task) => <TaskRow key={task.id} task={task} actions={actions} variant="card" showOrigin timeOnly={!!group.date} />)}
              {!group.tasks.length && <p className="hint agenda-empty">{t("Nada planejado.")}</p>}
              {group.date && (
                <AddTaskSlot slot={`add:agenda:${group.date}`} defaults={{ dueDate: group.date }}>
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
    </div>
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
          key: group.key, title: group.title, roots: group.tasks,
          add: group.date ? { slot: `add:agenda:${group.date}`, defaults: { dueDate: group.date } } : undefined,
        }))} />
    );
  }
  return null;
}
