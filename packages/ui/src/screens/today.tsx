"use client";
import { useReadReveal } from "../components/motion";
import { ScheduleSkeleton } from "./skeletons";
import { ListSkeleton } from "../components/skeleton";
import { useT } from "../components/language";

import { useState } from "react";
import { api } from "../client/api";
import { agendaTime, shortDate } from "../client/dates";
import { useQuery } from "../client/store";
import type { TodayView } from "@feito/core/types";
import { PageHeader } from "../components/chrome";
import { FlatGroup } from "../components/flat-list";
import { IconCheck, IconPlus, IconToday } from "../components/icons";
import { usePageFilter } from "../components/page-filter";
import { useTaskActions } from "../components/task-actions";
import { AddTaskSlot } from "../components/task-editor";
import { ReadFallback, useIsMobile, useIsPhone } from "../components/ui";
import { isWideAgenda, useAgendaLayout } from "../components/agenda-preferences";
import { AgendaLayout, AgendaViewMenu, groupByProject, type AgendaGroup } from "../components/agenda-view";
import { useApp } from "../components/app";
import { DayTimeline } from "../components/day-timeline";
import { useViewToolsSlot, ViewToolsProvider } from "../components/view-tools";
import { EmptyState } from "../components/empty-state";
import { TodayGreeting } from "../components/greeting";
import { useAmbience } from "../client/ambience";

