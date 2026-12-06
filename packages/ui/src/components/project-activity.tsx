"use client";

import { ListSkeleton } from "./skeleton";
import { HistorySkeleton } from "../screens/skeletons";
import { useMemo, useRef, useState } from "react";
import type { Activity, CompletedPage } from "@feito/core/types";
import { api, errorMessage } from "../client/api";
import { addDays, rangeLabel, shortDate, weekday } from "../client/dates";
import { useQuery } from "../client/store";
import { ActivityMap } from "./activity-map";
import { CompletedEntryRow } from "./completed-entry";
import { useT } from "./language";
import { Collapse } from "./motion";
import { ReadFallback } from "./ui";

const RECENT_DAYS = 28;
// Um projeto sozinho tem menos conclusões que a conta toda.
const PROJECT_DAY_LEVELS = [1, 2, 3, 4] as const;
const PROJECT_WEEK_LEVELS = [1, 4, 7, 10] as const;

const mondayOf = (date: string) => addDays(date, -((weekday(date) + 6) % 7));

/** Faixa de conclusões do projeto. Sem nenhuma conclusão no período, não ocupa espaço. */
export function ProjectActivity({ projectId, color }: { projectId: string; color?: string }) {
  const t = useT();
  const query = useQuery<Activity>("history:activity", () => api.views.activity());
  const root = useRef<HTMLElement>(null);
  const [unit, setUnit] = useState<"day" | "week">("week");
  const [picked, setPicked] = useState<string | null>(null);
  const activity = query.data;

  const { byDay, byWeek, recent } = useMemo(() => {
    const byDay = new Map<string, number>();
    const byWeek = new Map<string, number>();
    let recent = 0;
    const since = activity ? addDays(activity.referenceDate, 1 - RECENT_DAYS) : "";
    for (const { date, projectId: owner, count } of activity?.days ?? []) {
      if (owner !== projectId) continue;
      const week = mondayOf(date);
      byDay.set(date, (byDay.get(date) ?? 0) + count);
      byWeek.set(week, (byWeek.get(week) ?? 0) + count);
      if (date >= since) recent += count;
    }
    return { byDay, byWeek, recent };
  }, [activity, projectId]);

  if (!activity) {
    return query.error ? (
      <p className="proj-activity-error">
        <span role="alert">{errorMessage(query.error)}</span>
        <button type="button" className="btn ghost" disabled={query.loading} onClick={() => void query.reload()}>{t("Tentar de novo")}</button>
      </p>
    ) : <div className="proj-activity"><HistorySkeleton rows={0} bars={12} /></div>;
  }

  const day = unit === "day";
  const completed = (count: number) => count === 1 ? t("1 concluída") : t("{0} concluídas", [count]);
  const close = () => {
    root.current?.querySelector<HTMLElement>(`[data-date="${picked}"]`)?.focus();
    setPicked(null);
  };

  return (
    <Collapse open={byDay.size > 0} className="proj-activity-block">
      <section className="proj-activity" ref={root} aria-label={t("Atividade do projeto")}>
        <div className="proj-activity-h">
          <span><strong>{completed(recent)}</strong> {t("nas últimas 4 semanas")}</span>
          <button type="button" className="btn ghost" onClick={() => { setUnit(day ? "week" : "day"); setPicked(null); }}>
            {day ? t("Ver por semana") : t("Ver por dia")}
          </button>
        </div>
        <ActivityMap start={activity.start} end={activity.referenceDate} unit={unit} color={color}
          label={day ? t("Conclusões por dia") : t("Conclusões por semana")}
          levels={day ? PROJECT_DAY_LEVELS : PROJECT_WEEK_LEVELS}
          count={(date) => (day ? byDay : byWeek).get(date) ?? 0} describe={completed}
          hint={day ? t("Cada quadrado é um dia.") : t("Cada quadrado é uma semana.")}
          selected={picked} onPick={(date) => setPicked(date === picked ? null : date)} />
        <Collapse open={picked !== null}>
          {picked && <PickedEntries key={`${unit}:${picked}`} projectId={projectId} from={picked}
            to={day ? picked : [addDays(picked, 6), activity.referenceDate].sort()[0]}
            title={day ? shortDate(picked) : rangeLabel(picked, addDays(picked, 6))} onClose={close} />}
        </Collapse>
      </section>
    </Collapse>
  );
}

function PickedEntries({ projectId, from, to, title, onClose }: {
  projectId: string; from: string; to: string; title: string; onClose: () => void;
}) {
  const t = useT();
  const query = useQuery<CompletedPage>(`history:completed:${from}:${to}`, () => api.views.completed(from, to));
  const entries = query.data?.entries.filter((entry) => entry.projectId === projectId);
  return (
    <section className="proj-activity-picked" aria-label={title}>
      <div className="proj-activity-h">
        <strong>{title}</strong>
        <button type="button" className="btn ghost" onClick={onClose}>{t("Fechar")}</button>
      </div>
      {!query.data || !entries ? <ReadFallback error={query.error} loading={query.loading} onRetry={query.reload} skeleton={<ListSkeleton kind="detail" rows={2} />} />
        : entries.length === 0 ? <p>{t("Nada concluído neste período.")}</p>
          : [...new Set(entries.map(({ date }) => date))].map((date) => (
            <div key={date}>
              {from !== to && <h3>{shortDate(date)}</h3>}
              <ul>
                {entries.filter((entry) => entry.date === date).map((entry) => (
                  <li key={entry.occurrenceId ?? entry.taskId}><CompletedEntryRow entry={entry} timezone={query.data!.timezone} /></li>
                ))}
              </ul>
            </div>
          ))}
    </section>
  );
}
