"use client";
import { ListSkeleton } from "./skeleton";
import { TaskDescriptionExcerpt } from "./task-markdown";

import { useT } from "./language";

import { useCallback, useState, type ReactNode } from "react";
import { api } from "../client/api";
import { tagColor } from "../client/colors";
import { completedLabel, dateInSentence, dateLabel, dayOfMonth, dueLabel, dueTone, formatTime, FREQUENCY_LABEL } from "../client/dates";
import { inSentence } from "../client/locale";
import { editTask, isTemporaryTask } from "../client/task-mutations";
import { useQuery } from "../client/store";
import { agendaDate } from "@feito/core/domain/product";
import type { TaskDetail, TaskItem } from "@feito/core/types";
import { useApp } from "./app";
import { DueIcon, IconCheck, IconDeadline, IconFlag, IconInbox, IconClock, IconPaperclip, IconRepeat, IconSub, IconTag } from "./icons";
import { ProjectGlyph } from "./project-style";
import { DatePicker, LabelPicker, RepeatMenu, TimePicker } from "./pickers";
import type { useTaskActions } from "./task-actions";
import { Popover, ReadFallback, useMediaQuery } from "./ui";

type Actions = ReturnType<typeof useTaskActions>;
const FIELD_LABELS = {
  date: "Data", time: "Horário", deadline: "Prazo", repeat: "Repetir",
  labels: "Etiquetas", subtasks: "Subtarefas",
};
type Field = keyof typeof FIELD_LABELS;
type OpenField = { key: string; field: Field; anchor: HTMLButtonElement };

/** Contagem de anexos da tarefa, com o clipe. */
export function TaskAttachmentCount({ count }: { count: number }) {
  const t = useT();
  if (count <= 0) return null;
  return (
    <span className="t-attach" aria-label={t(count === 1 ? "1 anexo" : "{0} anexos", [count])}>
      <IconPaperclip aria-hidden="true" />{count}
    </span>
  );
}

