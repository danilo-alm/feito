"use client";

import { useReadReveal } from "../components/motion";
import { HistorySkeleton } from "./skeletons";
import { ListSkeleton } from "../components/skeleton";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Activity, CompletedEntry, CompletedPage, HistoryProject, PostponedPage, PostponedTask, TaskItem } from "@feito/core/types";
import { api } from "../client/api";
import {
  addDays, dateLabel, dayOfMonth, daysInMonth, FREQUENCY_LABEL, monthStart, monthTitle, rangeLabel, shortDate, weekday, weekdayShort,
} from "../client/dates";
import { useQuery } from "../client/store";
import { editTask } from "../client/task-mutations";
import { ActivityMap } from "../components/activity-map";
import { useApp } from "../components/app";
import { PageHeader } from "../components/chrome";
import { CompletedEntryRow, historyProjectColor, HistoryProjectGlyph } from "../components/completed-entry";
import { IconBrowse, IconCheckCircle, IconChevronDown, IconChevronLeft, IconChevronRight } from "../components/icons";
import { useT } from "../components/language";
import { Collapse } from "../components/motion";
import { MenuButton, ReadFallback, SegmentedControl, useIsMobile } from "../components/ui";
import { EmptyState } from "../components/empty-state";

type Mode = "week" | "month";
type Tab = "done" | "postponed";
const TABS: readonly { id: Tab; label: string }[] = [
  { id: "done", label: "O que foi feito" }, { id: "postponed", label: "O que vem sendo adiado" },
];

function periodOf(mode: Mode, date: string): { from: string; to: string } {
  if (mode === "week") {
    const from = addDays(date, -((weekday(date) + 6) % 7));
    return { from, to: addDays(from, 6) };
  }
  const from = monthStart(date);
  return { from, to: addDays(from, daysInMonth(from) - 1) };
}

function datesBetween(from: string, to: string) {
  const dates: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
  return dates;
}

const earlier = (left: string, right: string) => (left < right ? left : right);

export default function CompletedScreen() {
  const t = useT();
  const [tab, setTab] = useState<Tab>("done");
  const [projectId, setProjectId] = useState<string | null>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const activity = useQuery<Activity>("history:activity", api.views.activity);
  const reveal = useReadReveal<HTMLDivElement>(activity.data ? true : activity.error ? undefined : false);
  const projects = activity.data?.projects ?? [];
  const project = projects.find(({ id }) => id === projectId);
  const projectFilter = <ProjectFilter projects={projects} selected={project} onPick={setProjectId} />;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const current = TABS.findIndex(({ id }) => id === tab);
    const next = event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : 1 - current;
    setTab(TABS[next].id);
    tabs.current?.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
  };

  return (
    <>
      <PageHeader title={t("Concluídas")} mobileTitle={t("Concluídas")} back="/browse" />
      <div className="content">
        <div className="col col-wide">
          <div className="page-h done-head">
            <h1 className="title nav-title"><IconCheckCircle />{t("Concluídas")}</h1>
            <div ref={tabs} className="done-tabs" role="tablist" aria-label={t("Concluídas")} onKeyDown={onKeyDown}>
            {TABS.map(({ id, label }) => (
                <button key={id} type="button" role="tab" id={`done-tab-${id}`} aria-selected={tab === id} aria-controls="done-panel"
                  tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>{t(label)}</button>
              ))}
            </div>
          </div>
          <div ref={reveal} id="done-panel" role="tabpanel" aria-labelledby={`done-tab-${tab}`}>
            {!activity.data ? <ReadFallback error={activity.error} loading={activity.loading} onRetry={activity.reload} skeleton={<HistorySkeleton />} />
              : tab === "done" ? <Done activity={activity.data} project={project} projectFilter={projectFilter} />
                : <Postponed project={project} projectFilter={projectFilter} />}
          </div>
        </div>
      </div>
    </>
  );
}

function ProjectFilter({ projects, selected, onPick }: {
  projects: readonly HistoryProject[]; selected: HistoryProject | undefined; onPick: (id: string | null) => void;
}) {
  const t = useT();
  const name = (project: HistoryProject) => project.isInbox ? t("Entrada") : project.name;
  const value = selected ? name(selected) : t("Todos os projetos");
  return (
    <MenuButton label={t("Projeto: {0}", [value])} title={t("Projeto")} className="select done-project" items={() => [
      { label: t("Todos os projetos"), icon: <IconBrowse />, onSelect: () => onPick(null) },
      ...projects.map((project) => ({
        label: name(project), icon: <HistoryProjectGlyph project={project} />, onSelect: () => onPick(project.id),
      })),
    ]}>
      <span>{value}</span><IconChevronDown />
    </MenuButton>
  );
}

