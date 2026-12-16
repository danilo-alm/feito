// Módulos de packages/ui/src/client que o web e o app nativo usam juntos: aqui ficam as regras que as duas
// interfaces precisam repetir igual.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectSummary, TaskItem, UpcomingView } from "@feito/core/types";

const mutations = vi.hoisted(() => ({
  completeTask: vi.fn(), undoTask: vi.fn(), reopenTask: vi.fn(), removeTask: vi.fn(), editTask: vi.fn(), duplicateTask: vi.fn(),
}));
vi.mock("@feito/ui/client/task-mutations", () => mutations);

const { setAmbience, setAmbienceFace, getAmbience, COZY_AMBIENCE } = await import("@feito/ui/client/ambience");
const { configureAmbienceSounds, onTaskReaction, playPokeSound, reactToTask } = await import("@feito/ui/client/ambience-events");
const { configureDeviceStorage } = await import("@feito/ui/client/device-storage");
const { ApiFailure } = await import("@feito/ui/client/api");
const { periodRange, weekStart } = await import("@feito/ui/client/dates");
const { greetingText } = await import("@feito/ui/client/greeting");
const { taskActions } = await import("@feito/ui/client/task-actions");
type TaskActionHost = Parameters<typeof taskActions>[0];
const { quickDates } = await import("@feito/ui/client/task-options");
const { parseAppearance } = await import("@feito/ui/client/themes");
const { projectTree } = await import("@feito/ui/client/tree");
const { upcomingScrollTarget } = await import("@feito/ui/client/upcoming");

const t = (message: string, values: readonly unknown[] = []) => message.replace(/\{(\d)\}/g, (_, index) => String(values[Number(index)]));
const task = (overrides: Partial<TaskItem> = {}) => ({
  id: "t1", title: "Ler", recurrence: null, subtasks: { total: 0, completed: 0 }, priority: 4, ...overrides,
}) as TaskItem;

function host() {
  const notices: unknown[] = [];
  const value = {
    t,
    taskContext: { reference: "2026-12-13", inboxId: "inbox" },
    run: (async (action, options = {}) => {
      const result = await action();
      notices.push(typeof options.success === "function" ? options.success(result) : options.success);
      return result;
    }) as TaskActionHost["run"],
    confirm: vi.fn(async () => true),
    toast: vi.fn(),
  };
  return { value, notices };
}

describe("ações de tarefa", () => {
  beforeEach(() => Object.values(mutations).forEach((mock) => mock.mockReset()));

  it("pergunta antes de concluir com subtarefas abertas e oferece Desfazer", async () => {
    const completed = { task: { status: "completed", revision: 4 }, previous: { recurrence: null, occurrenceId: null }, completedChildIds: ["c1"] };
    mutations.completeTask
      .mockRejectedValueOnce(new ApiFailure(409, "HAS_ACTIVE_CHILDREN", "", { activeChildCount: 1 }))
      .mockResolvedValueOnce(completed);
    const { value, notices } = host();

    await taskActions(value).complete(task());

    expect(value.confirm).toHaveBeenCalledWith(expect.objectContaining({ body: "“Ler” tem 1 subtarefa aberta. Elas serão concluídas juntas." }));
    expect(mutations.completeTask).toHaveBeenLastCalledWith(value.taskContext, expect.anything(), true);
    const notice = notices[0] as { message: string; action: { label: string; onClick: () => void } };
    expect(notice.message).toBe("Concluída com 1 subtarefa(s)");
    notice.action.onClick();
    await vi.waitFor(() => expect(mutations.undoTask).toHaveBeenCalledWith(value.taskContext, completed.previous,
      { revision: 4, occurrenceId: undefined, completedChildIds: ["c1"] }));
  });

  it("não tira a data de uma recorrente", async () => {
    const { value } = host();
    await taskActions(value).reschedule(task({ recurrence: { frequency: "daily", interval: 1 } as TaskItem["recurrence"] }), null);
    expect(value.toast).toHaveBeenCalledWith(expect.any(String), { bad: true });
    expect(mutations.editTask).not.toHaveBeenCalled();
  });

  it("só exclui depois da confirmação", async () => {
    const { value } = host();
    value.confirm.mockResolvedValueOnce(false);
    expect(await taskActions(value).remove(task())).toBe(false);
    mutations.removeTask.mockResolvedValueOnce(undefined);
    expect(await taskActions(value).remove(task())).toBe(true);
  });
});

