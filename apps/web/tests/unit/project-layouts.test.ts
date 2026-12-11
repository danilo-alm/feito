import { describe, expect, it } from "vitest";
import type { TaskItem } from "@feito/core/types";
import { CALENDAR_HOUR, calendarBlocks, calendarDrop, calendarDropTime, calendarOrder, calendarWeekStart } from "@feito/ui/components/calendar";
import { sortSiblings, tableRows } from "@feito/ui/components/project-table";

function task(id: string, extra: Partial<TaskItem> = {}): TaskItem {
  return {
    id, revision: 1, title: id, descriptionExcerpt: null, priority: 4, status: "active", completedAt: null, dueDate: null,
    dueTime: null, durationMinutes: null, deadline: null, overdue: false, recurrence: null, occurrenceId: null, projectId: "p", sectionId: null, parentId: null,
    childIds: [], subtasks: { total: 0, completed: 0 }, labels: [], attachmentCount: 0, ...extra,
  };
}

describe("calendário do projeto", () => {
  it("começa no domingo mesmo quando a semana cruza o mês ou o ano", () => {
    expect(calendarWeekStart("2026-11-25")).toBe("2026-11-22");
    expect(calendarWeekStart("2027-01-01")).toBe("2026-12-27");
    expect(calendarWeekStart("2026-08-01")).toBe("2026-07-26");
  });

  it("ordena o dia com as tarefas sem horário antes das que têm horário", () => {
    const list = [
      task("tarde", { dueTime: "16:30" }), task("manha", { dueTime: "09:00" }), task("p3", { priority: 3 }),
      task("feita", { priority: 1, status: "completed" }), task("p1", { priority: 1 }),
    ];
    expect([...list].sort(calendarOrder).map(({ id }) => id)).toEqual(["p1", "p3", "feita", "manha", "tarde"]);
  });

  it("calcula a data e o horário gravados por um arraste", () => {
    const dated = { dueDate: "2026-11-22", dueTime: "10:15" };
    expect(calendarDrop(dated, { date: "2026-11-23", time: "14:00" })).toEqual({ dueDate: "2026-11-23", dueTime: "14:00" });
    expect(calendarDrop(dated, { date: "2026-11-22", time: "10:15" })).toBeNull();
    expect(calendarDrop(dated, { date: "2026-11-22", time: "10:30" })).toEqual({ dueDate: "2026-11-22", dueTime: "10:30" });
    expect(calendarDrop(dated, { date: "2026-11-22", time: null })).toEqual({ dueDate: "2026-11-22", dueTime: null });
  });

  it("converte a altura solta na coluna do dia em horário, de 15 em 15 minutos", () => {
    expect(calendarDropTime(9 * CALENDAR_HOUR)).toBe("09:00");
    expect(calendarDropTime(9.25 * CALENDAR_HOUR + 3)).toBe("09:15");
    expect(calendarDropTime(9.4 * CALENDAR_HOUR)).toBe("09:30");
    // Fora da grade, o horário fica no primeiro ou no último passo do dia.
    expect(calendarDropTime(-40)).toBe("00:00");
    expect(calendarDropTime(25 * CALENDAR_HOUR)).toBe("23:45");
  });

  it("dimensiona blocos pela duração e divide a largura somente quando eles se sobrepõem", () => {
    const [long, overlapping, after, overnight] = calendarBlocks([
      task("long", { dueTime: "09:00", durationMinutes: 120 }),
      task("overlapping", { dueTime: "10:00", durationMinutes: 15 }),
      task("after", { dueTime: "11:00" }),
      task("overnight", { dueTime: "23:30", durationMinutes: 90 }),
    ], 7).map(({ style }) => style);

    expect(long).toMatchObject({ top: 2 * CALENDAR_HOUR, height: 2 * CALENDAR_HOUR, width: "calc(100% / 2 - 6px)" });
    expect(overlapping).toMatchObject({ height: CALENDAR_HOUR / 2, width: long.width, left: "calc(100% * 1 / 2 + 3px)" });
    expect(after).toMatchObject({ height: CALENDAR_HOUR / 2, width: "calc(100% / 1 - 6px)" });
    expect(overnight.height).toBe(CALENDAR_HOUR / 2);
  });
});

describe("tabela do projeto", () => {
  const list = [
    task("b", { title: "banana", priority: 2, dueDate: "2026-11-25" }),
    task("a", { title: "Abacate", priority: 3 }),
    task("c", { title: "caju", priority: 1, dueDate: "2026-11-23", dueTime: "09:00" }),
    task("d", { title: "damasco", priority: 4, dueDate: "2026-11-23" }),
  ];
  const ids = (tasks: TaskItem[]) => tasks.map(({ id }) => id);

  it("mantém a ordem da resposta sem ordenação de coluna", () => {
    expect(ids(sortSiblings(list, null))).toEqual(["b", "a", "c", "d"]);
  });

  it("ordena por título, prioridade e data, com Sem data no fim nos dois sentidos", () => {
    expect(ids(sortSiblings(list, { key: "title", dir: "asc" }))).toEqual(["a", "b", "c", "d"]);
    expect(ids(sortSiblings(list, { key: "priority", dir: "asc" }))).toEqual(["c", "b", "a", "d"]);
    expect(ids(sortSiblings(list, { key: "date", dir: "asc" }))).toEqual(["c", "d", "b", "a"]);
    expect(ids(sortSiblings(list, { key: "date", dir: "desc" }))).toEqual(["b", "d", "c", "a"]);
  });

  it("mantém cada subtarefa logo abaixo da tarefa-mãe ao ordenar", () => {
    const parent = task("pai", { title: "Zebra", childIds: ["f2", "f1"] });
    const tasks = new Map([
      parent, task("outra", { title: "Abelha" }),
      task("f1", { title: "a filha", parentId: "pai" }), task("f2", { title: "b filha", parentId: "pai" }),
    ].map((item) => [item.id, item]));
    const roots = [parent, tasks.get("outra")!];
    expect(tableRows(roots, tasks, null).map(({ task, depth }) => `${task.id}:${depth}`)).toEqual(["pai:0", "f2:1", "f1:1", "outra:0"]);
    expect(tableRows(roots, tasks, { key: "title", dir: "asc" }).map(({ task }) => task.id)).toEqual(["outra", "pai", "f1", "f2"]);
  });
});