function Done({ activity, project, projectFilter }: {
  activity: Activity; project: HistoryProject | undefined; projectFilter: ReactNode;
}) {
  const t = useT();
  const app = useApp();
  const [mode, setMode] = useState<Mode>("week");
  /** Um dia qualquer do período mostrado; sem escolha, o período é o atual. */
  const [anchor, setAnchor] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const mobile = useIsMobile();
  const list = useRef<HTMLElement>(null);
  const today = app.reference;

  const { from, to } = periodOf(mode, anchor ?? today);
  const last = earlier(to, today);
  const current = to >= today;
  const before = periodOf(mode, addDays(from, -1));
  const hasBefore = before.from >= activity.start;
  const page = useQuery<CompletedPage>(`history:completed:${from}:${last}`, () => api.views.completed(from, last));
  useReadReveal(page.data ? true : page.error ? undefined : false, { ref: list, key: `${from}:${last}`, selector: ":scope > :not(.done-all)" });
  const entries = page.data?.entries.filter((entry) => !project || entry.projectId === project.id);

  const byDay = new Map<string, number>();
  const byProject = new Map<string, number>();
  for (const item of activity.days) {
    if (project && item.projectId !== project.id) continue;
    if (!item.count) continue;
    byDay.set(item.date, (byDay.get(item.date) ?? 0) + item.count);
    if (item.date >= from && item.date <= last) byProject.set(item.projectId, (byProject.get(item.projectId) ?? 0) + item.count);
  }
  const count = (date: string) => byDay.get(date) ?? 0;
  const sum = (start: string, end: string) => datesBetween(start, end).reduce((total, date) => total + count(date), 0);
  const total = sum(from, last);
  // O período atual é comparado até o mesmo ponto do anterior, porque ainda não terminou.
  const samePoint = earlier(before.to, addDays(before.from, datesBetween(from, last).length - 1));
  const difference = total - sum(before.from, current ? samePoint : before.to);
  const previousName = mode === "week"
    ? (current ? t("no mesmo ponto da semana passada") : t("na semana anterior"))
    : (current ? t("no mesmo ponto do mês passado") : t("no mês anterior"));
  const postponed = entries?.filter((entry) => entry.postponed > 0).length ?? 0;
  const describe = (value: number) => value === 1 ? t("1 concluída") : t("{0} concluídas", [value]);

  const go = (date: string | null) => { setAnchor(date); setDay(null); };
  const pickDay = (date: string) => {
    setDay(day === date ? null : date);
    setAnchor(date);
  };
  const ranking = activity.projects.filter(({ id }) => byProject.has(id)).sort((a, b) => byProject.get(b.id)! - byProject.get(a.id)!);
  const largest = Math.max(1, ...byProject.values());

  const period = (
    <div className="done-period">
      <button type="button" className="icon-btn" aria-label={t("Período anterior")} disabled={!hasBefore}
        onClick={() => go(before.from)}><IconChevronLeft /></button>
      <h2 aria-live="polite">{mode === "week" ? rangeLabel(from, to) : monthTitle(from)}</h2>
      <button type="button" className="icon-btn" aria-label={t("Próximo período")} disabled={current}
        onClick={() => go(addDays(to, 1))}><IconChevronRight /></button>
    </div>
  );
  const projectsCard = ranking.length > 0 && (
    <>
      <h2 className="done-h">{t("Por projeto")}</h2>
      <div className="done-card done-projects">
        <ul>
          {ranking.map((item) => (
            <li key={item.id}>
              <span className="done-project-name">{item.isInbox ? t("Entrada") : item.name}</span>
              <span className="done-project-count">{byProject.get(item.id)}</span>
              <i aria-hidden="true" style={{ width: `${byProject.get(item.id)! / largest * 100}%`, background: historyProjectColor(item) }} />
            </li>
          ))}
        </ul>
      </div>
    </>
  );
  const mapCard = (
    <>
      <h2 className="done-h">{t("Últimos meses")}</h2>
      <div className="done-card done-map">
        <ActivityMap start={activity.start} end={today} label={t("Conclusões por dia")} count={count} describe={describe}
          selected={day} onPick={pickDay} hint={t("Escolha um dia para ver as tarefas dele.")} />
      </div>
    </>
  );
  const rail = (
    <section className="done-rail" aria-label={t("Resumo do período")}>
      <div className="done-card done-total">
        {period}
        <p className="done-number"><strong>{total}</strong> {total === 1 ? t("tarefa concluída") : t("tarefas concluídas")}</p>
        <p>{!hasBefore ? t("Sem período anterior para comparar.")
          : difference === 0 ? t("O mesmo que {0}.", [previousName])
            : difference > 0 ? t("{0} a mais que {1}.", [difference, previousName])
              : t("{0} a menos que {1}.", [-difference, previousName])}</p>
        {postponed > 0 && <p>{postponed === 1 ? t("1 delas tinha sido adiada.") : t("{0} delas tinham sido adiadas.", [postponed])}</p>}
        <DayBars mode={mode} dates={datesBetween(from, to)} today={today} count={count} describe={describe} selected={day} onPick={pickDay} />
        {mobile && (
          <button type="button" className="done-more" aria-expanded={details} onClick={() => setDetails((value) => !value)}>
            {t("Projetos e últimos meses")}<IconChevronDown />
          </button>
        )}
      </div>
      {mobile ? <Collapse open={details}>{projectsCard}{mapCard}</Collapse> : <>{projectsCard}{mapCard}</>}
    </section>
  );

  return (
    <>
      <div className="done-controls">
        <SegmentedControl count={2} activeIndex={mode === "week" ? 0 : 1} className="compact done-seg" role="radiogroup" aria-label={t("Período")}>
          {(["week", "month"] as const).map((value) => (
            <button key={value} type="button" role="radio" aria-checked={mode === value} className={`seg-o${mode === value ? " on" : ""}`}
              onClick={() => { setMode(value); setDay(null); }}>{value === "week" ? t("Semana") : t("Mês")}</button>
          ))}
        </SegmentedControl>
        {projectFilter}
      </div>

      <div className="done-grid">
        {mobile && rail}
        <section ref={list} tabIndex={-1} className="done-days" aria-label={t("Tarefas concluídas")}>
          {/* O botão some com o clique, então o foco passa para a lista. */}
          {day && <button type="button" className="btn done-all" onClick={() => { setDay(null); list.current?.focus({ preventScroll: true }); }}>{t("Mostrar o período inteiro")}</button>}
          {!entries || !page.data ? <ReadFallback error={page.error} loading={page.loading} onRetry={page.reload} skeleton={<ListSkeleton kind="detail" heading />} />
            : <EntryDays entries={day ? entries.filter(({ date }) => date === day) : entries} activity={activity} timezone={page.data.timezone} today={today} />}
        </section>
        {!mobile && rail}
      </div>
    </>
  );
}

