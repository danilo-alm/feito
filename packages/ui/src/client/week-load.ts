import { useMemo } from "react";
import { weekdayPace } from "@feito/core/domain/history";
import type { Activity, TaskItem, UpcomingView } from "@feito/core/types";
import { api } from "./api";
import { shortDate, weekday } from "./dates";
import { useQuery } from "./store";

// As tarefas planejadas em cada dia da semana, contra o ritmo de quem usa: no web, no desktop e no celular.

/** Com poucas tarefas, a barra não deve ocupar a altura toda. */
const MIN_SCALE = 6;
/** Uma tarefa a mais que a média é variação normal. */
const MIN_OVER = 2;

export type DayLoad = { date: string; count: number; usual: number; over: number };
export type WeekLoadData = {
  days: DayLoad[];
  /** Há tarefas diárias na semana, que ficam fora da conta como ficam fora do ritmo. */
  hasDaily: boolean;
  usual: number; scale: number;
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
    pending: false, load: { days: loads, hasDaily: days.some(({ tasks }) => tasks.some(isDaily)), usual: pace.week,
    scale: Math.max(MIN_SCALE, ...loads.flatMap(({ count, usual }) => [count, usual])) },
  };
}

type Translate = (message: string, values?: readonly (string | number | null | undefined)[]) => string;

/** O ritmo da semana e o dia mais acima dele, em duas frases. */
export function weekLoadText({ days, usual, hasDaily }: WeekLoadData, t: Translate): [string, string] {
  const worst = days.reduce((max, day) => day.over > max.over ? day : max);
  return [
    t("Você costuma concluir {0} por semana.", [usual]) + (hasDaily ? ` ${t("As tarefas diárias ficam fora da conta.")}` : ""),
    !worst.over ? t("Nenhum dia passa do seu ritmo.") : worst.count === 1
      ? t("O dia mais acima do ritmo é {0}: 1 tarefa, e você costuma concluir {1}.", [shortDate(worst.date), worst.usual])
      : t("O dia mais acima do ritmo é {0}: {1} tarefas, e você costuma concluir {2}.", [shortDate(worst.date), worst.count, worst.usual]),
  ];
}