describe("ambiente num armazenamento do aparelho", () => {
  it("lê e grava no armazenamento configurado e toca o som pelo tocador configurado", () => {
    const saved = new Map<string, string>([["feito:ambience", JSON.stringify({ sounds: false })]]);
    configureDeviceStorage({ getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => void saved.set(key, value) });
    const sounds: string[] = [];
    configureAmbienceSounds((sound) => sounds.push(sound));
    const reactions: string[] = [];
    const stop = onTaskReaction((reaction) => reactions.push(reaction));

    expect(getAmbience()).toEqual({ ...COZY_AMBIENCE, sounds: false });
    reactToTask("create");
    expect(sounds).toEqual([]);

    setAmbience({ sounds: true });
    expect(JSON.parse(saved.get("feito:ambience")!)).toMatchObject({ sounds: true });
    reactToTask("complete");
    playPokeSound();
    expect(sounds).toEqual(["complete", "poke"]);
    expect(reactions).toEqual(["create", "complete"]);
    stop();

    setAmbienceFace("classic");
    expect(getAmbience().face).toBe("classic");
    setAmbienceFace("cozy");
    expect(getAmbience().sounds).toBe(true);
  });
});

describe("ajudas das telas", () => {
  it("leva um dia vazio de Em breve ao próximo com tarefas, ou ao último", () => {
    const day = (date: string, tasks: number) => ({ date, tasks: Array.from({ length: tasks }) }) as UpcomingView["days"][number];
    const days = [day("2026-12-14", 1), day("2026-12-15", 0), day("2026-12-16", 0), day("2026-12-17", 2), day("2026-12-18", 0)];
    expect(upcomingScrollTarget(days, "2026-12-15")).toBe("2026-12-17");
    expect(upcomingScrollTarget(days, "2026-12-14")).toBe("2026-12-14");
    expect(upcomingScrollTarget(days, "2026-12-18")).toBe("2026-12-17");
    expect(upcomingScrollTarget([day("2026-12-14", 0)], "2026-12-14")).toBeUndefined();
  });

  it("dá a semana de segunda a domingo e o mês inteiro", () => {
    expect(weekStart("2026-12-13")).toBe("2026-12-07");
    expect(periodRange("week", "2026-12-13")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(periodRange("month", "2026-02-10")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });

  it("põe os subprojetos sob o pai, e os órfãos na raiz", () => {
    const project = (id: string, parentId: string | null) => ({ id, parentId }) as ProjectSummary;
    expect(projectTree([project("a", null), project("b", "a"), project("c", "sumiu")]).map(({ project: { id }, depth }) => [id, depth]))
      .toEqual([["a", 0], ["b", 1], ["c", 0]]);
  });

  it("cumprimenta pelo nome quando houver", () => {
    expect(greetingText("morning", "Ana", t)).toBe("Bom dia, Ana.");
    expect(greetingText("night", undefined, t)).toBe("Boa noite.");
  });

  it("oferece hoje, amanhã, o fim de semana e a próxima semana", () => {
    expect(quickDates("2026-12-09").map(({ key, date }) => [key, date]))
      .toEqual([["today", "2026-12-09"], ["tomorrow", "2026-12-10"], ["weekend", "2026-12-12"], ["nextWeek", "2026-12-14"]]);
  });

  it("descarta campo a campo a aparência que não reconhece", () => {
    expect(parseAppearance("{corrompido")).toEqual({ theme: "system" });
    expect(parseAppearance(JSON.stringify({ theme: "dark", darkTheme: "nord", lightTheme: "sumiu", accent: "#12AB34", fontSize: 16 })))
      .toMatchObject({ theme: "dark", darkTheme: "nord", lightTheme: undefined, accent: "#12AB34", fontSize: 16 });
  });
});
