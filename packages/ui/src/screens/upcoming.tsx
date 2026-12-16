"use client";
import { useReadReveal } from "../components/motion";
import { ScheduleSkeleton } from "./skeletons";
import { useT } from "../components/language";

import { useState } from "react";
import { api } from "../client/api";
import { addDays, dayParts, rangeLabel, shortDate } from "../client/dates";
import { upcomingDayLabel, upcomingDayTitle, upcomingScrollTarget } from "../client/upcoming";
import { useQuery } from "../client/store";
import type { TodayView, UpcomingView } from "@feito/core/types";
import { useApp } from "../components/app";
import { PageHeader } from "../components/chrome";
import { useViewToolsSlot, ViewToolsProvider } from "../components/view-tools";
import { FlatGroup } from "../components/flat-list";
import { CreateSlot, useStartCreate } from "../components/task-editor";
import { IconChevronLeft, IconChevronRight, IconPlus, IconUpcoming } from "../components/icons";
import { usePageFilter } from "../components/page-filter";
import { useTaskActions } from "../components/task-actions";
import { ReadFallback, useIsMobile, useIsPhone } from "../components/ui";
import { isWideAgenda, useAgendaLayout } from "../components/agenda-preferences";
import { CalendarSkeleton, CalendarView } from "../components/calendar";
import { AgendaLayout, AgendaViewMenu } from "../components/agenda-view";
import { WeekMonthBar, WeekStrip } from "../components/week-strip";
import { FreeWeek } from "../components/free-days";

