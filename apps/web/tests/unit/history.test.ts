import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { weekdayPace } from "@feito/core/domain/history";
import { handleLocal, newWorkspace, type Workspace } from "@feito/core/product/local-executor";
import { exportDocument } from "@feito/core/portability/export";
import { portableDocument } from "@feito/core/portability/document";
import { asProduct } from "@feito/core/product/local-workspace";
import type { Activity, CompletedPage, PostponedPage, TaskDetail, TaskHistory } from "@feito/core/types";

// Sexta-feira, 4 de dezembro de 2026, ao meio-dia em Maceió.
const NOW = "2026-12-04T15:00:00Z";
let workspace: Workspace;

async function call<T>(method: string, path: string, body?: unknown, authoredAt = NOW) {
  const result = await handleLocal(workspace, { method, path, body, authoredAt });
  workspace = result.workspace;
  expect(result.status, JSON.stringify(result.body)).toBeLessThan(400);
  return result.body as T;
}
const create = (body: object) => call<TaskDetail>("POST", "/tasks", body);
const read = (id: string) => call<TaskDetail>("GET", `/tasks/${id}`);
const move = async (id: string, dueDate: string | null) =>
  call<TaskDetail>("PATCH", `/tasks/${id}`, { revision: (await read(id)).revision, dueDate });
const complete = async (id: string, at = NOW) => {
  const { revision, occurrenceId } = await read(id);
  await call("POST", `/tasks/${id}/complete`, { revision, occurrenceId: occurrenceId ?? undefined }, at);
  return occurrenceId;
};
const stored = (id: string) => workspace.tasks.find((task) => task.id === id)!.data.postponements;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
  workspace = newWorkspace();
  workspace.preferences.timezone = "America/Maceio";
});
afterEach(() => vi.useRealTimers());

describe("adiamentos", () => {
  it("conta só a mudança para um dia posterior e desfaz ao voltar para a data anterior", async () => {
    const { id } = await create({ title: "Dentista" });
    await move(id, "2026-12-07");
    expect(stored(id)).toBeUndefined();
    await move(id, "2026-12-10");
    await move(id, "2026-12-14");
    expect(stored(id)).toEqual([
      { from: "2026-12-07", to: "2026-12-10", at: NOW }, { from: "2026-12-10", to: "2026-12-14", at: NOW },
    ]);
    await move(id, "2026-12-10");
    expect(stored(id)).toHaveLength(1);
    await move(id, "2026-12-08");
    expect(stored(id)).toHaveLength(1);
    await move(id, null);
    await move(id, "2026-12-20");
    expect(stored(id)).toHaveLength(1);
  });

  it("lista as tarefas abertas com dois adiamentos ou mais, da mais adiada para a menos", async () => {
    const [once, twice, thrice, done] = await Promise.resolve([
      await create({ title: "Uma", dueDate: "2026-12-05" }), await create({ title: "Duas", dueDate: "2026-12-05" }),
      await create({ title: "Três", dueDate: "2026-12-05" }), await create({ title: "Feita", dueDate: "2026-12-05" }),
    ]);
    for (const [task, times] of [[once, 1], [twice, 2], [thrice, 3], [done, 2]] as const) {
      for (let day = 1; day <= times; day++) await move(task.id, `2026-12-1${day}`);
    }
    await complete(done.id);
    const page = await call<PostponedPage>("GET", "/views/postponed");
    expect(page.tasks.map(({ task, postponements }) => [task.title, postponements.length])).toEqual([["Três", 3], ["Duas", 2]]);
    expect(page.tasks[0].task.origin).toMatchObject({ isInbox: true });
    const completed = await call<CompletedPage>("GET", "/views/completed?from=2026-12-04&to=2026-12-04");
    expect(completed.entries).toMatchObject([{ title: "Feita", postponed: 2 }]);
  });

  it("acompanha a ocorrência concluída de uma recorrente e volta ao desfazer", async () => {
    const { id } = await create({ title: "Regar", dueDate: "2026-12-02", recurrence: { frequency: "weekly" } });
    await move(id, "2026-12-04");
    const occurrenceId = await complete(id);
    expect(stored(id)).toBeUndefined();
    expect(workspace.occurrences[0].data.postponements).toHaveLength(1);
    await call("POST", `/tasks/${id}/undo-completion`, { revision: (await read(id)).revision, occurrenceId, completedChildIds: [] });
    expect(stored(id)).toHaveLength(1);
    expect(workspace.occurrences).toHaveLength(0);
  });

  it("entra no backup", async () => {
    const { id } = await create({ title: "Dentista", dueDate: "2026-12-07" });
    await move(id, "2026-12-10");
    const { document } = exportDocument(asProduct(workspace), workspace.preferences, workspace.occurrences);
    expect(portableDocument.parse(document).tasks.find(({ title }) => title === "Dentista")?.postponements).toHaveLength(1);
  });
});

