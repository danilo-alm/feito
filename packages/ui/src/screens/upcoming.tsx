"use client";
import { useReadReveal } from "../components/motion";
import { Skeleton, SkeletonBlock } from "../components/skeleton";
import { ScheduleSkeleton } from "./skeletons";
import { useT } from "../components/language";

import { useState } from "react";
import { api } from "../client/api";
import { addDays, dateLabel, dayParts, rangeLabel, shortDate } from "../client/dates";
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
import { DayLoadBar, WeekLoadLegend, WeekLoadSummary } from "../components/week-load";
import { useWeekLoad } from "../client/week-load";
import { WeekMonthBar, WeekStrip } from "../components/week-strip";
import { FreeDays, FreeWeek } from "../components/free-days";

type UpcomingDay = UpcomingView["days"][number];

/** Separa os dias com tarefas e junta os dias seguidos sem nada planejado num só bloco. */
function dayBlocks(days: UpcomingDay[]) {
  const blocks: ({ day: UpcomingDay; free?: undefined } | { free: string[] })[] = [];
  for (const day of days) {
    const last = blocks[blocks.length - 1];
    if (day.tasks.length) blocks.push({ day });
    else if (last?.free) last.free.push(day.date);
    else blocks.push({ free: [day.date] });
  }
  return blocks;
}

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
  // O filtro esconde tarefas da tela, mas elas continuam planejadas.
  const { load, pending: loadPending } = useWeekLoad(query.data?.start === first ? query.data.days : undefined);
  const loadOf = (date: string) => load?.days.find((day) => day.date === date);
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
  const dayTitle = (date: string) =>
    dateLabel(date, app.reference) === t("Amanhã") ? t("Amanhã · {0}", [shortDate(date)]) : shortDate(date);
  const goTo = (date: string) => {
    setStart(date);
    setPicked(null);
  };
  const previousWeek = () => goTo(addDays(first, -7));
  const nextWeek = () => goTo(addDays(first, 7));
  const dayLabel = (date: string) => {
    const planned = loadOf(date);
    const count = planned?.count ?? data?.days.find((item) => item.date === date)?.tasks.length ?? 0;
    const label = `${shortDate(date)}, ${count} ${count === 1 ? t("tarefa") : t("tarefas")}`;
    return planned ? `${label}, ${t("ritmo de {0}", [planned.usual])}` : label;
  };
  const dayBar = (date: string) => {
    const planned = loadOf(date);
    return load && planned && <DayLoadBar day={planned} scale={load.scale} />;
  };
  const summary = load ? <WeekLoadSummary load={load} />
    : loadPending ? <Skeleton><div className="sk-week-load"><SkeletonBlock width={180} height={14} /></div></Skeleton> : null;
  // Rola sem mudar o endereço: no desktop, a âncora é a rota, e um `#day-…` levaria para outra tela.
  const showDay = (date: string) => document.getElementById(`day-${date}`)?.scrollIntoView();
  const nav = (
    <>
      <button type="button" className="icon-btn" aria-label={t("Semana anterior")} disabled={first <= tomorrow}
        onClick={previousWeek}><IconChevronLeft /></button>
      <span style={{ fontSize: 13, fontWeight: 600, padding: "0 6px", whiteSpace: "nowrap" }}>{rangeLabel(first, last)}</span>
      <button type="button" className="icon-btn" aria-label={t("Próxima semana")} onClick={nextWeek}><IconChevronRight /></button>
    </>
  );
  return (
    <>
      <PageHeader crumb={t("Próximos sete dias")} title={t("Em breve")} tools={<>{viewTools.target}{!calendar && nav}{viewMenu}</>}
        mobileTools={phone || calendar ? viewMenu : <>{nav}{viewMenu}</>}
        compactTitle={phone ? <h1 className="compact-title"><span>{t("Em breve")}</span></h1> : undefined} />
      {filter.field(data?.days.reduce((sum, day) => sum + day.tasks.length, 0))}
      <ViewToolsProvider value={viewTools.slot}>
      <div ref={reveal} className={wide ? "project-content" : "content"}>
        <div className={wide ? "project-head" : "col"} style={wide ? { padding: "4px 32px 0" } : undefined}>
          {phone ? <>
            {!calendar && <WeekMonthBar date={wide ? first : selected} min={tomorrow} reference={app.reference} onPick={goTo}
              onPrevious={first > tomorrow ? previousWeek : undefined} onNext={nextWeek} />}
            {summary}
            {!wide && <WeekStrip dates={dates} selected={selected} label={dayLabel} extra={dayBar}
              onPick={(date) => { setPicked(date); showDay(date); }} />}
          </> : <>
            <div className="page-h"><h1 className="title nav-title"><IconUpcoming />{t("Em breve")}</h1></div>
            {summary}
            {!wide && <div className={`week${load ? " with-load" : ""}`} role="list" aria-label={t("Dias da semana")}>
              {dates.map((date) => {
                const { weekday, day } = dayParts(date);
                return (
                  <a key={date} role="listitem" href={`#day-${date}`} className={`day-btn${date === first ? " on" : ""}`}
                    aria-label={dayLabel(date)} onClick={(event) => { event.preventDefault(); showDay(date); }}>
                    {dayBar(date)}
                    <span className="d"><span className="w">{weekday}</span><span className="n">{day}</span></span>
                  </a>
                );
              })}
            </div>}
          </>}
          {load && !wide && <WeekLoadLegend />}
          {!wide && <div className="agenda-read">
            {!data && !wide && <ReadFallback {...query} onRetry={query.reload} skeleton={<ScheduleSkeleton layout="list" days={7} />} />}
            {data && !wide && !filter.active && data.days.every((day) => !day.tasks.length) &&
              <FreeWeek dates={data.days.map((day) => day.date)} inbox={app.nav?.inbox.activeCount} scrollMargin={scrollMargin} />}
            {data && !wide && (filter.active || data.days.some((day) => day.tasks.length > 0)) && dayBlocks(data.days).map((block) => {
              if (block.free) {
                const dates = block.free;
                const title = dates.length === 1 ? dayTitle(dates[0]) : rangeLabel(dates[0], dates[dates.length - 1]);
                return filter.active ? null : <FreeDays key={dates[0]} title={title} dates={dates} scrollMargin={scrollMargin} />;
              }
              const day = block.day;
              const title = dayTitle(day.date);
              const over = loadOf(day.date)?.over;
              return (
                <div key={day.date} id={`day-${day.date}`} style={{ scrollMarginTop: scrollMargin }}>
                  <FlatGroup title={title} count={day.tasks.length || undefined} tasks={day.tasks} actions={actions} timeOnly
                    aside={<>
                      {!!over && <span className="day-over">{t("{0} acima do seu ritmo", [over])}</span>}
                      <button type="button" className="icon-btn" style={{ marginLeft: over ? 0 : "auto", width: 28, height: 28, minHeight: 0 }}
                        aria-label={t("Adicionar tarefa em {0}", [shortDate(day.date)])} onClick={() => startCreate(`add:day:${day.date}`, { dueDate: day.date })}>
                        <IconPlus className="sm" />
                      </button>
                    </>}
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
