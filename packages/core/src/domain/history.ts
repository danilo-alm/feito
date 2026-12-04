import { Temporal } from "@js-temporal/polyfill";
import type { Activity, ActivityDay, HistorySlot } from "../types";
import type { Postponement, TaskPayload } from "../validation/product";
import type { CompletedOccurrence, Task } from "./product";

const WEEKS = 53;
const PACE_WEEKS = 8;
const MIN_PACE_WEEKS = 3;
const MAX_POSTPONEMENTS = 100;

/**
 * Records a move to a later day. Going back to the date of the last move undoes it, so the undo of a
 * reschedule leaves no trace. Setting the first date or bringing it forward is not a postponement.
 */
export function trackPostponement(before: TaskPayload, after: TaskPayload, now: Temporal.Instant): TaskPayload {
  const from = before.dueDate;
  const to = after.dueDate;
  if (!from || !to || from === to) return after;
  const { postponements = [], ...data } = after;
  const last = postponements.at(-1);
  if (last && last.to === from && last.from === to) {
    const rest = postponements.slice(0, -1);
    return rest.length ? { ...data, postponements: rest } : data;
  }
  if (to < from) return after;
  const entry: Postponement = { from, to, at: now.toString() };
  return { ...data, postponements: [...postponements, entry].slice(-MAX_POSTPONEMENTS) };
}

/** Civil date of an instant in the time zone of the account. Building the formatter once keeps long histories cheap. */
export function civilDateIn(timezone: string) {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
  return (instant: string) => format.format(Date.parse(instant));
}

/** Monday of the first of the 53 weeks that end in the current one. */
export function historyStart(referenceDate: string) {
  const today = Temporal.PlainDate.from(referenceDate);
  return today.subtract({ days: today.dayOfWeek - 1, weeks: WEEKS - 1 }).toString();
}

/**
 * Slots of a recurring task from `start` to today. Completed slots come from the history; the others are the
 * dates of the current rule, counted from its anchor, so a rule change does not invent missed days in the past.
 */
export function historySlots(
  task: Task, occurrences: readonly CompletedOccurrence[], timezone: string, referenceDate: string, start: string,
): HistorySlot[] {
  const civil = civilDateIn(timezone);
  const rule = task.data.recurrenceRule;
  const daily = rule?.frequency === "daily";
  const slots = new Map<string, HistorySlot>();
  for (const { data } of occurrences) {
    const completed = civil(data.completedAt);
    // A habit counts on the day it happened; a weekly or monthly task, on the occurrence it fulfilled.
    const date = daily ? completed : data.nominalDate;
    if (date < start || (daily && slots.has(date))) continue;
    const daysLate = daily ? 0
      : Math.max(0, Temporal.PlainDate.from(data.dueDate).until(completed, { largestUnit: "days" }).days);
    slots.set(date, { date, state: daysLate ? "late" : "done", completedAt: data.completedAt, daysLate });
  }
  if (rule) {
    const anchor = Temporal.PlainDate.from(rule.anchorDate);
    const unit = { daily: "days", weekly: "weeks", monthly: "months" }[rule.frequency];
    const skipped = Math.max(0, anchor.until(start, { largestUnit: unit as "days" })[unit as "days"]);
    for (let step = skipped; ; step++) {
      const date = anchor.add({ [unit]: step }).toString();
      if (date > referenceDate) break;
      if (date < start || slots.has(date)) continue;
      const pending = daily ? date === referenceDate : date === rule.nominalDate;
      slots.set(date, { date, state: pending ? "pending" : "missed", completedAt: null, daysLate: 0 });
    }
  }
  return [...slots.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export type Pace = {
  /** Usual completions per day, indexed like `Date.getUTCDay` (0 is Sunday). */
  byWeekday: number[];
  week: number;
};

/**
 * Usual completions per weekday over the last eight full weeks, today excluded. Daily tasks stay out: the
 * agenda lists only their next occurrence, so they could not be compared with what is planned. `null` while there are
 * fewer than three weeks of history, when an average would say little.
 */
export function weekdayPace({ days, referenceDate }: { days: readonly ActivityDay[]; referenceDate: Activity["referenceDate"] }): Pace | null {
  const today = Temporal.PlainDate.from(referenceDate);
  const first = days.reduce((min, { date }) => date < min ? date : min, referenceDate);
  const weeks = Math.min(PACE_WEEKS, Math.floor(Temporal.PlainDate.from(first).until(today, { largestUnit: "days" }).days / 7));
  if (weeks < MIN_PACE_WEEKS) return null;
  const from = today.subtract({ weeks }).toString();
  const totals = Array.from({ length: 7 }, () => 0);
  for (const { date, count, daily } of days) {
    if (date >= from && date < referenceDate) totals[new Date(`${date}T00:00:00Z`).getUTCDay()] += count - daily;
  }
  return {
    byWeekday: totals.map((total) => Math.round(total / weeks)),
    week: Math.round(totals.reduce((sum, total) => sum + total, 0) / weeks),
  };
}
