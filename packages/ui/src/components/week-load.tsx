"use client";

import { useMemo } from "react";
import { weekdayPace } from "@feito/core/domain/history";
import type { Activity, TaskItem, UpcomingView } from "@feito/core/types";
import { api } from "../client/api";
import { rangeLabel, shortDate, weekday } from "../client/dates";
import { useQuery } from "../client/store";
import { useT } from "./language";

const BAR_HEIGHT = 48;
const COUNT_HEIGHT = 19;
/** Com poucas tarefas, a barra não deve ocupar a altura toda. */
const MIN_SCALE = 6;
/** Uma tarefa a mais que a média é variação normal. */
const MIN_OVER = 2;

export type DayLoad = { date: string; count: number; usual: number; over: number };
export type WeekLoadData = {
  days: DayLoad[];
  /** Há tarefas diárias na semana, que ficam fora da conta como ficam fora do ritmo. */
  hasDaily: boolean;
  total: number; usual: number; scale: number;
};

const isDaily = ({ recurrence }: TaskItem) => recurrence?.frequency === "daily";

/** Tarefas planejadas em cada dia e o ritmo de sempre. Sem histórico suficiente, ou se a leitura falhar, não há o que comparar. */
export function useWeekLoad(days: UpcomingView["days"] | undefined): { load: WeekLoadData | null; pending: boolean } {
  const { data: activity, error } = useQuery<Activity>("history:activity", () => api.views.activity());
  const pace = useMemo(() => activity ? weekdayPace(activity) : null, [activity]);
  if (!pace || !days) return { load: null, pending: !activity && !error };
  const loads = days.map(({ date, tasks }) => {
    const usual = pace.byWeekday[weekday(date)];
    const count = tasks.filter((task) => !isDaily(task)).length;
    const over = count - usual;
    return { date, count, usual, over: over < MIN_OVER ? 0 : over };
  });
  return {
    pending: false, load: { days: loads, hasDaily: days.some(({ tasks }) => tasks.some(isDaily)), usual: pace.week, total: loads.reduce((sum, { count }) => sum + count, 0),
    scale: Math.max(MIN_SCALE, ...loads.flatMap(({ count, usual }) => [count, usual])) },
  };
}

export function WeekLoadSummary({ load, upcoming }: {
  load: WeekLoadData;
  /** A semana mostrada começa amanhã. */
  upcoming: boolean;
}) {
  const t = useT();
  const { days, total, usual, hasDaily } = load;
  const worst = days.reduce((max, day) => day.over > max.over ? day : max);
  const range = rangeLabel(days[0].date, days[days.length - 1].date);
  return (
    <div className="week-load">
      <p>
        <strong>{upcoming
          ? total === 1 ? t("1 tarefa para os próximos 7 dias.") : t("{0} tarefas para os próximos 7 dias.", [total])
          : total === 1 ? t("{0}: 1 tarefa.", [range]) : t("{0}: {1} tarefas.", [range, total])}</strong>
        {" "}<span>{t("Você costuma concluir {0} por semana.", [usual])}{hasDaily && ` ${t("As tarefas diárias ficam fora da conta.")}`}</span>
      </p>
      <p>{!worst.over ? t("Nenhum dia passa do seu ritmo.") : worst.count === 1
        ? t("O dia mais acima do ritmo é {0}: 1 tarefa, e você costuma concluir {1}.", [shortDate(worst.date), worst.usual])
        : t("O dia mais acima do ritmo é {0}: {1} tarefas, e você costuma concluir {2}.", [shortDate(worst.date), worst.count, worst.usual])}</p>
    </div>
  );
}

/** Barra do dia, com a marca do ritmo. O dia que a contém diz os mesmos números no nome acessível. */
export function DayLoadBar({ day, scale }: { day: DayLoad; scale: number }) {
  const height = (count: number) => Math.round((count / scale) * BAR_HEIGHT);
  return (
    <span className={`day-load${day.over ? " over" : ""}`} aria-hidden="true">
      <span className="track" style={{ height: BAR_HEIGHT + COUNT_HEIGHT }}>
        <span className="count" style={{ bottom: height(Math.max(day.count, day.usual)) + 3 }}>{day.count}</span>
        <span className="fill" style={{ height: height(day.count) }} />
        <span className="pace" style={{ bottom: height(day.usual) }} />
      </span>
    </span>
  );
}

export function WeekLoadLegend() {
  const t = useT();
  return (
    <div className="week-load-legend">
      <span><i className="pace" aria-hidden="true" />{t("Seu ritmo nesse dia da semana, pelas últimas 8 semanas")}</span>
      <span><i className="over" aria-hidden="true" />{t("Acima do ritmo")}</span>
    </div>
  );
}
