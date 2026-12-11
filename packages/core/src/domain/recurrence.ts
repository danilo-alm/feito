import { Temporal } from "@js-temporal/polyfill";
import type { RecurrenceOptions, RecurrenceRule } from "../validation/product";

type Frequency = RecurrenceRule["frequency"];
type Unit = "days" | "weeks" | "months" | "years";
const UNIT: Record<Exclude<Frequency, "weekdays">, Unit> = {
  daily: "days", weekly: "weeks", monthly: "months", yearly: "years",
};

const isWeekday = (date: Temporal.PlainDate) => date.dayOfWeek <= 5;
function nextWeekday(after: Temporal.PlainDate) {
  let date = after.add({ days: 1 });
  while (!isWeekday(date)) date = date.add({ days: 1 });
  return date;
}

/** Units from the anchor to `date` by the calendar: months and years ignore the day, so the 31st reaches the 28th. */
function unitsSince(anchor: Temporal.PlainDate, date: Temporal.PlainDate, unit: Unit) {
  if (unit === "years") return date.year - anchor.year;
  if (unit === "months") return (date.year - anchor.year) * 12 + date.month - anchor.month;
  const days = anchor.until(date, { largestUnit: "days" }).days;
  return unit === "weeks" ? Math.floor(days / 7) : days;
}

/** The first day of a series that starts on `date`: a weekday series starts on the next weekday. */
export function firstOccurrenceDate(frequency: Frequency, date: string) {
  const day = Temporal.PlainDate.from(date);
  return frequency === "weekdays" && !isWeekday(day) ? nextWeekday(day).toString() : date;
}

/** Stored form of the options: defaults are left out, so a rule without options keeps its old shape. */
export function recurrenceOptions({ frequency, interval, basis, endsAtDeadline }: RecurrenceOptions & { frequency: Frequency }) {
  return {
    ...frequency !== "weekdays" && interval !== undefined && interval > 1 && { interval },
    ...basis === "completion" && { basis: "completion" as const },
    ...endsAtDeadline && { endsAtDeadline: true as const },
  };
}

/**
 * Date of the occurrence after the one completed. A rule based on the schedule keeps the anchor's
 * rhythm and skips to the first date after the planned, current and completion dates; a rule based on
 * completion counts the interval from the completion date.
 */
export function nextOccurrenceDate(
  rule: RecurrenceRule, effectiveDate: string, completionDate: string,
): string {
  const interval = rule.interval ?? 1;
  if (rule.basis === "completion") {
    const completed = Temporal.PlainDate.from(completionDate);
    if (rule.frequency === "weekdays") return nextWeekday(completed).toString();
    return completed.add({ [UNIT[rule.frequency]]: interval }).toString();
  }

  const anchor = Temporal.PlainDate.from(rule.anchorDate);
  // These strings use the canonical, fixed-width ISO date representation.
  const threshold = Temporal.PlainDate.from([rule.nominalDate, effectiveDate, completionDate].sort().at(-1)!);
  if (rule.frequency === "weekdays") return nextWeekday(threshold).toString();

  const unit = UNIT[rule.frequency];
  // Adding from the anchor keeps the day of the month: the 31st falls on the 30th in shorter months and
  // comes back on the 31st afterwards.
  let steps = Math.max(0, Math.floor(unitsSince(anchor, threshold, unit) / interval));
  let candidate = anchor.add({ [unit]: steps * interval });
  while (Temporal.PlainDate.compare(candidate, threshold) <= 0) {
    steps++;
    candidate = anchor.add({ [unit]: steps * interval });
  }
  return candidate.toString();
}

/** Whether the series has another occurrence on `date`: an end at the deadline includes the deadline itself. */
export function seriesContinues(rule: RecurrenceRule, date: string, deadline: string | null) {
  return !rule.endsAtDeadline || deadline === null || date <= deadline;
}

export function validNominalDate(rule: RecurrenceRule) {
  if (rule.nominalDate < rule.anchorDate) return false;
  const nominal = Temporal.PlainDate.from(rule.nominalDate);
  if (rule.frequency === "weekdays") return isWeekday(nominal);
  if (rule.basis === "completion") return true;
  const anchor = Temporal.PlainDate.from(rule.anchorDate);
  const interval = rule.interval ?? 1;
  const unit = UNIT[rule.frequency];
  const steps = unitsSince(anchor, nominal, unit);
  return steps % interval === 0 && anchor.add({ [unit]: steps }).equals(nominal);
}

/** How often the series repeats, as lists show it. */
export function recurrenceSummary({ frequency, interval, basis }: RecurrenceRule) {
  return { frequency, ...interval && { interval }, ...basis && { basis } };
}

/** A daily series counts each day; the others count each occurrence. */
export const countsDays = (rule: Pick<RecurrenceRule, "frequency" | "interval">) =>
  rule.frequency === "weekdays" || (rule.frequency === "daily" && !rule.interval);

/**
 * Dates the rule plans from `from` to `to`, counted from its anchor. A series based on completion has no
 * plan beyond its current occurrence.
 */
export function* plannedDates(rule: RecurrenceRule, from: string, to: string): Generator<string> {
  if (rule.basis === "completion") {
    if (rule.nominalDate >= from && rule.nominalDate <= to) yield rule.nominalDate;
    return;
  }
  const anchor = Temporal.PlainDate.from(rule.anchorDate);
  const start = Temporal.PlainDate.from(from > rule.anchorDate ? from : rule.anchorDate);
  if (rule.frequency === "weekdays") {
    for (let date = start; date.toString() <= to; date = date.add({ days: 1 })) {
      if (isWeekday(date)) yield date.toString();
    }
    return;
  }
  const interval = rule.interval ?? 1;
  const unit = UNIT[rule.frequency];
  for (let step = Math.max(0, Math.floor(unitsSince(anchor, start, unit) / interval) - 1); ; step++) {
    const date = anchor.add({ [unit]: step * interval }).toString();
    if (date > to) return;
    if (date >= from) yield date;
  }
}

/** A rule that starts on `date`: a weekday series moves a weekend start to the next Monday. */
export function startRule(
  input: RecurrenceOptions & { frequency: Frequency }, date: string, time: string | null,
): RecurrenceRule {
  const anchorDate = firstOccurrenceDate(input.frequency, date);
  return { frequency: input.frequency, anchorDate, nominalDate: anchorDate, time, ...recurrenceOptions(input) };
}

/** The options of a rule as an edit sends them, to keep them when only the date or time changes. */
export function ruleOptions({ interval, basis, endsAtDeadline }: RecurrenceOptions): RecurrenceOptions {
  return { ...interval && { interval }, ...basis && { basis }, ...endsAtDeadline && { endsAtDeadline } };
}
