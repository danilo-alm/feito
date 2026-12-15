import { Temporal } from "@js-temporal/polyfill";
import { agendaComparator, collectToday } from "../domain/agenda";
import { agendaDate, isActive, type Task } from "../domain/product";
import { civilDate } from "../validation/product";
import { taskItemsWithOrigin } from "./product-dto";
import { validation } from "./product-rules";
import type { ProductPort } from "./port";

export function createAgendaService<Access>({ readTaskView }: Pick<ProductPort<Access>, "readTaskView">) {
  function getToday(access: Access, includeCompleted = false) {
    return readTaskView(access, { operation: "today", includeCompleted }, async (view) => {
      const { referenceDate, timezone } = view;
      const { overdue, today, completedToday } = collectToday(view.candidates.values(), referenceDate, timezone, includeCompleted);
      const product = await view.contextFor([...overdue, ...today, ...completedToday]);
      const items = taskItemsWithOrigin(product);
      return {
        referenceDate,
        timezone,
        overdue: overdue.map(items),
        today: today.map(items),
        ...(includeCompleted ? { completedToday: completedToday.map(items) } : {}),
      };
    });
  }

  function getUpcoming(access: Access, requestedStart?: string) {
    return readTaskView(access, { operation: "upcoming", start: requestedStart }, async (view) => {
      const tomorrow = Temporal.PlainDate.from(view.referenceDate).add({ days: 1 }).toString();
      const start = requestedStart ?? tomorrow;
      if (start < tomorrow) throw validation("start", "Informe amanhã ou uma data posterior.");
      const first = Temporal.PlainDate.from(start);
      const dates = Array.from({ length: 7 }, (_, day) => first.add({ days: day }).toString());
      if (!civilDate.safeParse(dates[6]).success) throw validation("start", "O período excede o intervalo disponível.");

      const tasksByDate = new Map(dates.map((date) => [date, [] as Task[]]));
      for (const task of view.candidates.values()) {
        const date = agendaDate(task.data);
        if (isActive(task) && date) tasksByDate.get(date)?.push(task);
      }
      const byAgenda = agendaComparator(view.referenceDate);
      const product = await view.contextFor([...tasksByDate.values()].flat());
      const items = taskItemsWithOrigin(product);
      return {
        referenceDate: view.referenceDate,
        start,
        days: [...tasksByDate].map(([date, tasks]) => ({ date, tasks: tasks.sort(byAgenda).map(items) })),
      };
    });
  }

  return {
    getToday, getUpcoming,
  };
}
