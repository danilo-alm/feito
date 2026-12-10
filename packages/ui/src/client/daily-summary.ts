"use client";
import type { DailySummary } from "@feito/core/domain/daily-summary";
import type { TimeFormat } from "@feito/core/types";
import { formatTime } from "./dates";

type Translate = (message: string, values?: readonly (string | number | null | undefined)[]) => string;

const SENT_KEY = "feito:daily-summary-sent";

/** Civil date of the device clock, the day the summary belongs to. */
export function deviceDay(now: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The summary goes out once a day, at the chosen hour or at the first chance after it. */
export const summaryDue = (now: Date, hour: number, sentDay: string | null) =>
  now.getHours() >= hour && sentDay !== deviceDay(now);

let sentFallback: string | null = null;

export function readSentDay() {
  try {
    return localStorage.getItem(SENT_KEY);
  } catch {
    return sentFallback;
  }
}

export function markSent(day: string) {
  sentFallback = day;
  try {
    localStorage.setItem(SENT_KEY, day);
  } catch {
    // Sem armazenamento, lembra só enquanto o app estiver aberto.
  }
}

/** Title and text of the notification, or null when the day holds nothing to warn about. */
export function summaryNotification({ counts, tasks }: DailySummary, t: Translate, timeFormat: TimeFormat) {
  const [first] = tasks;
  if (!first) return null;
  if (tasks.length === 1) {
    const { task, kind } = first;
    const body = kind === "deadlinePassed" ? t("O prazo já passou")
      : kind === "deadlineToday" ? t("O prazo termina hoje")
        : kind === "overdue" ? t("Atrasada")
          : task.dueTime ? t("Hoje às {0}", [formatTime(task.dueTime, timeFormat)]) : t("Para hoje");
    return { title: task.title, body };
  }
  const parts = [
    counts.deadlinePassed && t("{0} com prazo vencido", [counts.deadlinePassed]),
    counts.deadlineToday && t("{0} com prazo hoje", [counts.deadlineToday]),
    counts.overdue && (counts.overdue === 1 ? t("1 atrasada") : t("{0} atrasadas", [counts.overdue])),
    counts.today && t("{0} para hoje", [counts.today]),
  ].filter(Boolean);
  return { title: t("Resumo do dia"), body: parts.join(" · ") };
}
