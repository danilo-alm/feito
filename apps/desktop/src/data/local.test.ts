import { defaultPreferences } from "@feito/core/domain/preferences";
import { Temporal } from "@js-temporal/polyfill";
import { describe, expect, it, vi } from "vitest";
import { exportLocalWorkspace, localDestination, localDestinationIsEmpty, restoreLocalWorkspace } from "@feito/core/portability/local";
import { parseDocument } from "@feito/core/portability/validate";
import { defaultFocusSettings } from "@feito/core/validation/focus";
import { downloadReplica, reconcileReplica, synchronizeReplica } from "@feito/core/product/replica";
import type { Navigation, ProjectPage, SearchResult, TaskDetail, TaskMutation, TodayView, UpcomingView } from "@feito/core/types";
import { handleLocal, newWorkspace, type LocalRequest } from "./local";

const merge = { mode: "merge", preferences: "backup" } as const;

describe("espaço local do Feito", () => {
  it("limita novas descrições de projeto a 500 caracteres Unicode e preserva as já gravadas", async () => {
    const workspace = newWorkspace();
    const limit = "😀".repeat(500);
    const overLimit = limit + "a";
    const create = (description: string) => handleLocal(workspace, {
      method: "POST", path: "/projects", body: { name: "Casa", description },
    });
    expect((await create(overLimit)).status).toBe(422);
    const created = await create(limit);
    expect(created).toMatchObject({ status: 201, body: { description: limit } });
    const { id, revision } = created.body as ProjectPage["project"];
    const path = `/projects/${id}`;
    const edit = (body: object) => handleLocal(created.workspace, { method: "PATCH", path, body: { revision, ...body } });
    expect((await edit({ description: overLimit })).status).toBe(422);
    const saved = await edit({ description: "A" });
    expect(saved).toMatchObject({ status: 200, body: { description: "A" } });

    const stored = created.workspace.projects.find((project) => project.id === id)!;
    stored.data.description = overLimit;
    const renamed = await edit({ name: "Reforma" });
    expect(renamed).toMatchObject({ status: 200, body: { name: "Reforma", description: overLimit } });
  });

  it("grava subtarefas e etiquetas com os mesmos DTOs das telas", async () => {
    let workspace = newWorkspace();
    async function run<T>(request: LocalRequest) {
      const response = await handleLocal(workspace, request);
      expect(response.status).toBeLessThan(400);
      workspace = response.workspace;
      return response.body as T;
    }

    const { id: projectId } = await run<{ id: string }>({ method: "POST", path: "/projects", body: { name: "Casa" } });
    const { id: sectionId } = await run<{ id: string }>({
      method: "POST", path: `/projects/${projectId}/sections`, body: { name: "Manutenção" },
    });
    const { id: labelId } = await run<{ id: string }>({ method: "POST", path: "/labels", body: { name: "Compras" } });
    const parent = await run<TaskDetail>({ method: "POST", path: "/tasks", body: { projectId, sectionId, title: "Arrumar cozinha" } });
    const dueDate = (await run<TodayView>({ method: "GET", path: "/views/today" })).referenceDate;
    const child = await run<TaskMutation<TaskDetail>>({
      method: "POST", path: "/tasks", taskChanges: true, revision: 14,
      body: { projectId, sectionId, parentId: parent.id, title: "Comprar lâmpada", dueDate, labelIds: [labelId] },
    });
    expect(child.changes.revision).toBe(15);
    expect(child.changes.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ after: expect.objectContaining({ id: parent.id, childIds: [child.result.id] }) }),
    ]));
    expect((await run<ProjectPage>({ method: "GET", path: `/projects/${projectId}` })).tasks.map(({ id }) => id))
      .toEqual([parent.id, child.result.id]);
    expect((await run<Navigation>({ method: "GET", path: "/navigation" })).labels[0].activeCount).toBe(1);
    expect((await run<TodayView>({ method: "GET", path: "/views/today" })).today.map(({ id }) => id))
      .toEqual([child.result.id]);
    expect((await run<SearchResult>({ method: "POST", path: "/search", body: { text: "lampada" } })).results.map(({ id }) => id))
      .toEqual([child.result.id]);
  });

  it("lista em Hoje e Em breve pelo prazo quando ele vem antes da data ou a tarefa não tem data", async () => {
    let workspace = newWorkspace();
    async function run<T>(request: LocalRequest) {
      const response = await handleLocal(workspace, request);
      expect(response.status).toBeLessThan(400);
      workspace = response.workspace;
      return response.body as T;
    }
    const today = (await run<TodayView>({ method: "GET", path: "/views/today" })).referenceDate;
    const day = (days: number) => Temporal.PlainDate.from(today).add({ days }).toString();
    const create = (title: string, fields: { dueDate?: string; deadline?: string }) =>
      run<TaskDetail>({ method: "POST", path: "/tasks", body: { title, ...fields } });

    const onlyDeadline = await create("Entregar relatório", { deadline: today });
    const earlierDeadline = await create("Renovar passaporte", { dueDate: day(5), deadline: day(1) });
    const missed = await create("Pagar boleto", { dueDate: day(1), deadline: day(-1) });
    const planned = await create("Revisar contrato", { dueDate: today, deadline: day(7) });
    expect(onlyDeadline).toMatchObject({ dueDate: null, deadline: today, overdue: false });
    expect(missed).toMatchObject({ dueDate: day(1), deadline: day(-1), overdue: true });

    const agenda = await run<TodayView>({ method: "GET", path: "/views/today" });
    expect(agenda.overdue.map(({ id }) => id)).toEqual([missed.id]);
    expect(agenda.today.map(({ id }) => id).sort()).toEqual([onlyDeadline.id, planned.id].sort());
    const upcoming = await run<UpcomingView>({ method: "GET", path: "/views/upcoming" });
    expect(upcoming.days.find(({ date }) => date === day(1))!.tasks.map(({ id }) => id)).toEqual([earlierDeadline.id]);
    expect(upcoming.days.find(({ date }) => date === day(5))!.tasks).toEqual([]);
    expect((await run<Navigation>({ method: "GET", path: "/navigation" })).todayCount).toBe(3);

    const cleared = await run<TaskDetail>({
      method: "PATCH", path: `/tasks/${onlyDeadline.id}`, body: { revision: onlyDeadline.revision, deadline: null },
    });
    expect(cleared.deadline).toBeNull();
    expect((await run<TodayView>({ method: "GET", path: "/views/today" })).today.map(({ id }) => id)).toEqual([planned.id]);
  });

  it("reusa a busca paginada para os mesmos filtros, espaço e dia", async () => {
    const firstId = "00000000-0000-4000-8000-000000000001";
    const secondId = "00000000-0000-4000-8000-000000000002";
    const otherId = "00000000-0000-4000-8000-000000000003";
    let workspace = newWorkspace();
    for (const id of [otherId, secondId, firstId]) {
      const response = await handleLocal(workspace, {
        method: "POST", path: "/tasks", body: { id, title: id === otherId ? "Outra tarefa" : "Comprar café" },
      });
      expect(response.status).toBe(201);
      workspace = response.workspace;
    }
    const other = workspace.tasks.find(({ id }) => id === otherId)!;
    const description = vi.spyOn(other.data, "description", "get").mockReturnValue("");
    const clock = vi.spyOn(Temporal.Now, "instant").mockReturnValue(Temporal.Instant.from("2026-11-28T12:00:00Z"));
    const search = async (cursor?: string, text = "cafe") => {
      const response = await handleLocal(workspace, {
        method: "POST", path: "/search", body: { text, limit: 1, cursor },
      });
      expect(response.status).toBe(200);
      return response.body as SearchResult;
    };
    try {
      const first = await search();
      expect(first.results.map(({ id }) => id)).toEqual([firstId]);
      expect(first.nextCursor).toBeTruthy();
      expect(description).toHaveBeenCalledTimes(1);
      expect((await search(first.nextCursor!, "CAFÉ")).results.map(({ id }) => id)).toEqual([secondId]);
      expect(description).toHaveBeenCalledTimes(1);

      await search();
      expect((await search(undefined, "outra")).results.map(({ id }) => id)).toEqual([otherId]);

      await search();
      clock.mockReturnValue(Temporal.Instant.from("2026-11-29T12:00:00Z"));
      const rollover = await search(first.nextCursor!);
      expect(rollover.referenceDate).toBe("2026-11-29");
      expect(rollover.results.map(({ id }) => id)).toEqual([secondId]);

      await search();
      const second = workspace.tasks.find(({ id }) => id === secondId)!;
      const changed = await handleLocal(workspace, {
        method: "PATCH", path: `/tasks/${secondId}`, body: { revision: second.revision, title: "Comprar chá" },
      });
      expect(changed.status).toBe(200);
      workspace = changed.workspace;
      expect(await search(first.nextCursor!)).toMatchObject({ results: [], nextCursor: null });
    } finally {
      clock.mockRestore();
      description.mockRestore();
    }
  });

  it("reaplica uma criação e uma conclusão recorrente com os mesmos IDs e instante", async () => {
    const workspace = newWorkspace();
    const authoredAt = "2026-11-12T12:00:00Z";
    const create = {
      method: "POST", path: "/tasks", authoredAt,
      body: { title: "Regar as plantas", recurrence: { frequency: "daily" }, dueDate: "2026-11-12", deadline: "2026-11-20" },
    };
    const created = await handleLocal(workspace, create);
    const task = created.body as TaskDetail;
    const replayedCreate = await handleLocal(workspace, {
      ...create, body: created.operationBody, generatedIds: created.generatedIds, replay: true,
    });
    expect(created.generatedIds).toEqual([task.id, task.occurrenceId]);
    expect(replayedCreate.workspace).toEqual(created.workspace);

    const complete = {
      method: "POST", path: `/tasks/${task.id}/complete`, authoredAt,
      body: { revision: task.revision, occurrenceId: task.occurrenceId },
    };
    const completed = await handleLocal(created.workspace, complete);
    expect(completed.workspace.occurrences[0].data).toMatchObject({
      completedAt: authoredAt, nextOccurrenceId: completed.generatedIds?.[0],
    });
    const replayedComplete = await handleLocal(created.workspace, {
      ...complete, body: { ...complete.body, revision: 900 }, generatedIds: completed.generatedIds, replay: true,
    });
    expect(replayedComplete.workspace).toEqual(completed.workspace);

    const acknowledged = await handleLocal(completed.workspace, { ...complete, replay: true });
    expect(acknowledged.body).toMatchObject({ alreadyProcessed: true });
    expect(acknowledged.workspace).toEqual(completed.workspace);
  });

  it("preserva a cópia confirmada quando o servidor aceitou a criação e a resposta se perdeu", async () => {
    const request = { method: "POST", path: "/projects", body: { name: "Casa" } };
    const created = await handleLocal(newWorkspace(), request);
    const { id, revision } = created.body as { id: string; revision: number };
    const changed = await handleLocal(created.workspace, {
      method: "PATCH", path: `/projects/${id}`, body: { revision, name: "Casa nova" },
    });
    const replay = await handleLocal(changed.workspace, {
      ...request, replay: true, generatedIds: created.generatedIds,
    });
    expect(replay.status).toBe(409);
    expect(replay.workspace.projects.find((item) => item.id === id)?.data.name).toBe("Casa nova");
    expect(replay.workspace).toBe(changed.workspace);
  });

  it("mantém a base intacta quando a tarefa já foi excluída", async () => {
    const workspace = newWorkspace();
    const result = await handleLocal(workspace, {
      method: "PATCH", path: "/tasks/7ff03b17-804d-4dab-b405-86aa4be47285",
      body: { revision: 1, title: "Alteração antiga" }, replay: true,
    });
    expect(result.status).toBe(404);
    expect(result.workspace).toBe(workspace);
  });

  it("restaura um backup local com subtarefas, etiquetas, preferências e ocorrências", async () => {
    let workspace = newWorkspace();
    async function run<T>(request: LocalRequest) {
      const response = await handleLocal(workspace, request);
      expect(response.status).toBeLessThan(400);
      workspace = response.workspace;
      return response.body as T;
    }

    await run({ method: "PATCH", path: "/preferences", body: { theme: "dark", timezone: "America/Sao_Paulo" } });
    const { id: projectId } = await run<{ id: string }>({ method: "POST", path: "/projects", body: { name: "Casa" } });
    const { id: sectionId } = await run<{ id: string }>({
      method: "POST", path: `/projects/${projectId}/sections`, body: { name: "Manutenção" },
    });
    const { id: labelId } = await run<{ id: string }>({ method: "POST", path: "/labels", body: { name: "Compras" } });
    const { id: parentId } = await run<TaskDetail>({
      method: "POST", path: "/tasks", body: { projectId, sectionId, title: "Arrumar cozinha" },
    });
    await run({
      method: "POST", path: "/tasks",
      body: { projectId, sectionId, parentId, title: "Comprar lâmpada", labelIds: [labelId] },
    });
    const authoredAt = "2026-11-12T12:00:00Z";
    const recurring = await run<TaskDetail>({
      method: "POST", path: "/tasks", authoredAt,
      body: { title: "Regar as plantas", recurrence: { frequency: "daily" }, dueDate: "2026-11-12", deadline: "2026-11-20" },
    });
    await run({
      method: "POST", path: `/tasks/${recurring.id}/complete`, authoredAt,
      body: { revision: recurring.revision, occurrenceId: recurring.occurrenceId },
    });

    const { document } = exportLocalWorkspace(workspace);
    const parsed = parseDocument(new TextEncoder().encode(JSON.stringify(document)));
    expect(parsed.errors).toEqual([]);
    const destination = newWorkspace();
    expect(localDestinationIsEmpty(destination)).toBe(true);
    expect(localDestinationIsEmpty({ ...destination, preferences: { ...destination.preferences, locale: "pt-BR" } })).toBe(true);
    const legacyDestination = structuredClone(destination);
    delete legacyDestination.preferences.locale;
    expect(localDestinationIsEmpty(legacyDestination)).toBe(true);
    const { workspace: restored } = restoreLocalWorkspace(destination, parsed.document!, merge);
    expect(restored.projects[0].id).toBe(destination.projects[0].id);
    expect(restored.tasks.map(({ id }) => id)).not.toContain(recurring.id);
    expect(exportLocalWorkspace(restored).document).toEqual({ ...document, exportedAt: expect.any(String) });
    expect(localDestinationIsEmpty({ ...destination, preferences: workspace.preferences })).toBe(false);

    // Substituir apaga o que havia e deixa só o backup.
    const replaced = restoreLocalWorkspace(restored, document, { mode: "replace", preferences: "backup" });
    expect(replaced.replaced).toBe(true);
    expect(exportLocalWorkspace(replaced.workspace).document).toEqual({ ...document, exportedAt: expect.any(String) });
  });

  it("junta um backup sem mexer no que o espaço já tem", async () => {
    const authoredAt = "2026-11-12T12:00:00Z";
    let source = newWorkspace();
    const run = async (request: Parameters<typeof handleLocal>[1]) => {
      const result = await handleLocal(source, { authoredAt, ...request });
      expect(result.status).toBeLessThan(400);
      source = result.workspace;
      return result.body as { id: string; revision: number };
    };
    const label = await run({ method: "POST", path: "/labels", body: { name: "Casa" } });
    await run({ method: "POST", path: "/labels", body: { name: "Rua" } });
    await run({ method: "POST", path: "/tasks", body: { title: "Do backup na Entrada", labelIds: [label.id] } });
    await run({ method: "POST", path: "/projects", body: { name: "Projeto do backup" } });
    await run({ method: "POST", path: "/focus-sessions", body: { scope: { kind: "free" }, settings: defaultFocusSettings } });
    const backup = exportLocalWorkspace(source).document;
    expect(backup.focusSessions[0].endedAt).toBeNull();

    source = newWorkspace();
    source = { ...source, preferences: { ...source.preferences, theme: "dark" } };
    const own = await run({ method: "POST", path: "/labels", body: { name: "casa" } });
    const first = await run({ method: "POST", path: "/tasks", body: { title: "Minha na Entrada" } });
    const mine = await run({ method: "POST", path: "/projects", body: { name: "Meu projeto" } });
    const before = structuredClone(source);
    expect(localDestination(source, backup)).toMatchObject({ empty: false, projects: 1, tasks: 1, matchingLabels: 1 });

    const { workspace, replaced, taskIds } = restoreLocalWorkspace(source, backup, merge, "2026-11-13T00:00:00.000Z");
    expect(replaced).toBe(false);
    expect(workspace.preferences.theme).toBe(backup.preferences.theme);
    expect(restoreLocalWorkspace(source, backup, { mode: "merge", preferences: "current" }).workspace.preferences.theme).toBe("dark");
    for (const record of [...before.tasks, ...before.labels]) {
      expect([...workspace.tasks, ...workspace.labels]).toContainEqual(record);
    }
    // Os projetos atuais só recebem a posição que já mostravam.
    for (const { id, isInbox, data } of before.projects) {
      expect(workspace.projects.find((project) => project.id === id)?.data)
        .toEqual(isInbox ? data : { ...data, position: expect.any(Number) });
    }
    // A etiqueta com o mesmo nome vira uma só e recebe a tarefa do backup.
    expect(workspace.labels.map(({ data }) => data.name)).toEqual(["casa", "Rua"]);
    const added = workspace.tasks.find(({ data }) => data.title === "Do backup na Entrada")!;
    expect(taskIds.get(backup.tasks.find(({ title }) => title === "Do backup na Entrada")!.id)).toBe(added.id);
    expect(new Map(workspace.taskLabels).get(added.id)).toEqual([own.id]);
    // A Entrada do backup vai para o fim da Entrada atual; os projetos, depois dos atuais.
    const inbox = before.projects.find((project) => project.isInbox)!;
    expect(added.projectId).toBe(inbox.id);
    expect(added.data.position).toBeGreaterThan(source.tasks.find(({ id }) => id === first.id)!.data.position);
    const project = workspace.projects.find(({ data }) => data.name === "Projeto do backup")!;
    const current = workspace.projects.find(({ id }) => id === mine.id)!;
    expect(project.data.position ?? Infinity).toBeGreaterThan(current.data.position ?? -1);
    expect(workspace.projects.filter((item) => item.isInbox)).toHaveLength(1);
    expect(workspace.focusSessions.every(({ data }) => data.endedAt !== null)).toBe(true);
  });
});

