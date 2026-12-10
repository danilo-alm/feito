import type { TaskItem, TodayView } from "../types";

/**
 * Why a task is in the day's summary, from the most to the least urgent. A deadline counts before the
 * planned date: a task whose deadline passed or ends today says so, even when it was also planned earlier.
 */
export type DailySummaryKind = "deadlinePassed" | "deadlineToday" | "overdue" | "today";
export const DAILY_SUMMARY_KINDS: readonly DailySummaryKind[] = ["deadlinePassed", "deadlineToday", "overdue", "today"];

export function dailySummaryKind({ dueDate, deadline }: Pick<TaskItem, "dueDate" | "deadline">, today: string): DailySummaryKind | null {
  if (deadline !== null && deadline < today) return "deadlinePassed";
  if (deadline === today) return "deadlineToday";
  if (dueDate !== null && dueDate < today) return "overdue";
  if (dueDate === today) return "today";
  return null;
}

export type DailySummary = {
  counts: Record<DailySummaryKind, number>;
  /** Active tasks of the summary, most urgent first, each one once. */
  tasks: { task: TaskItem; kind: DailySummaryKind }[];
};

/** What the day holds: the overdue and today lists of the Today view, grouped by urgency. */
export function dailySummary(view: Pick<TodayView, "referenceDate" | "overdue" | "today">): DailySummary {
  const counts: Record<DailySummaryKind, number> = { deadlinePassed: 0, deadlineToday: 0, overdue: 0, today: 0 };
  const seen = new Set<string>();
  const tasks: DailySummary["tasks"] = [];
  for (const task of [...view.overdue, ...view.today]) {
    if (task.status !== "active" || seen.has(task.id)) continue;
    const kind = dailySummaryKind(task, view.referenceDate);
    if (!kind) continue;
    seen.add(task.id);
    counts[kind] += 1;
    tasks.push({ task, kind });
  }
  tasks.sort((a, b) => DAILY_SUMMARY_KINDS.indexOf(a.kind) - DAILY_SUMMARY_KINDS.indexOf(b.kind));
  return { counts, tasks };
}
