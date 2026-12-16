import { Temporal } from "@js-temporal/polyfill";
import { agendaDate, isActive, type Task } from "./product";

/**
 * Days after the reference date within which a deadline counts as near: a week, the span Upcoming shows.
 * A task with a passed or near deadline goes ahead of the others in its day, the closest deadline first.
 */
export const NEAR_DEADLINE_DAYS = 7;

export function nearDeadlineLimit(reference: string) {
  return Temporal.PlainDate.from(reference).add({ days: NEAR_DEADLINE_DAYS }).toString();
}

/** Orders two deadlines for Today and Upcoming: passed or near ones first, earliest first; the rest tie. */
export function compareNearDeadline(a: string | null, b: string | null, limit: string) {
  const rank = (deadline: string | null) => deadline !== null && deadline <= limit ? deadline : "9999-99-99";
  return rank(a).localeCompare(rank(b));
}

/** Order inside a day of Today and Upcoming: near deadline, then time, priority and id. */
export function agendaComparator(reference: string) {
  const limit = nearDeadlineLimit(reference);
  return (a: Task, b: Task) => compareNearDeadline(a.data.deadline, b.data.deadline, limit)
    || (a.data.dueTime ?? "24:00").localeCompare(b.data.dueTime ?? "24:00")
    || a.data.priority - b.data.priority || a.id.localeCompare(b.id);
}

export function compareCompleted(a: Task, b: Task) {
  return Temporal.Instant.compare(b.data.completedAt!, a.data.completedAt!) || a.id.localeCompare(b.id);
}

export function completedOn(task: Task, date: string, timezone: string) {
  return task.data.completedAt !== null
    && Temporal.Instant.from(task.data.completedAt).toZonedDateTimeISO(timezone).toPlainDate().toString() === date;
}

export function collectToday(tasks: Iterable<Task>, date: string, timezone: string, includeCompleted: boolean) {
  const overdue: Task[] = [];
  const today: Task[] = [];
  const completedToday: Task[] = [];
  for (const task of tasks) {
    if (isActive(task)) {
      const due = agendaDate(task.data);
      if (due === null) continue;
      if (due < date) overdue.push(task);
      else if (due === date) today.push(task);
    } else if (includeCompleted && completedOn(task, date, timezone)) {
      completedToday.push(task);
    }
  }
  const byAgenda = agendaComparator(date);
  const byOverdue = (a: Task, b: Task) => (agendaDate(a.data) ?? "").localeCompare(agendaDate(b.data) ?? "") || byAgenda(a, b);
  return {
    overdue: overdue.sort(byOverdue),
    today: today.sort(byAgenda),
    completedToday: completedToday.sort(compareCompleted),
  };
}
