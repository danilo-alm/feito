import { describe, expect, it, vi } from "vitest";
import type { CompleteResponse, MoveResponse, Navigation, ProjectPage, Section, TaskDetail, TodayView } from "@feito/core/types";
import { toolList } from "@feito/core/mcp/tools";
import { snapshotPayloadForWorkspace } from "@feito/core/product/changeset";
import { createDesktop, type Bridge } from "../data/desktop";
import { newWorkspace } from "../data/local";
import { memoryDesktopBridge } from "../data/memory-bridge";
import { createToolHandler } from "./handler";

async function memoryBridge(): Promise<Bridge> {
  const { bridge } = memoryDesktopBridge(async () => { throw new Error("Sem servidor neste teste."); });
  const workspace = newWorkspace();
  await bridge.writeSpace(null, {
    kind: "init", localId: workspace.projects[0].id, snapshot: snapshotPayloadForWorkspace(workspace),
  });
  return bridge;
}

async function setup() {
  const desktop = createDesktop(await memoryBridge(), () => undefined);
  await desktop.initialize();
  const onChange = vi.fn();
  const handle = createToolHandler(desktop, onChange);
  const call = async <T>(name: string, args?: object) => {
    const { content, isError } = await handle({ name, arguments: args });
    return { isError, body: JSON.parse(content[0].text) as T & { workspace: string } };
  };
  return { desktop, onChange, handle, call };
}

describe("ferramentas MCP", () => {
  it("mantém as definições embutidas no executável iguais às do app", async () => {
    await expect(JSON.stringify(toolList(), null, 2) + "\n").toMatchFileSnapshot("./tools.json");
  });

  it("cria, consulta, edita e conclui uma tarefa no espaço local", async () => {
    const { call, onChange } = await setup();
    const { body: { referenceDate, inbox } } = await call<Navigation>("list_projects");
    const { body: created } = await call<TaskDetail>("create_task", {
      title: "Comprar café", description: "Em grãos", dueDate: referenceDate, priority: 1,
    });
    expect(created).toMatchObject({ workspace: "local", title: "Comprar café", priority: 1, projectId: inbox.projectId });
    expect(onChange).toHaveBeenCalledTimes(1);

    const { body: today } = await call<TodayView>("get_today", { includeCompleted: true });
    expect(today.today.map(({ id }) => id)).toEqual([created.id]);
    expect((await call<{ results: TaskDetail[] }>("search_tasks", { text: "cafe" })).body.results).toHaveLength(1);
    expect((await call("get_upcoming")).isError).toBeUndefined();
    expect((await call("get_project", { projectId: inbox.projectId })).isError).toBeUndefined();
    expect(onChange).toHaveBeenCalledTimes(1);

    // A revisão vem da tarefa atual, sem que o modelo precise informá-la.
    await call("edit_task", { taskId: created.id, title: "Comprar café moído" });
    await call("edit_task", { taskId: created.id, dueDate: null });
    expect((await call<TaskDetail>("get_task", { taskId: created.id })).body)
      .toMatchObject({ title: "Comprar café moído", description: "Em grãos", dueDate: null });

    expect((await call<CompleteResponse>("complete_task", { taskId: created.id })).body.task.status).toBe("completed");
    expect(onChange).toHaveBeenCalledTimes(4);
  });

  it("cria seções e move tarefas entre elas e sob outra tarefa", async () => {
    const { desktop, call, onChange } = await setup();
    const response = await desktop.fetch("/api/v1/projects", { method: "POST", body: JSON.stringify({ name: "Casa" }) });
    const { id: projectId } = await response.json() as { id: string };
    const { body: later } = await call<Section>("create_section", { projectId, name: "Depois" });
    const { body: first } = await call<Section>("create_section", { projectId, name: "Agora", beforeSectionId: later.id });
    expect(first).toMatchObject({ workspace: "local", name: "Agora", description: "" });
    expect((await call<ProjectPage>("get_project", { projectId })).body.sections.map(({ name }) => name)).toEqual(["Agora", "Depois"]);
    const { body: inbox } = await call<Navigation>("list_projects");
    expect((await call("create_section", { projectId: inbox.inbox.projectId, name: "Nada" })).isError).toBe(true);

    const { body: parent } = await call<TaskDetail>("create_task", { title: "Pintar", projectId, sectionId: first.id });
    const { body: task } = await call<TaskDetail>("create_task", { title: "Comprar tinta", projectId, sectionId: later.id });
    const { body: nested } = await call<MoveResponse>("move_task", {
      taskId: task.id, target: { type: "position", projectId, sectionId: first.id, parentId: parent.id },
    });
    expect(nested.task).toMatchObject({ sectionId: first.id, parentId: parent.id });
    const { body: promoted } = await call<MoveResponse>("move_task", { taskId: task.id, target: { type: "promote" } });
    expect(promoted.task).toMatchObject({ parentId: null });
    const { body: placed } = await call<MoveResponse>("move_task", {
      taskId: task.id, target: { type: "position", projectId, sectionId: first.id, parentId: null, beforeId: parent.id },
    });
    expect(placed.groups.find((group) => group.sectionId === first.id && group.parentId === null)?.orderedIds)
      .toEqual([task.id, parent.id]);
    expect(onChange).toHaveBeenCalledTimes(7);
  });

  it("não conclui a ocorrência seguinte quando a chamada se repete", async () => {
    const { call } = await setup();
    const { body: { referenceDate } } = await call<Navigation>("list_projects");
    const { body: task } = await call<TaskDetail>("create_task", {
      title: "Regar plantas", recurrence: { frequency: "daily", anchorDate: referenceDate },
    });
    expect((await call("complete_task", { taskId: task.id })).isError).toBe(true);
    const occurrence = { taskId: task.id, occurrenceId: task.occurrenceId };
    const { body: first } = await call<CompleteResponse>("complete_task", occurrence);
    expect(first.task.dueDate! > referenceDate).toBe(true);
    const { body: repeated } = await call<CompleteResponse>("complete_task", occurrence);
    expect(repeated).toMatchObject({ alreadyProcessed: true, task: { dueDate: first.task.dueDate } });
  });

  it("pede confirmação para concluir subtarefas abertas", async () => {
    const { call } = await setup();
    const { body: parent } = await call<TaskDetail>("create_task", { title: "Viagem" });
    await call("create_task", { title: "Passagens", parentId: parent.id });
    expect((await call("complete_task", { taskId: parent.id }))).toMatchObject({
      isError: true, body: { error: { code: "HAS_ACTIVE_CHILDREN" } },
    });
    expect((await call("complete_task", { taskId: parent.id, includeChildren: true })).isError).toBeUndefined();
  });

  it("recusa chamadas inválidas, espaço fechado e troca de espaço durante a ação", async () => {
    const { desktop, call, onChange } = await setup();
    expect((await call("toString")).isError).toBe(true);
    expect((await call("create_task", { title: "", extra: 1 })).isError).toBe(true);
    const { body: task } = await call<TaskDetail>("create_task", { title: "Original" });
    onChange.mockClear();

    let reads = 0;
    const fetch = vi.fn(desktop.fetch);
    const switching = createToolHandler({
      fetch,
      getStatus: () => reads++ < 2 ? desktop.getStatus() : {
        ...desktop.getStatus(), active: "server",
        server: { origin: "https://feito.example.com", email: "", pending: 0, syncPaused: false },
      },
    }, onChange);
    expect((await switching({ name: "edit_task", arguments: { taskId: task.id, title: "Outra" } })).isError).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();

    await desktop.deleteLocal();
    expect((await call("get_today")).isError).toBe(true);
  });
});