function DayBars({ mode, dates, today, count, describe, selected, onPick }: {
  mode: Mode; dates: readonly string[]; today: string; count: (date: string) => number; describe: (count: number) => string;
  selected: string | null; onPick: (date: string) => void;
}) {
  const t = useT();
  const [focused, setFocused] = useState<string | null>(null);
  const largest = Math.max(1, ...dates.map(count));
  const past = dates.filter((date) => date <= today);
  const tabStop = [focused, selected, past.at(-1)].find((date) => date && past.includes(date));
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const from = (event.target as HTMLElement).dataset.date;
    if (!step || !from) return;
    event.preventDefault();
    event.currentTarget.querySelector<HTMLElement>(`[data-date="${addDays(from, step)}"]:not(:disabled)`)?.focus();
  };
  return (
    <div className="done-bars" data-mode={mode} role="group" aria-label={t("Conclusões do período por dia")} onKeyDown={onKeyDown}>
      {dates.map((date) => {
        const value = count(date);
        const future = date > today;
        const text = `${shortDate(date)} · ${describe(value)}`;
        return (
          <button key={date} type="button" data-date={date} disabled={future} aria-label={future ? shortDate(date) : text}
            data-tooltip={mode === "month" && !future ? text : undefined} tabIndex={date === tabStop ? 0 : -1}
            aria-pressed={selected === date} onFocus={() => setFocused(date)} onClick={() => onPick(date)}>
            {mode === "week" && <span className="done-bar-value">{future ? "" : value}</span>}
            <i style={{ height: `${value / largest * 68}px` }} />
            <span className="done-bar-label">{mode === "week" ? weekdayShort(date) : dayOfMonth(date) % 7 === 1 ? dayOfMonth(date) : ""}</span>
          </button>
        );
      })}
    </div>
  );
}

function EntryDays({ entries, activity, timezone, today }: {
  entries: readonly CompletedEntry[]; activity: Activity; timezone: string; today: string;
}) {
  const t = useT();
  // O resumo acima já mostra o zero: sem ilustração, a tela cabe na altura de notebooks.
  if (!entries.length) return <p className="empty done-empty">{t("Nenhuma tarefa concluída aqui com esses filtros.")}</p>;
  const days = new Map<string, CompletedEntry[]>();
  for (const entry of entries) days.set(entry.date, [...(days.get(entry.date) ?? []), entry]);
  const projects = new Map(activity.projects.map((project) => [project.id, project]));
  return [...days].map(([date, items]) => {
    const name = dateLabel(date, today);
    return (
      <div key={date}>
        <h2 className="done-h">{name === shortDate(date) || !recent(date, today) ? shortDate(date) : `${name} · ${shortDate(date)}`}
          <span className="count">{items.length}</span></h2>
        <ul className="done-list done-card">
          {items.map((entry) => (
            <li key={`${entry.taskId}:${entry.occurrenceId}`}>
              <CompletedEntryRow entry={entry} project={projects.get(entry.projectId)} timezone={timezone} />
            </li>
          ))}
        </ul>
      </div>
    );
  });
}