describe("histórico de conclusões", () => {
  it("agrupa por dia no fuso da conta e separa as recorrentes", async () => {
    const single = await create({ title: "Avulsa" });
    const daily = await create({ title: "Alongar", dueDate: "2026-12-03", recurrence: { frequency: "daily" } });
    // 1h do dia 4 em UTC ainda é dia 3 em Maceió.
    await complete(single.id, "2026-12-04T01:00:00Z");
    await complete(daily.id, "2026-12-04T10:00:00Z");
    const activity = await call<Activity>("GET", "/views/activity");
    expect(activity).toMatchObject({ referenceDate: "2026-12-04", start: "2025-12-01" });
    expect(activity.days.map(({ daily }) => daily)).toEqual([0, 1]);
    expect(activity.days.map(({ date, count, recurring }) => [date, count, recurring])).toEqual([["2026-12-03", 1, 0], ["2026-12-04", 1, 1]]);
    const { entries } = await call<CompletedPage>("GET", "/views/completed?from=2026-12-03&to=2026-12-04");
    expect(entries.map(({ title, date }) => [title, date])).toEqual([["Alongar", "2026-12-04"], ["Avulsa", "2026-12-03"]]);
    expect(entries[0].recurrence).toEqual({ frequency: "daily" });
  });

  it("mantém as conclusões de um projeto arquivado", async () => {
    const project = await call<{ id: string; revision: number }>("POST", "/projects", { name: "Reforma" });
    const task = await create({ title: "Pintar", projectId: project.id });
    await complete(task.id);
    const { revision } = workspace.projects.find(({ id }) => id === project.id)!;
    await call("POST", `/projects/${project.id}/archive`, { revision });
    const activity = await call<Activity>("GET", "/views/activity");
    expect(activity.days).toMatchObject([{ projectId: project.id, count: 1 }]);
    expect(activity.projects.find(({ id }) => id === project.id)).toMatchObject({ name: "Reforma", archived: true });
  });

  it("recusa períodos invertidos ou acima de 31 dias", async () => {
    for (const range of ["from=2026-12-04&to=2026-12-03", "from=2026-11-01&to=2026-12-02", "from=ontem&to=hoje"]) {
      expect((await handleLocal(workspace, { method: "GET", path: `/views/completed?${range}` })).status).toBe(422);
    }
  });

  it("marca atrasos e semanas puladas de uma recorrente semanal", async () => {
    const { id } = await create({ title: "Regar", dueDate: "2026-11-04", recurrence: { frequency: "weekly" } });
    await complete(id, "2026-11-04T15:00:00Z");
    // A de 11/11 foi feita no dia 13; a de 18/11 ficou aberta até o dia 27, quando a de 25/11 já tinha passado.
    await complete(id, "2026-11-13T15:00:00Z");
    await complete(id, "2026-11-27T15:00:00Z");
    const { slots, frequency } = await call<TaskHistory>("GET", `/tasks/${id}/history`);
    expect(frequency).toBe("weekly");
    expect(slots.map(({ date, state, daysLate }) => [date, state, daysLate])).toEqual([
      ["2026-11-04", "done", 0], ["2026-11-11", "late", 2], ["2026-11-18", "late", 9], ["2026-11-25", "missed", 0], ["2026-12-02", "pending", 0],
    ]);
  });

  it("conta a recorrente diária no dia em que foi feita", async () => {
    const { id } = await create({ title: "Alongar", dueDate: "2026-12-01", recurrence: { frequency: "daily" } });
    await complete(id, "2026-12-01T15:00:00Z");
    await complete(id, "2026-12-03T15:00:00Z");
    const { slots } = await call<TaskHistory>("GET", `/tasks/${id}/history`);
    expect(slots.map(({ date, state }) => [date, state])).toEqual([
      ["2026-12-01", "done"], ["2026-12-02", "missed"], ["2026-12-03", "done"], ["2026-12-04", "pending"],
    ]);
  });
});

describe("ritmo por dia da semana", () => {
  const day = (date: string, count: number, daily = 0) => ({ date, count, projectId: "p", recurring: daily, daily });

  it("usa as últimas oito semanas completas, sem o dia de hoje", () => {
    const days = [day("2026-10-09", 8), day("2026-11-27", 8), day("2026-12-03", 16), day("2026-12-04", 50), day("2026-10-08", 90)];
    const pace = weekdayPace({ days, referenceDate: "2026-12-04" })!;
    expect(pace.byWeekday).toEqual([0, 0, 0, 0, 2, 2, 0]);
    expect(pace.week).toBe(4);
  });

  it("deixa as tarefas diárias fora do ritmo", () => {
    const days = [day("2026-10-08", 1), day("2026-11-27", 24, 8)];
    expect(weekdayPace({ days, referenceDate: "2026-12-04" })!.byWeekday[5]).toBe(2);
  });

  it("não estima com menos de três semanas de histórico", () => {
    expect(weekdayPace({ days: [day("2026-11-20", 5)], referenceDate: "2026-12-04" })).toBeNull();
    expect(weekdayPace({ days: [], referenceDate: "2026-12-04" })).toBeNull();
  });
});