export function TaskContent({ task, actions, showOrigin, timeOnly, preview, showDescription = true, showParent = true, showAttachments = true, showMoreSubtasks, onOpen }: {
  task: TaskItem; actions: Actions; showOrigin?: boolean; timeOnly?: boolean; preview?: boolean; showDescription?: boolean;
  /** No cartão do painel o clipe fica sob o menu, fora do título. */
  showAttachments?: boolean;
  /** Na lista de subtarefas do detalhe a tarefa-pai é a própria tarefa aberta. */
  showParent?: boolean;
  showMoreSubtasks?: boolean; onOpen?: (id: string) => void;
}) {
  const t = useT();
  const app = useApp();
  const temporary = isTemporaryTask(task.id);
  const desktop = useMediaQuery("(min-width: 600px) and (any-pointer: fine)") && !preview && !temporary;
  const [openField, setOpenField] = useState<OpenField | null>(null);
  const close = useCallback(() => setOpenField((current) => current === openField ? null : current), [openField]);
  const active = task.status === "active";
  const editable = desktop && active;
  const { parentId, origin } = task;
  const destination = showOrigin && origin
    ? (origin.isInbox ? t("Entrada") : [origin.projectName, origin.sectionName].filter(Boolean).join(" / "))
    : null;

  const item = (key: string, content: ReactNode, options: {
    className?: string; label?: string; field?: Field; action?: () => void;
  } = {}) => {
    const { className, label, field, action } = options;
    if (!desktop || (!field && !action)) return <span key={key} className={className} aria-label={label}>{content}</span>;
    return (
      <button key={key} type="button" className={className} aria-label={label}
        aria-haspopup={field ? "dialog" : undefined}
        aria-expanded={field ? openField?.key === key : undefined}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          if (field) {
            const anchor = event.currentTarget;
            setOpenField((current) => current?.anchor === anchor ? null : { key, field, anchor });
          } else {
            action?.();
          }
        }}>
        {content}
      </button>
    );
  };

  const originContent = destination && origin && <>
    {origin.isInbox ? <IconInbox className="ic-inbox" /> : <ProjectGlyph id={task.projectId} />}
    {origin.isInbox || !origin.projectName ? <span className="t-origin-name">{destination}</span> : <>
      <span className="t-origin-name">{origin.projectName}</span>
      {origin.sectionName && <span className="t-origin-sec">/ {origin.sectionName}</span>}
    </>}
  </>;
  const originLabel = (originContent || undefined) && (editable
    ? <button type="button" className="t-origin" data-tooltip={destination ?? undefined}
      aria-label={t("Mover para… (atual: {0})", [destination])}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => { event.stopPropagation(); actions.openMove(task); }}>
      {originContent}
    </button>
    : <span className="t-origin" data-tooltip={destination ?? undefined}>{originContent}</span>);

  // A deadline can make the task overdue while its planned date is still ahead.
  const dateLate = active && !!task.dueDate && task.dueDate < app.reference;
  const tone = task.dueDate ? dueTone(task.dueDate, app.reference, dateLate) : "later";
  const dateClass = `m-date tone-${tone}`;
  // Listed on its planned day, the date goes without saying; listed on the deadline, the plan is shown in full.
  const onlyTime = timeOnly && !dateLate && agendaDate(task) === task.dueDate;
  const time = task.dueTime && formatTime(task.dueTime, app.timeFormat);
  const due = onlyTime ? time : dueLabel(task.dueDate, editable ? null : task.dueTime, app.reference, app.timeFormat);
  const meta = (
    <span className={`t-meta p${task.priority}`}>
      {task.status === "completed" && task.completedAt
        ? item("done", completedLabel(task.completedAt, app.reference, app.timezone, app.timeFormat))
        : due && item("due", <>{onlyTime && editable ? <IconClock /> : <DueIcon tone={tone} day={dayOfMonth(task.dueDate ?? app.reference)} />}{due}
          {dateLate && <span className="sr-only"> {" "}{t("(atrasada)")}</span>}</>, {
          className: dateClass,
          field: editable ? (onlyTime ? "time" : "date") : undefined,
          label: editable ? `${onlyTime ? t("Horário") : t("Data")}: ${due}${dateLate ? t(" (atrasada)") : ""}` : undefined,
        })}
      {editable && !onlyTime && task.dueDate && task.dueTime && item("time", <><IconClock />{time}</>, {
        className: dateClass, field: "time", label: t("Horário: {0}", [time]),
      })}
      {task.status === "active" && task.deadline && (() => {
        const deadlineLate = task.deadline < app.reference;
        const text = dateLabel(task.deadline, app.reference);
        return item("deadline", <><IconDeadline />{text}{deadlineLate && <span className="sr-only"> {" "}{t("(vencido)")}</span>}</>, {
          className: `m-date m-deadline tone-${dueTone(task.deadline, app.reference, deadlineLate)}`,
          field: editable ? "deadline" : undefined,
          label: t("Prazo: {0}", [text]) + (deadlineLate ? t(" (vencido)") : ""),
        });
      })()}
      {task.recurrence && item("repeat", <><IconRepeat className="ic-repeat" />{t(FREQUENCY_LABEL[task.recurrence.frequency])}</>, {
        field: editable ? "repeat" : undefined, label: t("Repetir: {0}", [t(FREQUENCY_LABEL[task.recurrence.frequency])]),
      })}
      {showParent && parentId && origin?.parentTitle && item("parent", <><IconSub />{t("em")}{" "}{origin.parentTitle}</>, {
        label: desktop ? t("Tarefa-pai: {0}", [origin.parentTitle]) : undefined,
        action: () => app.openTask(parentId),
      })}
      {task.subtasks.total > 0 && (showMoreSubtasks ? item("subtasks", <><IconSub />{t("Ver subtarefas")}</>, {
        className: "m-task-details", action: () => app.openTask(task.id),
      }) : item("subtasks", <><IconSub />{task.subtasks.completed}/{task.subtasks.total}</>, {
        field: "subtasks", label: t("{0} de {1} subtarefas concluídas", [task.subtasks.completed, task.subtasks.total]),
      }))}
      {active && task.priority < 4 && item("priority", <><IconFlag className={task.priority === 1 ? "fill" : undefined} />P{task.priority}</>, {
        className: "m-prio", label: t("Prioridade {0}", [task.priority]),
      })}
      {task.labels.map((label) => item(`label:${label.id}`, <><IconTag style={{ color: tagColor(label.id) }} /><span style={{ color: tagColor(label.id) }}>{label.name}</span></>, {
        field: editable ? "labels" : undefined, label: editable ? t("Etiqueta: {0}", [label.name]) : undefined,
      }))}
      {originLabel}
    </span>
  );

  const excerpt = showDescription ? task.descriptionExcerpt : null;
  const attachments = showAttachments && <TaskAttachmentCount count={task.attachmentCount} />;
  return (
    <div className="t-body">
      <button type="button" className="t-click" disabled={temporary} onClick={() => (onOpen ?? app.openTask)(task.id)}>
        <span className="t-title">{task.title}{attachments}</span>
        {excerpt && <TaskDescriptionExcerpt>{excerpt}</TaskDescriptionExcerpt>}
        {!desktop && meta}
      </button>
      {desktop && meta}
      <Popover anchor={openField?.anchor ?? null} open={desktop && !!openField} onClose={close}
        label={openField ? t(FIELD_LABELS[openField.field]) : ""}>
        {openField && (
          <div onPointerDown={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
            <TaskFieldPicker key={openField.field} field={openField.field} task={task} actions={actions} close={close} />
          </div>
        )}
      </Popover>
    </div>
  );
}

