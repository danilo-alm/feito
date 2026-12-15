import type { Frequency, HistorySlot } from "@feito/core/types";

// O que o histórico de uma tarefa recorrente diz, no web, no desktop e no celular.

/** Nível de cor de cada estado, na escala do mapa de atividade (0 a 4). */
export type HistoryLevel = 0 | 1 | 2 | 3 | 4;

export type Translate = (message: string, values?: readonly (string | number | null | undefined)[]) => string;

export const DONE_LEVELS = [1, 1, 1, 1] as const;
export const LEVEL: Record<HistorySlot["state"], HistoryLevel> = { done: 4, late: 2, missed: 0, pending: 0 };
export const MONTHS = 12;
const RECENT: Record<Frequency, { slots: number; text: string }> = {
  daily: { slots: 30, text: "Feita em {0} dos últimos {1} dias" },
  weekdays: { slots: 30, text: "Feita em {0} dos últimos {1} dias úteis" },
  weekly: { slots: 12, text: "Feita em {0} das últimas {1} semanas" },
  monthly: { slots: 12, text: "Feita em {0} dos últimos {1} meses" },
  yearly: { slots: 12, text: "Feita em {0} dos últimos {1} anos" },
};
/** A task done on work days shows each day, like a daily one. */
export const byDay = (frequency: Frequency) => frequency === "daily" || frequency === "weekdays";

export const isDone = ({ state }: HistorySlot) => state === "done" || state === "late";

export function headline(closed: HistorySlot[], frequency: Frequency, t: Translate) {
  const { slots, text } = RECENT[frequency];
  const recent = closed.slice(-slots);
  const done = recent.filter(isDone).length;
  if (recent.length === 1) return done ? t("Feita uma vez até agora") : t("Ainda não foi feita");
  return t(text, [done, recent.length]);
}

export function detail(closed: HistorySlot[], frequency: Frequency, t: Translate) {
  const { slots } = RECENT[frequency];
  if (byDay(frequency)) {
    const before = closed.slice(-2 * slots, -slots);
    return before.length === slots ? t("Nos 30 dias anteriores, foram {0}.", [before.filter(isDone).length]) : null;
  }
  const done = closed.slice(-slots).filter(isDone);
  const late = done.filter(({ state }) => state === "late").length;
  if (done.length < 2) return null;
  if (!late) return t("Todas no prazo.");
  return late === 1 ? t("Uma delas com atraso.") : t("{0} delas com atraso.", [late]);
}

export function stateText(slot: HistorySlot | undefined, frequency: Frequency, t: Translate) {
  if (!slot) return t("sem repetição prevista");
  if (slot.state === "pending") return t("em aberto");
  if (slot.state === "missed") return t("não concluída");
  if (slot.state === "late") {
    return slot.daysLate === 1 ? t("concluída com 1 dia de atraso") : t("concluída com {0} dias de atraso", [slot.daysLate]);
  }
  return byDay(frequency) ? t("concluída") : t("concluída no prazo");
}
