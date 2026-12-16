// Opções dos seletores de tarefa, iguais no web, no desktop e no app nativo. Os rótulos são as chaves do catálogo:
// cada tela traduz com o seu `t` e desenha com os próprios controles.
import type { Frequency, Priority, RecurrenceOptions } from "@feito/core/types";
import { addDays, dayMonthLong, dayOfMonth, nextWeek, weekdayLong, weekdayShort, weekend } from "./dates";
import type { Translate } from "./task-history";

export const PRIORITIES: readonly Priority[] = [1, 2, 3, 4];

export const PRIORITY_NAMES: Record<Priority, string> = {
  1: "Prioridade 1", 2: "Prioridade 2", 3: "Prioridade 3", 4: "Sem prioridade",
};

/** As repetições prontas, na ordem do menu Repetir. */
export const REPEAT_PRESETS: readonly { frequency: Frequency; label: string }[] = [
  { frequency: "daily", label: "Todo dia" },
  { frequency: "weekly", label: "Toda semana" },
  { frequency: "weekdays", label: "Todo dia útil" },
  { frequency: "monthly", label: "Todo mês" },
  { frequency: "yearly", label: "Todo ano" },
];

export type RepeatRule = { frequency: Frequency } & RecurrenceOptions;

/** A rule with options beyond the presets: an interval, a count from completion or an end. */
export const isCustomRepeat = (rule: RepeatRule) => (rule.interval ?? 1) > 1 || rule.basis === "completion" || !!rule.endsAtDeadline;

/** Same rule, ignoring how the defaults are written. */
export const sameRepeat = (a: RepeatRule | null, b: RepeatRule | null) => a === b || (!!a && !!b
  && a.frequency === b.frequency && (a.interval ?? 1) === (b.interval ?? 1)
  && (a.basis ?? "scheduled") === (b.basis ?? "scheduled") && !!a.endsAtDeadline === !!b.endsAtDeadline);

export type RepeatUnit = Exclude<Frequency, "weekdays">;
/** The units of a custom repetition, in the singular and the plural. */
export const REPEAT_UNITS: Record<RepeatUnit, [one: string, many: string]> = {
  daily: ["Dia", "Dias"], weekly: ["Semana", "Semanas"], monthly: ["Mês", "Meses"], yearly: ["Ano", "Anos"],
};

/** A stepper's next duration: quarter hours up to an hour, then half hours, from none to a day. */
export function stepDuration(minutes: number, direction: 1 | -1) {
  const step = minutes + (direction > 0 ? 0 : -1) < 60 ? 15 : 30;
  return Math.min(24 * 60, Math.max(0, (Math.round(minutes / step) + direction) * step));
}

// A Monday and a Friday, to name the work week in the current language.
const MONDAY = "2024-01-01";
const FRIDAY = "2024-01-05";

/** When a repetition from `date` comes back: "quarta-feira", "(Seg - Sex)", "no dia 16", "em 16 de dezembro". */
export function repeatMenuHint(frequency: Frequency, date: string, t: Translate) {
  switch (frequency) {
    case "daily": return "";
    case "weekly": return weekdayLong(date);
    case "weekdays": return `(${weekdayShort(MONDAY)} - ${weekdayShort(FRIDAY)})`;
    case "monthly": return t("no dia {0}", [dayOfMonth(date)]);
    case "yearly": return t("em {0}", [dayMonthLong(date)]);
  }
}

export type QuickDate = { key: "today" | "tomorrow" | "weekend" | "nextWeek"; label: string; date: string };

/** Hoje, amanhã, o fim de semana e a próxima semana: os atalhos do seletor de data. */
export function quickDates(reference: string): QuickDate[] {
  return [
    { key: "today", label: "Hoje", date: reference },
    { key: "tomorrow", label: "Amanhã", date: addDays(reference, 1) },
    { key: "weekend", label: "Fim de semana", date: weekend(reference) },
    { key: "nextWeek", label: "Próxima semana", date: nextWeek(reference) },
  ];
}
