// Opções dos seletores de tarefa, iguais no web, no desktop e no app nativo. Os rótulos são as chaves do catálogo:
// cada tela traduz com o seu `t` e desenha com os próprios controles.
import type { Frequency, Priority } from "@feito/core/types";
import { addDays, nextWeek, weekend } from "./dates";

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
