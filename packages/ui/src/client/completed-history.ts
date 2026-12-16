// Contas da tela Concluídas, iguais no web, no desktop e no app nativo: o período mostrado, o total, a comparação com o
// período anterior, o ranking por projeto e as datas de uma tarefa adiada. Os textos saem como chaves do catálogo; cada
// tela traduz com o seu `t`.
import type { Activity, CompletedEntry, HistoryProject, PostponedTask } from "@feito/core/types";
import { addDays, periodRange } from "./dates";

export type HistoryMode = "week" | "month";
export type HistoryTab = "done" | "postponed";

export const HISTORY_TABS: readonly { id: HistoryTab; label: string }[] = [
  { id: "done", label: "O que foi feito" }, { id: "postponed", label: "O que vem sendo adiado" },
];

export function datesBetween(from: string, to: string) {
  const dates: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
  return dates;
}

const earlier = (left: string, right: string) => (left < right ? left : right);

/** Uma frase do catálogo com os seus parâmetros. */
export type Phrase = { key: string; params?: (string | number)[] };

/** Traduz uma frase do resumo com o `t` da tela; os parâmetros em texto também são chaves do catálogo. */
export const sayPhrase = (t: (key: string, params?: (string | number)[]) => string, { key, params = [] }: Phrase) =>
  t(key, params.map((value) => typeof value === "string" ? t(value) : value));

export type HistorySummary = {
  from: string; to: string;
  /** Último dia com conclusões possíveis: o fim do período ou hoje, o que vier antes. */
  last: string;
  current: boolean;
  /** Primeiro dia do período anterior, quando há histórico nele. */
  previous: string | null;
  total: number;
  comparison: Phrase;
  /** Conclusões por dia, já filtradas pelo projeto. */
  count: (date: string) => number;
  /** Projetos com conclusões no período, do que mais concluiu ao que menos. */
  ranking: { project: HistoryProject; count: number; share: number }[];
};

/** O resumo de uma semana ou de um mês do histórico, com o projeto escolhido ou todos. */
export function historySummary(activity: Activity, { mode, anchor, today, projectId }: {
  mode: HistoryMode; anchor: string; today: string; projectId: string | null;
}): HistorySummary {
  const { from, to } = periodRange(mode, anchor);
  const last = earlier(to, today);
  const current = to >= today;
  const before = periodRange(mode, addDays(from, -1));
  const hasBefore = before.from >= activity.start;

  const byDay = new Map<string, number>();
  const byProject = new Map<string, number>();
  for (const item of activity.days) {
    if ((projectId && item.projectId !== projectId) || !item.count) continue;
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
    ? (current ? "no mesmo ponto da semana passada" : "na semana anterior")
    : (current ? "no mesmo ponto do mês passado" : "no mês anterior");
  const comparison: Phrase = !hasBefore ? { key: "Sem período anterior para comparar." }
    : difference === 0 ? { key: "O mesmo que {0}.", params: [previousName] }
      : difference > 0 ? { key: "{0} a mais que {1}.", params: [difference, previousName] }
        : { key: "{0} a menos que {1}.", params: [-difference, previousName] };

  const largest = Math.max(1, ...byProject.values());
  const ranking = activity.projects.filter(({ id }) => byProject.has(id))
    .map((project) => ({ project, count: byProject.get(project.id)!, share: byProject.get(project.id)! / largest }))
    .sort((a, b) => b.count - a.count);

  return { from, to, last, current, previous: hasBefore ? before.from : null, total, comparison, count, ranking };
}

/** As conclusões agrupadas por dia, na ordem em que chegam (a mais recente primeiro). */
export function entriesByDay(entries: readonly CompletedEntry[]) {
  const days = new Map<string, CompletedEntry[]>();
  for (const entry of entries) days.set(entry.date, [...days.get(entry.date) ?? [], entry]);
  return [...days];
}

/** As datas por onde uma tarefa adiada passou, sem repetir a mesma em seguida; a última é a atual, se ainda tiver data. */
export function postponedDates({ postponements }: PostponedTask, dueDate: string | null) {
  const dates: string[] = [];
  for (const date of [...postponements.flatMap(({ from, to }) => [from, to]), ...(dueDate ? [dueDate] : [])]) {
    if (dates.at(-1) !== date) dates.push(date);
  }
  return dates;
}

export type ActivityLevel = 0 | 1 | 2 | 3 | 4;

/** Um mapa não tem dado fora do período, então os limites são contagens fixas e não quantis do que está na tela. */
export const DAY_LEVELS = [1, 3, 5, 7] as const;

export function activityLevel(count: number, levels: readonly [number, number, number, number]): ActivityLevel {
  if (count >= levels[3]) return 4;
  if (count >= levels[2]) return 3;
  if (count >= levels[1]) return 2;
  return count >= levels[0] ? 1 : 0;
}

/** As semanas do mapa de conclusões (segundas-feiras), da primeira com histórico à atual; `fit` guarda só as últimas. */
export function activityWeeks(start: string, end: string, fit?: number) {
  const weeks: string[] = [];
  for (let date = start; date <= end; date = addDays(date, 7)) weeks.push(date);
  return fit ? weeks.slice(-fit) : weeks;
}
