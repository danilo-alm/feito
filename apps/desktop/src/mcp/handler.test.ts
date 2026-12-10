import { describe, expect, it, vi } from "vitest";
import type {
  CompletedPage, CompleteResponse, Label, MoveResponse, Navigation, ProjectPage, ProjectSummary, ReopenResponse, Section, TaskAttachments, TaskComments,
  TaskDetail,
  TodayView,
} from "@feito/core/types";
import { toolList, type ToolPort } from "@feito/core/mcp/tools";
import { snapshotPayloadForWorkspace } from "@feito/core/product/changeset";
import { createDesktop, type Bridge } from "../data/desktop";
import { newWorkspace } from "../data/local";
import { memoryDesktopBridge } from "../data/memory-bridge";
import { createToolHandler } from "./handler";

async function memoryBridge(): Promise<Bridge> {
  const { bridge, files } = memoryDesktopBridge(async () => { throw new Error("Sem servidor neste teste."); });
  bridge.files = files();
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
  const reduceImage = vi.fn<ToolPort["reduceImage"]>().mockResolvedValue(null);
  const handle = createToolHandler(desktop, onChange, reduceImage);
  const call = async <T>(name: string, args?: object) => {
    const { content, isError } = await handle({ name, arguments: args });
    const [first, ...rest] = content;
    if (first.type !== "text") throw new Error("A resposta começa pelo JSON.");
    return { isError, body: JSON.parse(first.text) as T & { workspace: string }, extra: rest };
  };
  return { desktop, onChange, reduceImage, handle, call };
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

  it("lê uma seção com as descrições completas e várias tarefas numa chamada", async () => {
    const { desktop, call } = await setup();
    const response = await desktop.fetch("/api/v1/projects", { method: "POST", body: JSON.stringify({ name: "App" }) });
    const { id: projectId } = await response.json() as { id: string };
    const { body: section } = await call<Section>("create_section", { projectId, name: "Interface" });
    const long = "Detalhe ".repeat(60);
    const { body: first } = await call<TaskDetail>("create_task", { title: "Menu", description: long, projectId, sectionId: section.id });
    const { body: child } = await call<TaskDetail>("create_task", { title: "Ícone", description: "Ícone novo", parentId: first.id });
    const { body: outside } = await call<TaskDetail>("create_task", { title: "Fora", description: "Sem seção", projectId });

    type DescribedPage = Omit<ProjectPage, "tasks"> & { tasks: { id: string; description?: string; descriptionExcerpt?: string }[] };
    const { body: page } = await call<DescribedPage>("get_project", { projectId, sectionId: section.id, includeDescriptions: true });
    expect(page.sections.map(({ id }) => id)).toEqual([section.id]);
    expect(page.tasks.map(({ id, description }) => [id, description])).toEqual([[first.id, long], [child.id, "Ícone novo"]]);
    expect(page.tasks[0].descriptionExcerpt).toBeUndefined();
    expect(page).not.toHaveProperty("descriptionsOmitted");
    const { body: loose } = await call<DescribedPage>("get_project", { projectId, sectionId: null });
    expect(loose.tasks.map(({ id, descriptionExcerpt }) => [id, descriptionExcerpt])).toEqual([[outside.id, "Sem seção"]]);
    expect((await call("get_project", { projectId, sectionId: "00000000-0000-4000-8000-000000000000" })))
      .toMatchObject({ isError: true, body: { error: { code: "NOT_FOUND" } } });

    const missing = "00000000-0000-4000-8000-000000000001";
    const { body: batch } = await call<{ tasks: TaskDetail[]; notFound: string[] }>("get_tasks", {
      taskIds: [outside.id, missing, first.id, outside.id],
    });
    expect(batch.tasks.map(({ id, description }) => [id, description])).toEqual([[outside.id, "Sem seção"], [first.id, long]]);
    expect(batch.tasks[1].children.map(({ id }) => id)).toEqual([child.id]);
    expect(batch.notFound).toEqual([missing]);
    expect((await call("get_tasks", { taskIds: [] })).isError).toBe(true);
  });

  it("limita as descrições devolvidas pelo projeto e aponta as que ficaram de fora", async () => {
    const { call } = await setup();
    const { body: { inbox } } = await call<Navigation>("list_projects");
    const description = "x".repeat(10_000);
    const ids: string[] = [];
    for (let index = 0; index < 11; index++) {
      ids.push((await call<TaskDetail>("create_task", { title: `Tarefa ${index}`, description })).body.id);
    }
    const { body } = await call<Omit<ProjectPage, "tasks"> & { descriptionsOmitted: string[]; tasks: { id: string; description?: string }[] }>(
      "get_project", { projectId: inbox.projectId, includeDescriptions: true });
    expect(body.tasks.filter((task) => task.description !== undefined)).toHaveLength(10);
    expect(body.descriptionsOmitted).toHaveLength(1);
    expect(ids).toContain(body.descriptionsOmitted[0]);
  });

  it("comenta, reabre e cria projetos e etiquetas", async () => {
    const { call, onChange } = await setup();
    const { body: label } = await call<Label>("create_label", { name: "urgente" });
    const { body: project } = await call<ProjectSummary>("create_project", { name: "Mudança", color: null });
    expect(project).toMatchObject({ workspace: "local", name: "Mudança", icon: "hash", parentId: null });
    const { body: child } = await call<ProjectSummary>("create_project", { name: "Caixas", parentId: project.id });
    expect(child.parentId).toBe(project.id);
    const { body: task } = await call<TaskDetail>("create_task", { title: "Embalar", projectId: project.id, labelIds: [label.id] });
    expect(task.labels).toEqual([{ id: label.id, name: "urgente" }]);
    expect((await call("create_label", { name: "urgente" })).isError).toBe(true);

    await call("add_comment", { taskId: task.id, body: "Faltam *duas* caixas" });
    expect((await call<TaskComments>("get_comments", { taskId: task.id })).body.comments.map(({ body }) => body))
      .toEqual(["Faltam *duas* caixas"]);
    expect((await call<TaskDetail>("get_task", { taskId: task.id })).body.commentCount).toBe(1);

    await call("complete_task", { taskId: task.id });
    const { body: reopened } = await call<ReopenResponse>("reopen_task", { taskId: task.id });
    expect(reopened.task).toMatchObject({ id: task.id, status: "active", completedAt: null });
    expect(onChange).toHaveBeenCalledTimes(7);
  });

  it("edita projetos, seções e etiquetas sem pedir a revisão ao modelo", async () => {
    const { call } = await setup();
    const { body: project } = await call<ProjectSummary>("create_project", { name: "Casa" });
    const { body: parent } = await call<ProjectSummary>("create_project", { name: "Vida" });
    const { body: edited } = await call<ProjectSummary>("edit_project", {
      projectId: project.id, name: "Casa nova", description: "Mudança", color: "azul", parentId: parent.id,
    });
    expect(edited).toMatchObject({ name: "Casa nova", description: "Mudança", color: "azul", parentId: parent.id });
    expect((await call("edit_project", { projectId: project.id })).isError).toBe(true);

    const { body: section } = await call<Section>("create_section", { projectId: project.id, name: "Cozinha" });
    expect((await call<Section>("edit_section", { projectId: project.id, sectionId: section.id, name: "Copa" })).body)
      .toMatchObject({ name: "Copa", description: "" });
    expect((await call<Section>("edit_section", { projectId: project.id, sectionId: section.id, description: "Armários" })).body)
      .toMatchObject({ name: "Copa", description: "Armários" });
    expect((await call("edit_section", { projectId: parent.id, sectionId: section.id, name: "X" })))
      .toMatchObject({ isError: true, body: { error: { code: "NOT_FOUND" } } });

    const { body: label } = await call<Label>("create_label", { name: "urgente" });
    expect((await call<Label>("rename_label", { labelId: label.id, name: "agora" })).body).toMatchObject({ id: label.id, name: "agora" });
    expect((await call<Label>("rename_label", { labelId: label.id, name: "já" })).body.name).toBe("já");
    expect((await call("rename_label", { labelId: section.id, name: "x" })).isError).toBe(true);
  });

  it("desfaz a última conclusão de uma tarefa recorrente", async () => {
    const { call } = await setup();
    const { body: { referenceDate } } = await call<Navigation>("list_projects");
    const { body: task } = await call<TaskDetail>("create_task", {
      title: "Regar plantas", recurrence: { frequency: "daily", anchorDate: referenceDate },
    });
    const { body: done } = await call<CompleteResponse>("complete_task", { taskId: task.id, occurrenceId: task.occurrenceId });
    expect(done.task.dueDate).not.toBe(referenceDate);
    const { body: undone } = await call<{ task: TaskDetail }>("reopen_task", { taskId: task.id, occurrenceId: task.occurrenceId });
    expect(undone.task).toMatchObject({ dueDate: referenceDate, occurrenceId: task.occurrenceId });
    expect((await call("reopen_task", { taskId: task.id, occurrenceId: task.occurrenceId })))
      .toMatchObject({ isError: true, body: { error: { code: "UNDO_UNAVAILABLE" } } });
  });

  it("lista anexos e lê imagens e textos", async () => {
    const { desktop, call, reduceImage } = await setup();
    const { body: task } = await call<TaskDetail>("create_task", { title: "Com anexos" });
    const attach = async (name: string, type: string, body: BlobPart) => {
      const id = crypto.randomUUID();
      const response = await desktop.fetch(`/api/v1/tasks/${task.id}/attachments`, {
        method: "POST", body: new Blob([body]),
        headers: { "X-Attachment-Id": id, "X-File-Name": encodeURIComponent(name), "Content-Type": type },
      });
      expect(response.status).toBe(201);
      return id;
    };
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const image = await attach("tela.png", "image/png", png);
    const notes = await attach("notas.md", "text/markdown", "# Notas\nção");
    const audio = await attach("nota.m4a", "audio/mp4", "áudio");

    const { body: list } = await call<TaskAttachments>("get_attachments", { taskId: task.id });
    expect(list.attachments.map(({ id }) => id)).toEqual([image, notes, audio]);
    const read = await call<{ attachment: { name: string } }>("read_attachment", { taskId: task.id, attachmentId: image });
    expect(read.body.attachment.name).toBe("tela.png");
    expect(read.extra).toEqual([{ type: "image", mimeType: "image/png", data: btoa(String.fromCharCode(...png)) }]);
    expect(reduceImage).not.toHaveBeenCalled();
    expect((await call<{ text: string }>("read_attachment", { taskId: task.id, attachmentId: notes })).body.text).toBe("# Notas\nção");
    expect(await call("read_attachment", { taskId: task.id, attachmentId: audio }))
      .toMatchObject({ isError: true, body: { error: { code: "ATTACHMENT_NOT_READABLE" } } });
    const { body: other } = await call<TaskDetail>("create_task", { title: "Outra" });
    expect(await call("read_attachment", { taskId: other.id, attachmentId: image }))
      .toMatchObject({ isError: true, body: { error: { code: "NOT_FOUND" } } });
  });

  it("reduz imagens acima do limite antes de entregá-las", async () => {
    const { desktop, call, reduceImage } = await setup();
    const { body: task } = await call<TaskDetail>("create_task", { title: "Foto" });
    const photo = new Uint8Array(1024 * 1024 + 1).fill(7);
    const id = crypto.randomUUID();
    expect((await desktop.fetch(`/api/v1/tasks/${task.id}/attachments`, {
      method: "POST", body: new Blob([photo]),
      headers: { "X-Attachment-Id": id, "X-File-Name": "foto.jpg", "Content-Type": "image/jpeg" },
    })).status).toBe(201);

    expect(await call("read_attachment", { taskId: task.id, attachmentId: id }))
      .toMatchObject({ isError: true, body: { error: { code: "ATTACHMENT_NOT_READABLE" } } });
    expect(reduceImage).toHaveBeenCalledWith(photo, { maxEdge: 1568, maxBytes: 1024 * 1024 });

    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    reduceImage.mockResolvedValueOnce({ data: jpeg, width: 1568, height: 1176, sourceWidth: 4032, sourceHeight: 3024 });
    const read = await call<{ reduced: object }>("read_attachment", { taskId: task.id, attachmentId: id });
    expect(read.body.reduced).toEqual({ width: 1568, height: 1176, sourceWidth: 4032, sourceHeight: 3024 });
    expect(read.extra).toEqual([{ type: "image", mimeType: "image/jpeg", data: btoa(String.fromCharCode(...jpeg)) }]);
  });

  it("edita várias tarefas numa chamada e lista as que falharam", async () => {
    const { call, onChange } = await setup();
    const { body: first } = await call<TaskDetail>("create_task", { title: "Um" });
    const { body: second } = await call<TaskDetail>("create_task", { title: "Dois" });
    const { body: label } = await call<Label>("create_label", { name: "revisar" });
    onChange.mockClear();
    const missing = "00000000-0000-4000-8000-000000000002";
    const { body } = await call<{ tasks: TaskDetail[]; failed: { taskId: string; error: { code: string } }[] }>("edit_tasks", {
      edits: [
        { taskId: first.id, priority: 1, labelIds: [label.id] },
        { taskId: missing, priority: 2 },
        { taskId: second.id, title: "Dois e meio", dueTime: "10:00" },
        { taskId: second.id, title: "Dois e meio" },
      ],
    });
    expect(body.tasks.map(({ id, title, priority }) => [id, title, priority]))
      .toEqual([[first.id, "Um", 1], [second.id, "Dois e meio", 4]]);
    expect(body.tasks[0].labels.map(({ id }) => id)).toEqual([label.id]);
    expect(body.failed.map(({ taskId, error }) => [taskId, error.code])).toEqual([[missing, "NOT_FOUND"], [second.id, "VALIDATION_FAILED"]]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect((await call("edit_tasks", { edits: [] })).isError).toBe(true);
  });

  it("lista concluídas por período e arquiva projetos", async () => {
    const { call } = await setup();
    const { body: { referenceDate } } = await call<Navigation>("list_projects");
    const { body: project } = await call<ProjectSummary>("create_project", { name: "Antigo" });
    const { body: task } = await call<TaskDetail>("create_task", { title: "Feita", projectId: project.id });
    await call("complete_task", { taskId: task.id });
    const { body: completed } = await call<CompletedPage>("get_completed", { from: referenceDate, to: referenceDate });
    expect(completed.entries.map(({ taskId }) => taskId)).toEqual([task.id]);
    expect((await call("get_completed", { from: "2026-01-01", to: "2026-03-01" })).isError).toBe(true);

    expect((await call<ProjectSummary>("archive_project", { projectId: project.id, archived: true })).body.status).toBe("archived");
    const { body: listed } = await call<Navigation & { archivedProjects?: ProjectSummary[] }>("list_projects", { includeArchived: true });
    expect(listed.projects.map(({ id }) => id)).not.toContain(project.id);
    expect(listed.archivedProjects?.map(({ id }) => id)).toEqual([project.id]);
    expect((await call<Navigation>("list_projects")).body).not.toHaveProperty("archivedProjects");
    expect((await call<ProjectSummary>("archive_project", { projectId: project.id, archived: false })).body.status).toBe("active");
    expect((await call("archive_project", { projectId: listed.inbox.projectId, archived: true })).isError).toBe(true);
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
    }, onChange, vi.fn());
    expect((await switching({ name: "edit_task", arguments: { taskId: task.id, title: "Outra" } })).isError).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();

    await desktop.deleteLocal();
    expect((await call("get_today")).isError).toBe(true);
  });
});
