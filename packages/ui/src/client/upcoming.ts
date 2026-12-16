import type { UpcomingView } from "@feito/core/types";
import { dateLabel, shortDate } from "./dates";
import type { Translate } from "./task-history";

// Regras de Em breve que o web, o desktop e o celular dividem.

type UpcomingDay = UpcomingView["days"][number];

/** A lista mostra só os dias com tarefas: tocar num dia vazio da semana leva ao próximo com alguma, ou ao último. */
export function upcomingScrollTarget(days: readonly UpcomingDay[], date: string) {
  const planned = days.filter((day) => day.tasks.length);
  return (planned.find((day) => day.date >= date) ?? planned[planned.length - 1])?.date;
}

/** Título do grupo de um dia: amanhã ganha o nome antes da data. */
export function upcomingDayTitle(date: string, reference: string, t: Translate) {
  return dateLabel(date, reference) === t("Amanhã") ? t("Amanhã · {0}", [shortDate(date)]) : shortDate(date);
}

/** Nome acessível de um dia na faixa da semana. */
export function upcomingDayLabel(date: string, count: number, t: Translate) {
  return `${shortDate(date)}, ${count} ${count === 1 ? t("tarefa") : t("tarefas")}`;
}
