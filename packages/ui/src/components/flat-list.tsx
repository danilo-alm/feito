"use client";
import type { ReactNode } from "react";
import type { TaskItem } from "@feito/core/types";
import { useRef, useState } from "react";
import { useTaskActions } from "./task-actions";
import { TaskRow } from "./task-row";
import { DatePicker } from "./pickers";
import { Popover } from "./ui";
import { useApp } from "./app";
import { useT } from "./language";
import { IconChevronDown } from "./icons";

/** Grupo de tarefas sem hierarquia (agenda, busca, etiqueta), com origem de cada item. */
export function FlatGroup({ title, count, tasks, actions, aside, muted, late, empty, footer, showOrigin = true, timeOnly, rescheduleAll, collapsible, carry = true }: {
  title?: ReactNode;
  count?: number;
  tasks: TaskItem[];
  actions: ReturnType<typeof useTaskActions>;
  aside?: ReactNode;
  muted?: boolean;
  /** Grupo de atrasadas: título e contagem na cor de atraso. */
  late?: boolean;
  empty?: ReactNode;
  /** Fica no fim do cartão das tarefas, como o botão de adicionar e o editor de criação. */
  footer?: ReactNode;
  showOrigin?: boolean;
  timeOnly?: boolean;
  rescheduleAll?: boolean;
  collapsible?: boolean;
  /** `"touch"` quando a tela em volta já arrasta as linhas com o mouse. */
  carry?: boolean | "touch";
}) {
  const t = useT();
  const [expanded, setExpanded] = useState(true);
  const content = <>
    {!tasks.length && empty}
    {(tasks.length > 0 || footer) && <div className="task-card">
      {tasks.map((task) => <TaskRow key={task.id} task={task} actions={actions} showOrigin={showOrigin} timeOnly={timeOnly} carry={carry} />)}
      {footer}
    </div>}
  </>;
  return (
    <section className="task-group" aria-label={typeof title === "string" ? title : undefined}>
      {title && (
        <div className={`sec-h${late ? " late" : ""}`} data-flip={typeof title === "string" ? `group:${title}` : undefined} style={muted ? { color: "var(--text-2)" } : undefined}>
          <span className="sec-pill">
            {collapsible && <button type="button" className="sec-collapse" aria-label={t(expanded ? "Recolher seção" : "Expandir seção")}
              aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
              <IconChevronDown className={expanded ? undefined : "md-rot"} aria-hidden="true" />
            </button>}
            {title}{count !== undefined && <span className="count">{count}</span>}
          </span>
          {late && rescheduleAll && <RescheduleGroupAction tasks={tasks} actions={actions} />}
          {aside}
        </div>
      )}
      {collapsible
        ? <div className="flat-group-content" data-collapsed={!expanded || undefined} inert={!expanded} aria-hidden={!expanded || undefined}>
          <div className="flat-group-content-inner">{content}</div>
        </div>
        : content}
    </section>
  );
}

export function RescheduleGroupAction({ tasks, actions }: {
  tasks: TaskItem[]; actions: ReturnType<typeof useTaskActions>;
}) {
  const t = useT();
  const app = useApp();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={anchor} type="button" className="late-reschedule" aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen((value) => !value)}>{t("Reagendar")}</button>
      <Popover anchor={anchor.current} open={open} onClose={() => setOpen(false)} label={t("Reagendar")} align="end" sheet>
        <DatePicker value={null} reference={app.reference} allowClear={false} onClose={() => setOpen(false)}
          onPick={(date) => { if (date) void actions.rescheduleMany(tasks, date); }} />
      </Popover>
    </>
  );
}
