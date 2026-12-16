import { Temporal } from "@js-temporal/polyfill";
import type { HistorySlot } from "../types";
import type { Postponement, TaskPayload } from "../validation/product";
import type { CompletedOccurrence, Task } from "./product";
import { countsDays, plannedDates } from "./recurrence";

const WEEKS = 53;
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
  const daily = !!rule && countsDays(rule);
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
    for (const date of plannedDates(rule, start, referenceDate)) {
      if (slots.has(date)) continue;
      const pending = daily ? date === referenceDate : date === rule.nominalDate;
      slots.set(date, { date, state: pending ? "pending" : "missed", completedAt: null, daysLate: 0 });
    }
  }
  return [...slots.values()].sort((a, b) => a.date.localeCompare(b.date));
}