const recent = (date: string, today: string) => date >= addDays(today, -1);

function Postponed({ project, projectFilter }: { project: HistoryProject | undefined; projectFilter: ReactNode }) {
  const t = useT();
  const app = useApp();
  const query = useQuery<PostponedPage>("history:postponed", api.views.postponed);
  /** Tarefas que perderam a data nesta visita, para desfazer sem sair da lista. */
  const [cleared, setCleared] = useState<ReadonlyMap<string, { task: TaskItem; dueDate: string; dueTime: string | null }>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const tasks = query.data?.tasks.filter(({ task }) => (task.dueDate || cleared.has(task.id)) && (!project || task.projectId === project.id));

  const toggleDate = async (task: TaskItem) => {
    const previous = cleared.get(task.id);
    setBusy(task.id);
    const saved = await app.run(() => previous
      ? editTask(app.taskContext, previous.task, { dueDate: previous.dueDate, dueTime: previous.dueTime })
      : editTask(app.taskContext, task, { dueDate: null }), { success: previous ? t("Data restaurada") : t("Data removida") });
    setBusy(null);
    if (!saved) return;
    setCleared((all) => {
      const next = new Map(all);
      if (previous) next.delete(task.id);
      else next.set(task.id, { task: saved, dueDate: task.dueDate!, dueTime: task.dueTime });
      return next;
    });
  };

  return (
    <>
      <div className="done-controls">{projectFilter}</div>
      <p className="done-intro">{t("Tarefas abertas que mudaram para uma data posterior duas vezes ou mais.")}</p>
      {!tasks ? <ReadFallback error={query.error} loading={query.loading} onRetry={query.reload} skeleton={<ListSkeleton kind="detail" />} />
        : !tasks.length ? <EmptyState image="completed">{project ? t("Nada sendo adiado neste projeto.") : t("Nada sendo adiado.")}</EmptyState>
          : <ul className="done-list done-card">
            {tasks.map((item) => (
              <PostponedRow key={item.task.id} item={item} cleared={cleared.has(item.task.id)} busy={busy !== null}
                onToggleDate={() => void toggleDate(item.task)} />
            ))}
          </ul>}
    </>
  );
}

function PostponedRow({ item: { task, postponements }, cleared, busy, onToggleDate }: {
  item: PostponedTask; cleared: boolean; busy: boolean; onToggleDate: () => void;
}) {
  const t = useT();
  const app = useApp();
  const [open, setOpen] = useState(false);
  const dueDate = cleared ? null : task.dueDate;
  const dates: string[] = [];
  for (const date of [...postponements.flatMap(({ from, to }) => [from, to]), ...(dueDate ? [dueDate] : [])]) {
    if (dates.at(-1) !== date) dates.push(date);
  }
  const toggleLabel = open ? t("Ocultar datas") : t("Ver datas");
  const clearLabel = cleared ? t("Desfazer") : t("Tirar a data");
  const project = task.origin?.isInbox ? t("Entrada") : task.origin?.projectName;
  return (
    <li className="postponed">
      <span className="postponed-count" aria-hidden="true">{postponements.length}×</span>
      <div className="postponed-body">
        <button type="button" className="postponed-title" onClick={() => app.openTask(task.id, [task.id])}>
          {task.title}<span className="sr-only">, {t("adiada {0} vezes", [postponements.length])}</span>
        </button>
        <p>{[project, task.recurrence && t(FREQUENCY_LABEL[task.recurrence.frequency]),
          dueDate ? t("agora para {0}", [shortDate(dueDate)]) : t("sem data"),
          t("a primeira data era {0}", [shortDate(dates[0])])].filter(Boolean).join(" · ")}</p>
        <Collapse open={open}>
          <ol>
            {dates.map((date, index) => {
              const now = index === dates.length - 1 && date === dueDate;
              return <li key={`${index}:${date}`}>{now ? <strong>{shortDate(date)}</strong> : <s>{shortDate(date)}</s>}</li>;
            })}
          </ol>
        </Collapse>
      </div>
      <div className="postponed-actions">
        <button type="button" className="btn ghost" aria-expanded={open} aria-label={`${toggleLabel}: ${task.title}`}
          onClick={() => setOpen((value) => !value)}>{toggleLabel}</button>
        {/* A repetição depende da data: para tirá-la, é preciso encerrar a recorrência no detalhe. */}
        {!task.recurrence && <button type="button" className="btn" disabled={busy} aria-label={`${clearLabel}: ${task.title}`}
          onClick={onToggleDate}>{clearLabel}</button>}
      </div>
    </li>
  );
}
