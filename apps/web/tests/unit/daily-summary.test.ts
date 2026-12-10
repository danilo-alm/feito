import { describe, expect, it } from "vitest";
import { dailySummary, dailySummaryKind } from "@feito/core/domain/daily-summary";
import type { TaskItem } from "@feito/core/types";
import { deviceDay, summaryDue, summaryNotification } from "@feito/ui/client/daily-summary";

const today = "2026-12-10";
const task = (id: string, data: Partial<TaskItem> = {}) => ({
  id, title: `Tarefa ${id}`, status: "active", dueDate: null, dueTime: null, deadline: null, ...data,
}) as TaskItem;
const t = (message: string, values: readonly (string | number | null | undefined)[] = []) =>
  message.replace(/\{(\d+)\}/g, (_, index: string) => String(values[Number(index)]));

describe("resumo do dia", () => {
  it("põe o prazo antes da data planejada", () => {
    expect(dailySummaryKind({ dueDate: "2026-12-01", deadline: "2026-12-09" }, today)).toBe("deadlinePassed");
    expect(dailySummaryKind({ dueDate: "2026-12-01", deadline: today }, today)).toBe("deadlineToday");
    expect(dailySummaryKind({ dueDate: "2026-12-01", deadline: "2026-12-20" }, today)).toBe("overdue");
    expect(dailySummaryKind({ dueDate: today, deadline: "2026-12-20" }, today)).toBe("today");
    expect(dailySummaryKind({ dueDate: null, deadline: null }, today)).toBeNull();
  });

  it("conta cada tarefa ativa uma vez, da mais urgente para a menos", () => {
    const summary = dailySummary({
      referenceDate: today,
      overdue: [task("a", { dueDate: "2026-12-08" }), task("b", { deadline: "2026-12-09" })],
      today: [task("c", { dueDate: today }), task("d", { deadline: today }), task("d", { deadline: today }),
        task("e", { dueDate: today, status: "completed" })],
    });
    expect(summary.counts).toEqual({ deadlinePassed: 1, deadlineToday: 1, overdue: 1, today: 1 });
    expect(summary.tasks.map(({ task }) => task.id)).toEqual(["b", "d", "a", "c"]);
  });

  it("resume várias tarefas e nomeia uma tarefa sozinha", () => {
    const many = dailySummary({ referenceDate: today, overdue: [task("a", { dueDate: "2026-12-08" }), task("b", { dueDate: "2026-12-07" })],
      today: [task("c", { deadline: today })] });
    expect(summaryNotification(many, t, "24h")).toEqual({ title: "Resumo do dia", body: "1 com prazo hoje · 2 atrasadas" });
    const one = dailySummary({ referenceDate: today, overdue: [], today: [task("c", { dueDate: today, dueTime: "14:30" })] });
    expect(summaryNotification(one, t, "24h")).toEqual({ title: "Tarefa c", body: "Hoje às 14:30" });
    expect(summaryNotification(dailySummary({ referenceDate: today, overdue: [], today: [] }), t, "24h")).toBeNull();
  });

  it("sai uma vez por dia, a partir da hora escolhida", () => {
    const morning = new Date(2026, 11, 10, 8, 59);
    const later = new Date(2026, 11, 10, 9, 0);
    expect(summaryDue(morning, 9, null)).toBe(false);
    expect(summaryDue(later, 9, null)).toBe(true);
    expect(summaryDue(later, 9, deviceDay(later))).toBe(false);
    expect(summaryDue(new Date(2026, 11, 11, 23, 0), 9, deviceDay(later))).toBe(true);
  });
});