function TaskFieldPicker({ field, task, actions, close }: {
  field: Field; task: TaskItem; actions: Actions; close: () => void;
}) {
  const t = useT();
  const app = useApp();
  switch (field) {
    case "date":
      return <DatePicker value={task.dueDate} reference={app.reference} onClose={close}
        allowClear={!task.recurrence} onPick={(date) => void actions.reschedule(task, date)} />;
    case "time":
      return <TimePicker value={task.dueTime} onPick={(time) => { close(); void actions.reschedule(task, task.dueDate, time); }} />;
    case "deadline":
      return <DatePicker value={task.deadline} reference={app.reference} onClose={close} clearLabel={t("Sem prazo")}
        onPick={(deadline) => void app.run(() => editTask(app.taskContext, task, { deadline }), {
          success: deadline ? t("Prazo: {0}", [dateInSentence(dateLabel(deadline, app.reference))]) : t("Prazo removido"),
        })} />;
    case "repeat":
      return <RepeatMenu value={task.recurrence?.frequency ?? null} date={task.dueDate ?? app.reference} onPick={(frequency) => {
        close();
        if (frequency === task.recurrence?.frequency) return;
        void app.run(() => editTask(app.taskContext, task, {
          recurrence: frequency ? { frequency, anchorDate: task.dueDate ?? app.reference, time: task.dueTime } : null,
        }),
        { success: frequency ? t("Repete: {0}", [inSentence(t(FREQUENCY_LABEL[frequency]))]) : t("Repetição removida") });
      }} />;
    case "labels":
      return <TaskLabels task={task} onSave={async (labelIds, revision) => {
        if (await app.run(() => editTask(app.taskContext, task, { labelIds }, revision))) close();
      }} />;
    case "subtasks":
      return <TaskSubtasks taskId={task.id} close={close} />;
  }
}

function TaskLabels({ task, onSave }: {
  task: TaskItem; onSave: (ids: string[], revision: number) => Promise<void>;
}) {
  const t = useT();
  const [draft, setDraft] = useState(() => ({ ids: task.labels.map((label) => label.id), revision: task.revision }));
  const [saving, setSaving] = useState(false);
  return (
    <fieldset className="task-field" disabled={saving}>
      <LabelPicker selected={draft.ids} onChange={(update) => setDraft((current) => ({ ...current, ids: update(current.ids) }))} />
      <button type="button" className="btn primary" onClick={async () => {
        setSaving(true);
        try { await onSave(draft.ids, draft.revision); } finally { setSaving(false); }
      }}>{t("Salvar")}</button>
    </fieldset>
  );
}

function TaskSubtasks({ taskId, close }: { taskId: string; close: () => void }) {
  const t = useT();
  const app = useApp();
  const query = useQuery<TaskDetail>(`task:${taskId}`, () => api.tasks.get(taskId));
  const task = query.data;
  if (!task) return <ReadFallback {...query} onRetry={query.reload} skeleton={<ListSkeleton kind="text" rows={2} />} />;

  return (
    <div className="menu">
      {task.children.map((child) => (
        <button type="button" key={child.id} className="mi" onClick={() => { close(); app.openTask(child.id); }}>
          {child.status === "completed" && <><IconCheck /><span className="sr-only">{t("Concluída:")}{" "}</span></>}
          <span>{child.title}</span>
        </button>
      ))}
      {!task.children.length && <p className="hint task-field">{t("Nenhuma subtarefa.")}</p>}
    </div>
  );
}