export default function UpcomingPage() {
  const t = useT();
  const app = useApp();
  const actions = useTaskActions();
  const startCreate = useStartCreate();
  const tomorrow = addDays(app.reference, 1);
  const [start, setStart] = useState<string | null>(null);
  const first = start && start >= tomorrow ? start : tomorrow;
  const query = useQuery<UpcomingView>(`upcoming:${first}`, () => api.views.upcoming(first));
  const filter = usePageFilter();
  const data = query.data?.start === first
    ? { ...query.data, days: query.data.days.map((day) => ({ ...day, tasks: filter.filter(day.tasks) })) } : undefined;
  const reveal = useReadReveal<HTMLDivElement>(data ? true : query.error ? undefined : false, {
    selector: ":scope > :is(.board, .board-frame, .pcal, .ptable), :scope > :is(.col, .project-head) > .agenda-read",
    key: first,
  });
  const last = addDays(first, 6);
  const dates = Array.from({ length: 7 }, (_, index) => addDays(first, index));
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked && dates.includes(picked) ? picked : first;
  const mobile = useIsMobile();
  const [layout, setLayout] = useAgendaLayout("upcomingLayout");
  const phone = useIsPhone();
  const scrollMargin = phone ? 16 : 80;
  const wide = isWideAgenda(layout, phone);
  const calendar = wide && layout === "calendar";
  // O calendário mostra as atrasadas num painel; elas vêm da leitura de Hoje, que já fica em cache.
  const todayQuery = useQuery<TodayView>(calendar ? "today:false" : null, () => api.views.today(false));
  const overdue = calendar && todayQuery.data ? filter.filter(todayQuery.data.overdue) : [];
  const viewMenu = <AgendaViewMenu layout={layout} onChange={setLayout} />;
  const viewTools = useViewToolsSlot(!mobile);
  const dayTitle = (date: string) => upcomingDayTitle(date, app.reference, t);
  const goTo = (date: string) => {
    setStart(date);
    setPicked(null);
  };
  const previousWeek = () => goTo(addDays(first, -7));
  const nextWeek = () => goTo(addDays(first, 7));
  const dayLabel = (date: string) => upcomingDayLabel(date, data?.days.find((item) => item.date === date)?.tasks.length ?? 0, t);
  // Rola sem mudar o endereço: no desktop, a âncora é a rota, e um `#day-…` levaria para outra tela.
  const showDay = (date: string) => {
    const target = data && (document.getElementById(`day-${date}`) ?? document.getElementById(`day-${upcomingScrollTarget(data.days, date)}`));
    target?.scrollIntoView();
  };
  const previous = <button type="button" className="icon-btn" aria-label={t("Semana anterior")} disabled={first <= tomorrow}
    onClick={previousWeek}><IconChevronLeft /></button>;
  const next = <button type="button" className="icon-btn" aria-label={t("Próxima semana")} onClick={nextWeek}><IconChevronRight /></button>;
  const range = rangeLabel(first, last);
  const nav = <>{previous}<span className="week-header-range">{range}</span>{next}</>;
  return (
    <>
      <PageHeader crumb={t("Próximos sete dias")} title={t("Em breve")} tools={<>{viewTools.target}{!calendar && nav}{viewMenu}</>}
        mobileTools={viewMenu} />
      {filter.field(data?.days.reduce((sum, day) => sum + day.tasks.length, 0))}
      <ViewToolsProvider value={viewTools.slot}>
      <div ref={reveal} className={wide ? "project-content" : "content"}>
        <div className={wide ? "project-head" : "col"} style={wide ? { padding: "4px 32px 0" } : undefined}>
          <div className="page-h"><h1 className="title nav-title"><IconUpcoming />{t("Em breve")}</h1></div>
          {phone ? <>
            {!calendar && <WeekMonthBar date={first} min={tomorrow} reference={app.reference} label={range} current={first === tomorrow}
              previous={previous} next={next} onPick={goTo} onCurrent={() => goTo(tomorrow)} />}
            {!wide && <WeekStrip dates={dates} selected={selected} label={dayLabel}
              onPick={(date) => { setPicked(date); showDay(date); }} />}
          </> : <>
            {!wide && <div className="week" role="list" aria-label={t("Dias da semana")}>
              {dates.map((date) => {
                const { weekday, day } = dayParts(date);
                return (
                  <a key={date} role="listitem" href={`#day-${date}`} className={`day-btn${date === first ? " on" : ""}`}
                    aria-label={dayLabel(date)} onClick={(event) => { event.preventDefault(); showDay(date); }}>
                    <span className="d"><span className="w">{weekday}</span><span className="n">{day}</span></span>
                  </a>
                );
              })}
            </div>}
          </>}
          {!wide && <div className="agenda-read">
            {!data && !wide && <ReadFallback {...query} onRetry={query.reload} skeleton={<ScheduleSkeleton layout="list" days={7} />} />}
            {data && !wide && !filter.active && data.days.every((day) => !day.tasks.length) &&
              <FreeWeek dates={data.days.map((day) => day.date)} inbox={app.nav?.inbox.activeCount} scrollMargin={scrollMargin} />}
            {data && !wide && data.days.filter((day) => day.tasks.length).map((day) => {
              const title = dayTitle(day.date);
              return (
                <div key={day.date} id={`day-${day.date}`} style={{ scrollMarginTop: scrollMargin }}>
                  <FlatGroup title={title} count={day.tasks.length || undefined} tasks={day.tasks} actions={actions} timeOnly
                    aside={<button type="button" className="icon-btn" style={{ marginLeft: "auto", width: 28, height: 28, minHeight: 0 }}
                      aria-label={t("Adicionar tarefa em {0}", [shortDate(day.date)])} onClick={() => startCreate(`add:day:${day.date}`, { dueDate: day.date })}>
                      <IconPlus className="sm" />
                    </button>}
                    footer={<CreateSlot slot={`add:day:${day.date}`} defaults={{ dueDate: day.date }} />} />
                </div>
              );
            })}
            {data && !wide && filter.active && data.days.every((day) => !day.tasks.length) && filter.empty}
          </div>}
        </div>
        {!data && wide && !calendar && <ReadFallback {...query} onRetry={query.reload} skeleton={<ScheduleSkeleton layout={layout} days={7} />} />}
        {calendar && <CalendarView dates={dates} tasks={data?.days.flatMap((day) => day.tasks) ?? []}
          fallback={data ? undefined : <ReadFallback {...query} onRetry={query.reload} skeleton={<CalendarSkeleton dates={dates} mobile={mobile} />} />}
          overdue={overdue} actions={actions} mobile={mobile}
          datePicker={phone ? { min: tomorrow, onPick: goTo } : undefined}
          nav={{
            onToday: () => goTo(tomorrow), onPrevious: first > tomorrow ? previousWeek : undefined, onNext: nextWeek,
          }}
          onAdd={(date, time) => app.openQuickAdd({ dueDate: date, dueTime: time })} />}
        {data && wide && !calendar && <AgendaLayout layout={layout} actions={actions}
          groups={data.days.map((day) => ({ key: day.date, title: dayTitle(day.date), date: day.date, tasks: day.tasks }))} />}
      </div>
      </ViewToolsProvider>
      {actions.moveDialog}
    </>
  );
}