describe("réplica compartilhada", () => {
  const user = { id: "57c8cdab-838a-4538-a3ef-6b3933aff16b", email: "feito@example.test" };

  it("recusa leitura e envio quando o servidor autentica outra conta", async () => {
    const workspace = newWorkspace();
    const reply = { status: 200, body: { user, workspace, cursor: 5 } };
    const request = async () => reply;
    await expect(downloadReplica(request, "outra-conta")).rejects.toMatchObject({ state: "login", identityChanged: true });
    const replica = await downloadReplica(request, user.id);
    const sends: string[] = [];
    await expect(synchronizeReplica({ ...replica, user: { ...user, id: "outra-conta" } }, {
      request: async (method) => { sends.push(method); return reply; },
      claim: async () => undefined,
      reconcile: async () => { throw new Error("A réplica de outra conta foi aceita."); },
    })).rejects.toMatchObject({ state: "login", identityChanged: true });
    expect(sends).toEqual(["GET"]);
  });

  it("recusa mudanças incrementais calculadas a partir de uma cópia anterior", async () => {
    const workspace = newWorkspace();
    const replica = await downloadReplica(async () => ({ status: 200, body: { user, workspace, cursor: 5 } }));
    await expect(reconcileReplica(replica, {
      remote: { cursor: 6, workspace: null, user, changes: { preferences: { theme: "dark", timezone: "America/Maceio" } } },
      fromCursor: 4,
    })).rejects.toMatchObject({ state: "error" });
    expect(replica.working.preferences.theme).toBe("system");
  });

  it("aproveita o recibo de uma revisão já persistida por outra aba", async () => {
    const workspace = newWorkspace();
    const replica = await downloadReplica(async () => ({ status: 200, body: { user, workspace, cursor: 5 } }));
    const id = globalThis.crypto.randomUUID();
    const pending = [{ id, method: "PATCH", path: "/preferences", authoredAt: "2026-11-12T12:00:00Z" }];
    const updated = await reconcileReplica({ ...replica, pending }, {
      remote: { cursor: 5, workspace: null, user, changes: { preferences: { theme: "dark", timezone: "America/Maceio" } } },
      fromCursor: 4,
      removed: new Set([id]),
    });
    expect(updated.confirmed).toBe(workspace);
    expect(updated.working.preferences.theme).toBe("system");
    expect(updated.pending).toEqual([]);
  });
});

