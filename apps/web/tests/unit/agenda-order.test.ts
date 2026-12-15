import { describe, expect, it } from "vitest";
import { collectToday, nearDeadlineLimit } from "@feito/core/domain/agenda";
import type { Task } from "@feito/core/domain/product";

const today = "2026-12-15";

function task(id: string, data: { dueDate?: string | null; dueTime?: string | null; deadline?: string | null; priority?: number }) {
  return {
    id, projectId: "inbox", sectionId: null, parentId: null, occurrenceId: null,
    data: { completedAt: null, dueDate: null, dueTime: null, deadline: null, priority: 4, ...data },
  } as unknown as Task;
}

const ids = (tasks: Task[]) => tasks.map(({ id }) => id);

describe("ordem de Hoje e Em breve", () => {
  it("considera próximo o prazo de até 7 dias depois de hoje", () => {
    expect(nearDeadlineLimit(today)).toBe("2026-12-22");
  });

  it("põe à frente as tarefas com prazo passado ou próximo, o mais cedo primeiro", () => {
    const { today: list } = collectToday([
      task("sem-prazo-cedo", { dueDate: today, dueTime: "08:00", priority: 1 }),
      task("prazo-distante", { dueDate: today, deadline: "2027-01-30", priority: 1 }),
      task("prazo-em-5-dias", { dueDate: today, deadline: "2026-12-20" }),
      task("prazo-hoje", { deadline: today }),
      task("prazo-no-limite", { dueDate: today, deadline: "2026-12-22" }),
      task("sem-prazo", { dueDate: today }),
    ], today, "UTC", false);
    expect(ids(list)).toEqual(["prazo-hoje", "prazo-em-5-dias", "prazo-no-limite", "sem-prazo-cedo", "prazo-distante", "sem-prazo"]);
  });

  it("lista pela data mais cedo entre Data e Prazo e mantém o prazo vencido à frente nas atrasadas do mesmo dia", () => {
    const { overdue, today: list } = collectToday([
      task("data-ontem", { dueDate: "2026-12-14", dueTime: "07:00" }),
      task("prazo-ontem", { dueDate: "2026-12-14", deadline: "2026-12-14" }),
      task("data-anteontem", { dueDate: "2026-12-13" }),
      task("prazo-antecipa", { dueDate: "2026-12-30", deadline: today }),
      task("data-futura", { dueDate: "2026-12-30" }),
    ], today, "UTC", false);
    expect(ids(overdue)).toEqual(["data-anteontem", "prazo-ontem", "data-ontem"]);
    expect(ids(list)).toEqual(["prazo-antecipa"]);
  });
});
