import { Temporal } from "@js-temporal/polyfill";
import { civilDateIn, historySlots, historyStart } from "../domain/history";
import { compareProjects, isActive } from "../domain/product";
import { countsDays, recurrenceSummary } from "../domain/recurrence";
import type { Activity, ActivityDay, CompletedEntry, CompletedPage, PostponedPage, TaskHistory } from "../types";
import { taskItemsWithOrigin } from "./product-dto";
import { validation } from "./product-rules";
import type { HistoryView, ProductPort } from "./port";

const DAY = 86_400_000;
const MAX_RANGE_DAYS = 31;
const MIN_POSTPONEMENTS = 2;

/** Every completion of the account: single tasks, subtasks and each occurrence of recurring tasks. */
export function* historyCompletions({ tasks, occurrences }: HistoryView): Generator<Omit<CompletedEntry, "date">> {
  for (const { id, projectId, data } of tasks.values()) {
    // A series that ended counts its last completion among the occurrences.
    if (data.completedAt === null || data.recurrenceRule) continue;
    yield {
      taskId: id, occurrenceId: null, title: data.title, projectId, completedAt: data.completedAt,
      recurrence: null, postponed: data.postponements?.length ?? 0,
    };
  }
  for (const { taskId, occurrenceId, data } of occurrences) {
    const task = tasks.get(taskId);
    if (!task) continue;
    const rule = task.data.recurrenceRule;
    yield {
      taskId, occurrenceId, title: task.data.title, projectId: task.projectId, completedAt: data.completedAt,
      recurrence: rule && recurrenceSummary(rule), postponed: data.postponements?.length ?? 0,
    };
  }
}

function* completedBetween(view: HistoryView, from: string, to: string): Generator<CompletedEntry> {
  const civil = civilDateIn(view.timezone);
  // One day of slack covers every time zone, so only candidates pay for the date conversion.
  const earliest = Date.parse(from) - DAY;
  const latest = Date.parse(to) + 2 * DAY;
  for (const entry of historyCompletions(view)) {
    const instant = Date.parse(entry.completedAt);
    if (instant < earliest || instant > latest) continue;
    const date = civil(entry.completedAt);
    if (date >= from && date <= to) yield { ...entry, date };
  }
}

export function createHistoryService<Access>({ readHistory, readTaskView }: Pick<ProductPort<Access>, "readHistory" | "readTaskView">) {
  async function getActivity(access: Access): Promise<Activity> {
    const view = await readHistory(access);
    const { referenceDate, timezone } = view;
    const start = historyStart(referenceDate);
    const days = new Map<string, ActivityDay>();
    for (const { date, projectId, occurrenceId, recurrence } of completedBetween(view, start, referenceDate)) {
      const key = `${date}:${projectId}`;
      const day = days.get(key) ?? { date, projectId, count: 0, recurring: 0, daily: 0 };
      day.count++;
      if (occurrenceId) day.recurring++;
      if (recurrence && countsDays(recurrence)) day.daily++;
      days.set(key, day);
    }
    const projects = [...view.projects.values()]
      .sort((a, b) => Number(b.isInbox) - Number(a.isInbox) || compareProjects(a, b))
      .map(({ id, isInbox, data: { name, color, icon, archived } }) => ({ id, name, color, icon, isInbox, archived }));
    return {
      referenceDate, timezone, start, projects,
      days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date) || a.projectId.localeCompare(b.projectId)),
    };
  }

  async function getCompleted(access: Access, from: string, to: string): Promise<CompletedPage> {
    const length = Temporal.PlainDate.from(from).until(to, { largestUnit: "days" }).days + 1;
    if (length < 1 || length > MAX_RANGE_DAYS) throw validation("to", "Informe um período de 1 a 31 dias.");
    const view = await readHistory(access);
    const entries = [...completedBetween(view, from, to)].sort((a, b) =>
      Date.parse(b.completedAt) - Date.parse(a.completedAt) || a.taskId.localeCompare(b.taskId));
    return { referenceDate: view.referenceDate, timezone: view.timezone, from, to, entries };
  }

  function getPostponed(access: Access): Promise<PostponedPage> {
    return readTaskView(access, { operation: "search", postponedOnly: true }, async (view) => {
      const tasks = [...view.candidates.values()]
        .filter((task) => isActive(task) && (task.data.postponements?.length ?? 0) >= MIN_POSTPONEMENTS)
        .sort((a, b) => b.data.postponements!.length - a.data.postponements!.length
          || a.data.title.localeCompare(b.data.title) || a.id.localeCompare(b.id));
      const items = taskItemsWithOrigin(await view.contextFor(tasks));
      return {
        referenceDate: view.referenceDate,
        tasks: tasks.map((task) => ({ task: items(task), postponements: task.data.postponements! })),
      };
    });
  }

  async function getTaskHistory(access: Access, id: string): Promise<TaskHistory> {
    const { tasks, occurrences, referenceDate, timezone } = await readHistory(access, id);
    const task = tasks.get(id)!;
    const start = historyStart(referenceDate);
    return {
      referenceDate, timezone, start, frequency: task.data.recurrenceRule?.frequency ?? null,
      slots: historySlots(task, occurrences, timezone, referenceDate, start),
    };
  }

  return { getActivity, getCompleted, getPostponed, getTaskHistory };
}