export default function TodayPage() {
  const t = useT();
  const actions = useTaskActions();
  const app = useApp();
  const [showDone, setShowDone] = useState(false);
  const query = useQuery<TodayView>(`today:${showDone}`, () => api.views.today(showDone));
  const activeQuery = useQuery<TodayView>(showDone && !query.data ? "today:false" : null, () => api.views.today(false));
  const source = query.data ?? activeQuery.data;
  const filter = usePageFilter();
  const { greeting } = useAmbience();
  const data = source && {
    ...source, overdue: filter.filter(source.overdue), today: filter.filter(source.today),
    completedToday: source.completedToday && filter.filter(source.completedToday),
  };
  const reveal = useReadReveal<HTMLDivElement>(data ? true : query.error ? undefined : false, {
    selector: ":scope > :is(.board, .board-frame, .pcal, .ptable), :scope > :is(.col, .project-head) > .agenda-read",
  });
  const total = data ? data.overdue.length + data.today.length : 0;
  // Dia sem tarefas nem atrasadas: a mesma ilustração em todos os layouts.
  const clear = data && !filter.active && !total
    ? <EmptyState image="today" title={t("Tudo em dia")}>{t("Nada planejado para hoje.")}</EmptyState> : undefined;
  const mobile = useIsMobile();
  const [layout, setLayout] = useAgendaLayout("todayLayout");
  const phone = useIsPhone();
  const wide = isWideAgenda(layout, phone);
  const viewMenu = <AgendaViewMenu layout={layout} onChange={setLayout} withTimeline />;
  const viewTools = useViewToolsSlot(!mobile);
  const toggle = (
    <button type="button" className={`btn ghost${showDone ? " on" : ""}`} aria-pressed={showDone}
      style={{ color: showDone ? "var(--accent-text)" : "var(--text-2)" }} onClick={() => setShowDone((value) => !value)}>
      <IconCheck />{t("Concluídas")}</button>
  );
  return (
    <>
      <PageHeader crumb={t("Agenda do dia")} title={t("Hoje")} tools={<>{viewTools.target}{toggle}{viewMenu}</>}
        mobileTools={<>
          <button type="button" className="icon-btn" aria-pressed={showDone} aria-label={t("Mostrar concluídas de hoje")}
            onClick={() => setShowDone((value) => !value)} style={showDone ? { color: "var(--accent-text)" } : undefined}><IconCheck /></button>
          {viewMenu}
        </>} />
      {filter.field(data && total + (data.completedToday?.length ?? 0))}
      <ViewToolsProvider value={viewTools.slot}>
      <div ref={reveal} className={wide ? "project-content" : "content"}>
        <div className={wide ? "project-head" : layout === "timeline" ? "col col-wide" : "col"} style={wide ? { padding: "4px 32px 0" } : undefined}>
          <div className="page-h">
            {greeting && <TodayGreeting />}
            <h1 className="title nav-title"><IconToday />{t("Hoje")}</h1>
          </div>
          {!wide && <div className="agenda-read">
            {!data && !wide && <ReadFallback {...query} onRetry={query.reload} skeleton={<ScheduleSkeleton layout={layout === "timeline" ? layout : "list"} />} />}
            {data && layout === "timeline" && (
              <DayTimeline reference={data.referenceDate} actions={actions} mobile={mobile} overdue={data.overdue} empty={clear}
                timed={[...data.today, ...showDone ? data.completedToday ?? [] : []].filter((task) => agendaTime(task))}
                untimed={[...data.today, ...showDone ? data.completedToday ?? [] : []].filter((task) => !agendaTime(task))}
                addTask={(
                  <AddTaskSlot slot="add:today" defaults={{ dueDate: data.referenceDate }}>
                    {(start) => (
                      <button type="button" className="add-task" data-flip="add:today" onClick={start}>
                        <span className="plus"><IconPlus /></span>{t("Adicionar tarefa para hoje")}</button>
                    )}
                  </AddTaskSlot>
                )} />
            )}
            {data && !wide && layout !== "timeline" && (
              <>
                {data.overdue.length > 0 && <FlatGroup title={t("Atrasadas")} late count={data.overdue.length} tasks={data.overdue} actions={actions} rescheduleAll collapsible />}
                <FlatGroup title={t("Hoje · {0}", [shortDate(data.referenceDate)])} count={data.today.length} tasks={data.today} actions={actions} timeOnly
                  collapsible={phone} aside={phone && (
                    <button type="button" className="icon-btn" aria-label={t("Adicionar tarefa para hoje")}
                      onClick={() => app.openQuickAdd({ dueDate: data.referenceDate })}><IconPlus /></button>
                  )}
                  empty={filter.active ? !total && !data.completedToday?.length && filter.empty : clear}
                  footer={(
                    <AddTaskSlot slot="add:today" defaults={{ dueDate: data.referenceDate }}>
                      {(start) => (
                        <button type="button" className="add-task" data-flip="add:today" onClick={start}>
                          <span className="plus"><IconPlus /></span>{t("Adicionar tarefa para hoje")}</button>
                      )}
                    </AddTaskSlot>
                  )} />
                {showDone && (query.data ? (
                  <FlatGroup title={t("Concluídas hoje")} count={data.completedToday?.length ?? 0} tasks={data.completedToday ?? []}
                    actions={actions} muted empty={!filter.active && <p className="hint" style={{ padding: "10px 4px" }}>{t("Nenhuma tarefa concluída hoje.")}</p>} />
                ) : <ReadFallback {...query} onRetry={query.reload} skeleton={<ListSkeleton rows={2} heading />} />)}
              </>
            )}
          </div>}
        </div>
        {!data && wide && <ReadFallback {...query} onRetry={query.reload} skeleton={<ScheduleSkeleton layout={layout} />} />}
        {data && wide && showDone && !query.data && <ReadFallback {...query} onRetry={query.reload} skeleton={<ListSkeleton rows={2} heading />} />}
        {data && wide && <AgendaLayout layout={layout} actions={actions}
          groups={layout === "board"
            ? groupByProject([...data.overdue, ...data.today, ...showDone ? data.completedToday ?? [] : []], app.nav, data.referenceDate, t("Entrada"))
              .map((group) => ({ ...group, empty: clear }))
            : [
              ...data.overdue.length ? [{ key: "overdue", title: t("Atrasadas"), tasks: data.overdue, late: true }] : [],
              { key: data.referenceDate, title: t("Hoje · {0}", [shortDate(data.referenceDate)]), date: data.referenceDate,
                tasks: [...data.today, ...showDone ? data.completedToday ?? [] : []], empty: clear },
            ] satisfies AgendaGroup[]} />}
      </div>
      </ViewToolsProvider>
      {actions.moveDialog}
    </>
  );
}