describe("preferência de idioma", () => {
  it("preserva idioma em patches parciais, backup e restauração de documentos antigos", async () => {
    const workspace = newWorkspace();
    expect(workspace.preferences.locale).toBe("en");
    const changed = await handleLocal(workspace, { method: "PATCH", path: "/preferences", body: { locale: "pt-BR" } });
    expect(changed.status).toBe(200);
    expect(changed.workspace.preferences).toMatchObject({ locale: "pt-BR", theme: "system" });
    const theme = await handleLocal(changed.workspace, { method: "PATCH", path: "/preferences", body: { theme: "dark" } });
    expect(theme.workspace.preferences).toMatchObject({ locale: "pt-BR", theme: "dark" });
    const { document } = exportLocalWorkspace(theme.workspace);
    expect(restoreLocalWorkspace(newWorkspace(), document, merge).workspace.preferences.locale).toBe("pt-BR");
    const legacy = structuredClone(document);
    delete legacy.preferences.locale;
    const parsed = parseDocument(new TextEncoder().encode(JSON.stringify(legacy)));
    expect(parsed.errors).toEqual([]);
    const { workspace: restored } = restoreLocalWorkspace(newWorkspace(), parsed.document!, merge);
    expect(restored.preferences.locale ?? defaultPreferences.locale).toBe("en");
    for (const locale of ["es", "pt-PT", "fr", "it", "de"]) {
      const saved = await handleLocal(workspace, { method: "PATCH", path: "/preferences", body: { locale } });
      expect(saved.status).toBe(200);
      expect(saved.workspace.preferences.locale).toBe(locale);
    }
    for (const locale of ["es-ES", "xx", ""]) {
      const invalid = await handleLocal(workspace, { method: "PATCH", path: "/preferences", body: { locale } });
      expect(invalid.status).toBe(422);
    }
  });
});
