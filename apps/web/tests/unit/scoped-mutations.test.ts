import { beforeEach, describe, expect, it } from "vitest";
import type { ProductChangeset } from "@feito/core/product/changeset";
import { handleLocal, newWorkspace, type LocalRequest, type Workspace } from "@feito/core/product/local-executor";
import { loadScopedProduct } from "@feito/core/product/local-workspace";
import type { TaskChanges } from "@feito/core/types";

// Dados sintéticos: cada comando roda em modo completo e em modo estrito (só MutationScope)
// sobre um espaço que também contém registros fora do escopo, comparando resposta, taskChanges,
// changeset e estado final.
const authoredAt = "2026-03-10T12:00:00Z";
const missing = "4d8f3a52-0f9e-4b9c-9d54-2a6d5b0f7e11";

let workspace: Workspace;

const byId = <T extends { id: string }>(items: readonly T[]) => [...items].sort((a, b) => a.id.localeCompare(b.id));
const byTupleId = <T extends [string, unknown]>(items: readonly T[]) => [...items].sort(([a], [b]) => a.localeCompare(b));
const byText = (items: readonly string[]) => [...items].sort();

function normalizeBody(body: unknown): unknown {
  if (!body || typeof body !== "object" || !("changes" in body)) return body;
  const envelope = body as { result: unknown; changes: TaskChanges };
  const rowId = (row: TaskChanges["rows"][number]) => (row.after ?? row.before)!.id;
  const groupId = (group: NonNullable<TaskChanges["groups"]>[number]) => JSON.stringify([group.projectId, group.sectionId, group.parentId]);
  return {
    result: envelope.result,
    changes: {
      ...envelope.changes,
      rows: [...envelope.changes.rows].sort((a, b) => rowId(a).localeCompare(rowId(b))),
      ...(envelope.changes.groups
        ? { groups: [...envelope.changes.groups].sort((a, b) => groupId(a).localeCompare(groupId(b))) }
        : {}),
    },
  };
}

function normalizeChangeset(changes: ProductChangeset | undefined) {
  if (!changes) return undefined;
  return {
    projects: { upsert: byId(changes.projects.upsert), remove: byText(changes.projects.remove) },
    sections: { upsert: byId(changes.sections.upsert), remove: byText(changes.sections.remove) },
    // `tasks.remove` order is significant (dependents before parents), so it is compared verbatim.
    tasks: { upsert: byId(changes.tasks.upsert), remove: changes.tasks.remove },
    labels: { upsert: byId(changes.labels.upsert), remove: byText(changes.labels.remove) },
    taskLabels: { upsert: byTupleId(changes.taskLabels.upsert), remove: byText(changes.taskLabels.remove) },
    occurrences: changes.occurrences,
  };
}

function normalizeWorkspace(state: Workspace) {
  return {
    preferences: state.preferences,
    projects: byId(state.projects),
    sections: byId(state.sections),
    tasks: byId(state.tasks),
    labels: byId(state.labels),
    taskLabels: byTupleId(state.taskLabels),
    occurrences: [...state.occurrences].sort((a, b) => `${a.taskId}:${a.occurrenceId}`.localeCompare(`${b.taskId}:${b.occurrenceId}`)),
    comments: byId(state.comments),
    focusSessions: byId(state.focusSessions),
  };
}

async function diffCall(method: string, path: string, body?: unknown, extra: Partial<LocalRequest> = {}) {
  const before = workspace;
  const full = await handleLocal(before, { method, path, body, authoredAt, ...extra });
  const strict = await handleLocal(before, {
    method, path, body, authoredAt, ...extra,
    generatedIds: extra.generatedIds ?? (full.generatedIds?.length ? full.generatedIds : undefined),
    strict: true,
  });
  expect(strict.status, `${method} ${path}`).toBe(full.status);
  expect(normalizeBody(strict.body), `${method} ${path} body`).toEqual(normalizeBody(full.body));
  expect(normalizeChangeset(strict.changeset), `${method} ${path} changeset`).toEqual(normalizeChangeset(full.changeset));
  expect(normalizeWorkspace(strict.workspace), `${method} ${path} workspace`).toEqual(normalizeWorkspace(full.workspace));
  workspace = full.workspace;
  return full;
}

type Entity = { id: string; revision: number; [key: string]: unknown };

async function create(path: string, body: unknown, extra: Partial<LocalRequest> = {}) {
  const { status, body: created } = await diffCall("POST", path, body, extra);
  expect(status).toBe(201);
  return (extra.taskChanges ? (created as { result: Entity }).result : created) as Entity;
}

const taskRevision = (id: string) => workspace.tasks.find((task) => task.id === id)!.revision;
const sectionRevision = (id: string) => workspace.sections.find((section) => section.id === id)!.revision;
const projectRevision = (id: string) => workspace.projects.find((project) => project.id === id)!.revision;
const labelRevision = (id: string) => workspace.labels.find((label) => label.id === id)!.revision;
const errorCode = (result: { body: unknown }) => (result.body as { error: { code: string } }).error.code;

/** Populates unrelated projects, sections, tasks and labels so strict scopes must actually filter them out. */
async function seedNoise() {
  const noiseProject = await create("/projects", { name: "Ruído" });
  const noiseSection = await create(`/projects/${noiseProject.id}/sections`, { name: "Seção ruído" });
  const noiseLabel = await create("/labels", { name: "ruido" });
  const noiseTask = await create("/tasks", {
    title: "Tarefa de ruído", projectId: noiseProject.id, sectionId: noiseSection.id, labelIds: [noiseLabel.id],
  });
  await create("/tasks", { title: "Subtarefa de ruído", parentId: noiseTask.id });
  return { noiseProject, noiseSection, noiseLabel, noiseTask };
}

beforeEach(async () => {
  workspace = newWorkspace();
  await seedNoise();
});

describe("gravações por escopo: teste diferencial", () => {
  it("cobre subtarefa em três níveis com taskChanges", async () => {
    const project = await create("/projects", { name: "Árvore" });
    const section = await create(`/projects/${project.id}/sections`, { name: "Fase 1" });
    const tag = await create("/labels", { name: "foco" });

    const root = await create("/tasks", {
      title: "Nível 1", projectId: project.id, sectionId: section.id,
    }, { taskChanges: true });
    const child = await create("/tasks", {
      title: "Nível 2", parentId: root.id,
    }, { taskChanges: true });
    const grandchild = await create("/tasks", {
      title: "Nível 3", parentId: child.id, labelIds: [tag.id],
    }, { taskChanges: true });
    await create("/tasks", { title: "Irmão do nível 3", parentId: child.id }, { taskChanges: true });

    // Verifica que o produto estrito para family(grandchild) não carrega as tarefas de ruído.
    const scoped = loadScopedProduct(workspace, { tasks: [{ family: grandchild.id }] });
    expect(scoped.tasks.size).toBe(3); // grandchild, child, root

    await diffCall("PATCH", `/tasks/${child.id}`, {
      revision: taskRevision(child.id), title: "Nível 2 editado",
    }, { taskChanges: true });
    await diffCall("PATCH", `/tasks/${grandchild.id}`, {
      revision: taskRevision(grandchild.id), description: "Detalhes", labelIds: [],
    }, { taskChanges: true });
    await diffCall("POST", `/tasks/${grandchild.id}/duplicate`, undefined, { taskChanges: true });

    // Concluir nível 1 sem includeChildren falha; com includeChildren conclui os três níveis.
    expect(errorCode(await diffCall("POST", `/tasks/${root.id}/complete`, {
      revision: taskRevision(root.id),
    }, { taskChanges: true }))).toBe("HAS_ACTIVE_CHILDREN");
    const completed = await diffCall("POST", `/tasks/${root.id}/complete`, {
      revision: taskRevision(root.id), includeChildren: true,
    }, { taskChanges: true });
    expect(completed.status).toBe(200);

    // Reabrir nível 3 reabre nível 2 e nível 1 em cascata.
    await diffCall("POST", `/tasks/${grandchild.id}/reopen`, {
      revision: taskRevision(grandchild.id),
    }, { taskChanges: true });

    // Concluir e desfazer conclusão no nível 2 com filhos.
    const doneChild = await diffCall("POST", `/tasks/${child.id}/complete`, {
      revision: taskRevision(child.id), includeChildren: true,
    }, { taskChanges: true });
    const completedChildIds = (doneChild.body as { result: { completedChildIds: string[] } }).result.completedChildIds;
    await diffCall("POST", `/tasks/${child.id}/undo-completion`, {
      revision: taskRevision(child.id), completedChildIds,
    }, { taskChanges: true });

    // Desfazer com um ID fora da subárvore devolve 409 UNDO_UNAVAILABLE (não 404).
    await diffCall("POST", `/tasks/${child.id}/complete`, {
      revision: taskRevision(child.id), includeChildren: true,
    }, { taskChanges: true });
    expect(errorCode(await diffCall("POST", `/tasks/${child.id}/undo-completion`, {
      revision: taskRevision(child.id), completedChildIds: [root.id],
    }, { taskChanges: true }))).toBe("UNDO_UNAVAILABLE");
  });

  it("cobre grupos com ordenação por prioridade e por data", async () => {
    const byPriority = await create("/projects", { name: "Prioridade" });
    await diffCall("PATCH", `/projects/${byPriority.id}/view`, { sortMode: "priority" });
    const p1 = await create("/tasks", { title: "P1", projectId: byPriority.id, priority: 3 }, { taskChanges: true });
    await create("/tasks", { title: "P2", projectId: byPriority.id, priority: 2 }, { taskChanges: true });
    await diffCall("PATCH", `/tasks/${p1.id}`, { revision: taskRevision(p1.id), priority: 1 }, { taskChanges: true });

    const byDate = await create("/projects", { name: "Datas" });
    await diffCall("PATCH", `/projects/${byDate.id}/view`, { sortMode: "date" });
    const d1 = await create("/tasks", { title: "D1", projectId: byDate.id, dueDate: "2026-03-15" }, { taskChanges: true });
    await create("/tasks", { title: "D2", projectId: byDate.id, dueDate: "2026-03-12" }, { taskChanges: true });
    await diffCall("PATCH", `/tasks/${d1.id}`, {
      revision: taskRevision(d1.id), dueDate: "2026-03-10", dueTime: "09:00",
    }, { taskChanges: true });
  });

  it("cobre movimento entre projetos com subárvore e promoção em vários níveis", async () => {
    const source = await create("/projects", { name: "Origem" });
    const dest = await create("/projects", { name: "Destino" });
    const destSection = await create(`/projects/${dest.id}/sections`, { name: "Coluna" });

    const root = await create("/tasks", { title: "Raiz", projectId: source.id }, { taskChanges: true });
    const child = await create("/tasks", { title: "Filho", parentId: root.id }, { taskChanges: true });
    const grand = await create("/tasks", { title: "Neto", parentId: child.id }, { taskChanges: true });
    const anchor = await create("/tasks", {
      title: "Âncora", projectId: dest.id, sectionId: destSection.id,
    }, { taskChanges: true });

    // Move com subárvore via POST /tasks/:id/move para outro projeto e seção antes da âncora.
    await diffCall("POST", `/tasks/${root.id}/move`, {
      revision: taskRevision(root.id),
      target: { type: "position", projectId: dest.id, sectionId: destSection.id, parentId: null, beforeId: anchor.id },
    }, { taskChanges: true });

    // Promover neto (nível 3 -> nível 2, abaixo de raiz) e depois promover novamente (nível 2 -> raiz).
    await diffCall("POST", `/tasks/${grand.id}/move`, {
      revision: taskRevision(grand.id), target: { type: "promote" },
    }, { taskChanges: true });
    await diffCall("POST", `/tasks/${grand.id}/move`, {
      revision: taskRevision(grand.id), target: { type: "promote" },
    }, { taskChanges: true });

    // Mover via PATCH /tasks/:id com destination de volta ao projeto de origem.
    await diffCall("PATCH", `/tasks/${root.id}`, {
      revision: taskRevision(root.id), destination: { projectId: source.id, sectionId: null },
    }, { taskChanges: true });

    // Âncora de outro grupo devolve 422 INVALID_ANCHOR (não 404).
    expect(errorCode(await diffCall("POST", `/tasks/${root.id}/move`, {
      revision: taskRevision(root.id),
      target: { type: "position", projectId: source.id, sectionId: null, parentId: null, beforeId: anchor.id },
    }, { taskChanges: true }))).toBe("INVALID_ANCHOR");

    // Rejeita ciclo ao tentar mover pai abaixo de seu descendente.
    expect(errorCode(await diffCall("POST", `/tasks/${root.id}/move`, {
      revision: taskRevision(root.id),
      target: { type: "position", projectId: source.id, sectionId: null, parentId: child.id },
    }, { taskChanges: true }))).toBe("INVALID_PARENT");
  });

  it("cobre exclusão em cascata com comentários e ocorrências nos descendentes", async () => {
    const root = await create("/tasks", { title: "Pai" }, { taskChanges: true });
    const child = await create("/tasks", { title: "Filho", parentId: root.id }, { taskChanges: true });
    await create(`/tasks/${child.id}/comments`, { body: "Comentário no filho" });
    // Semeia uma ocorrência histórica no descendente para provar a cascata na exclusão.
    workspace = {
      ...workspace,
      occurrences: [
        ...workspace.occurrences,
        {
          taskId: child.id, occurrenceId: missing,
          data: {
            nominalDate: "2026-03-09", dueDate: "2026-03-09", dueTime: null,
            completedAt: authoredAt, nextOccurrenceId: child.id,
          },
        },
      ],
    };

    expect(errorCode(await diffCall("DELETE", `/tasks/${root.id}?revision=${taskRevision(root.id)}`, undefined, {
      taskChanges: true,
    }))).toBe("HAS_CHILDREN");
    await diffCall("DELETE", `/tasks/${root.id}?revision=${taskRevision(root.id)}&withChildren=true`, undefined, {
      taskChanges: true,
    });
    expect(workspace.comments.some((comment) => comment.taskId === child.id)).toBe(false);
    expect(workspace.occurrences.some((occ) => occ.taskId === child.id)).toBe(false);
  });

  it("cobre recorrência definida, concluída, repetida, desfeita e removida", async () => {
    const project = await create("/projects", { name: "Rotina" });
    await diffCall("PATCH", `/projects/${project.id}/view`, { sortMode: "date" });
    const task = await create("/tasks", {
      title: "Regar plantas", projectId: project.id, dueDate: "2026-03-10",
    }, { taskChanges: true });

    const withRule = await diffCall("PUT", `/tasks/${task.id}/recurrence`, {
      revision: taskRevision(task.id), frequency: "daily", anchorDate: "2026-03-10", time: "08:00",
    }, { taskChanges: true });
    const occurrenceId = (withRule.body as { result: { occurrenceId: string } }).result.occurrenceId;

    await diffCall("POST", `/tasks/${task.id}/complete`, {
      revision: taskRevision(task.id), occurrenceId,
    }, { taskChanges: true });
    // Repetição idempotente da mesma ocorrência.
    const repeated = await diffCall("POST", `/tasks/${task.id}/complete`, {
      revision: taskRevision(task.id), occurrenceId,
    }, { taskChanges: true });
    expect((repeated.body as { result: { alreadyProcessed: boolean } }).result.alreadyProcessed).toBe(true);

    // Desfazer conclusão recorrente remove a ocorrência e restaura a data.
    await diffCall("POST", `/tasks/${task.id}/undo-completion`, {
      revision: taskRevision(task.id), occurrenceId,
    }, { taskChanges: true });
    expect(workspace.occurrences).toHaveLength(0);

    await diffCall("DELETE", `/tasks/${task.id}/recurrence?revision=${taskRevision(task.id)}`, undefined, {
      taskChanges: true,
    });
  });

  it("cobre criação, edição, ordenação e exclusão de seção com subtarefas", async () => {
    const project = await create("/projects", { name: "Quadro" });
    const other = await create("/projects", { name: "Outro" });
    const otherSection = await create(`/projects/${other.id}/sections`, { name: "Externa" });
    const s1 = await create(`/projects/${project.id}/sections`, { name: "A fazer" });
    const s2 = await create(`/projects/${project.id}/sections`, { name: "Fazendo", afterSectionId: s1.id });

    // Âncora de outro projeto devolve 422 INVALID_ANCHOR (não 404).
    expect(errorCode(await diffCall("POST", `/projects/${project.id}/sections`, {
      name: "Inválida", afterSectionId: otherSection.id,
    }))).toBe("INVALID_ANCHOR");
    expect(errorCode(await diffCall("POST", `/sections/${s2.id}/move`, {
      revision: sectionRevision(s2.id), beforeSectionId: otherSection.id,
    }))).toBe("INVALID_ANCHOR");

    await create("/tasks", { title: "Sem seção", projectId: project.id });
    const rootInSection = await create("/tasks", { title: "Na seção", projectId: project.id, sectionId: s1.id });
    const subInSection = await create("/tasks", { title: "Sub na seção", parentId: rootInSection.id });

    await diffCall("PATCH", `/sections/${s1.id}`, { revision: sectionRevision(s1.id), name: "Backlog" });
    // Conflito de revisão na seção devolve taskCount exato.
    expect(errorCode(await diffCall("PATCH", `/sections/${s1.id}`, { revision: 99, name: "Stale" }))).toBe("REVISION_CONFLICT");

    await diffCall("POST", `/sections/${s2.id}/move`, { revision: sectionRevision(s2.id), beforeSectionId: s1.id });
    const deleted = await diffCall("DELETE", `/sections/${s1.id}?revision=${sectionRevision(s1.id)}`);
    expect(deleted.body).toEqual({ movedTaskCount: 2 });
    expect(workspace.tasks.find((task) => task.id === subInSection.id)?.sectionId).toBeNull();
  });

  it("cobre etiqueta em tarefa de projeto arquivado e exclusão de projeto e etiqueta", async () => {
    const active = await create("/projects", { name: "Ativo" });
    const archived = await create("/projects", { name: "Para arquivar" });
    const label = await create("/labels", { name: "urgente" });

    const t1 = await create("/tasks", { title: "No ativo", projectId: active.id, labelIds: [label.id] });
    await create("/tasks", { title: "No arquivado", projectId: archived.id, labelIds: [label.id] });

    await diffCall("POST", `/projects/${archived.id}/archive`, { revision: projectRevision(archived.id) });
    const renamed = await diffCall("PATCH", `/labels/${label.id}`, { revision: labelRevision(label.id), name: "critico" });
    expect((renamed.body as { activeCount: number }).activeCount).toBe(1);

    // Conflito de revisão no projeto e na etiqueta devolve contagens exatas.
    expect(errorCode(await diffCall("PATCH", `/projects/${active.id}`, { revision: 99, name: "X" }))).toBe("REVISION_CONFLICT");
    expect(errorCode(await diffCall("DELETE", `/projects/${active.id}?revision=${projectRevision(active.id)}`))).toBe("PROJECT_NOT_EMPTY");

    // Excluir etiqueta limpa o vínculo inclusive da tarefa do projeto arquivado.
    await diffCall("DELETE", `/labels/${label.id}?revision=${labelRevision(label.id)}`);
    expect(workspace.taskLabels.some(([, ids]) => ids.includes(label.id))).toBe(false);

    // Excluir projeto vazio depois de remover sua única tarefa.
    await diffCall("DELETE", `/tasks/${t1.id}?revision=${taskRevision(t1.id)}`);
    await diffCall("DELETE", `/projects/${active.id}?revision=${projectRevision(active.id)}`);
  });

  it("exclui projeto que só tem tarefas concluídas, junto com elas", async () => {
    const project = await create("/projects", { name: "Concluído" });
    const section = await create(`/projects/${project.id}/sections`, { name: "Seção" });
    const label = await create("/labels", { name: "feita" });
    const done = await create("/tasks", { title: "Feita", projectId: project.id, sectionId: section.id, labelIds: [label.id] });
    const child = await create("/tasks", { title: "Filha feita", parentId: done.id });
    await create(`/tasks/${child.id}/comments`, { body: "Comentário" });
    const other = await create("/tasks", { title: "Fica", labelIds: [label.id] });
    await diffCall("POST", `/tasks/${done.id}/complete`, { revision: taskRevision(done.id), includeChildren: true });

    const deleted = await diffCall("DELETE", `/projects/${project.id}?revision=${projectRevision(project.id)}`);
    expect(deleted.status).toBe(204);
    expect(workspace.projects.some((record) => record.id === project.id)).toBe(false);
    expect(workspace.tasks.map((task) => task.id)).not.toContain(done.id);
    expect(workspace.tasks.map((task) => task.id)).not.toContain(child.id);
    expect(workspace.tasks.map((task) => task.id)).toContain(other.id);
    expect(workspace.comments.some((comment) => comment.taskId === child.id)).toBe(false);
  });

  it("exclui projeto com tarefas abertas só com withTasks", async () => {
    const project = await create("/projects", { name: "Aberto" });
    const label = await create("/labels", { name: "aberta" });
    const open = await create("/tasks", { title: "Aberta", projectId: project.id, labelIds: [label.id] });
    const child = await create("/tasks", { title: "Filha aberta", parentId: open.id });
    await create(`/tasks/${child.id}/comments`, { body: "Comentário" });
    const other = await create("/tasks", { title: "Fica", labelIds: [label.id] });

    expect(errorCode(await diffCall("DELETE", `/projects/${project.id}?revision=${projectRevision(project.id)}`))).toBe("PROJECT_NOT_EMPTY");
    const deleted = await diffCall("DELETE", `/projects/${project.id}?revision=${projectRevision(project.id)}&withTasks=true`);
    expect(deleted.status).toBe(204);
    expect(workspace.tasks.map((task) => task.id)).toEqual(expect.not.arrayContaining([open.id, child.id]));
    expect(workspace.tasks.map((task) => task.id)).toContain(other.id);
    expect(workspace.taskLabels.some(([taskId]) => taskId === open.id)).toBe(false);
    expect(workspace.comments.some((comment) => comment.taskId === child.id)).toBe(false);
  });

  it("rejeita ID gerado já existente em tarefas, projetos, seções e etiquetas", async () => {
    const project = await create("/projects", { name: "Base" });
    const section = await create(`/projects/${project.id}/sections`, { name: "S1" });
    const label = await create("/labels", { name: "tag" });
    const task = await create("/tasks", { title: "Existente", projectId: project.id });

    expect(errorCode(await diffCall("POST", "/tasks", { title: "Dup" }, { generatedIds: [task.id] }))).toBe("DESKTOP_ID_UNAVAILABLE");
    expect(errorCode(await diffCall("POST", `/tasks/${task.id}/duplicate`, undefined, {
      generatedIds: [task.id],
    }))).toBe("DESKTOP_ID_UNAVAILABLE");
    expect(errorCode(await diffCall("POST", "/projects", { name: "Dup" }, {
      generatedIds: [project.id],
    }))).toBe("DESKTOP_ID_UNAVAILABLE");
    expect(errorCode(await diffCall("POST", `/projects/${project.id}/sections`, { name: "Dup" }, {
      generatedIds: [section.id],
    }))).toBe("DESKTOP_ID_UNAVAILABLE");
    expect(errorCode(await diffCall("POST", "/labels", { name: "outra" }, {
      generatedIds: [label.id],
    }))).toBe("DESKTOP_ID_UNAVAILABLE");
  });

  it("cobre replay e amends em tarefa, projeto, seção e etiqueta", async () => {
    const project = await create("/projects", { name: "P" });
    const section = await create(`/projects/${project.id}/sections`, { name: "S" });
    const label = await create("/labels", { name: "L" });
    const task = await create("/tasks", { title: "T", projectId: project.id, sectionId: section.id });

    // amends mantém a revisão da entidade em aberto.
    await diffCall("PATCH", `/tasks/${task.id}`, { revision: taskRevision(task.id), title: "T2" }, {
      amends: task.id, taskChanges: true,
    });
    expect(taskRevision(task.id)).toBe(1);

    await diffCall("PATCH", `/projects/${project.id}`, { revision: projectRevision(project.id), name: "P2" }, {
      amends: project.id,
    });
    expect(projectRevision(project.id)).toBe(1);

    await diffCall("PATCH", `/sections/${section.id}`, { revision: sectionRevision(section.id), name: "S2" }, {
      amends: section.id,
    });
    expect(sectionRevision(section.id)).toBe(1);

    await diffCall("PATCH", `/labels/${label.id}`, { revision: labelRevision(label.id), name: "L2" }, {
      amends: label.id,
    });
    expect(labelRevision(label.id)).toBe(1);

    // replay atualiza revisões defasadas antes de executar o comando.
    await diffCall("PATCH", `/tasks/${task.id}`, { revision: taskRevision(task.id), title: "T3" });
    expect(taskRevision(task.id)).toBe(2);
    await diffCall("PATCH", `/tasks/${task.id}`, { revision: 1, title: "T4" }, { replay: true, taskChanges: true });
    expect(taskRevision(task.id)).toBe(3);

    await diffCall("PATCH", `/projects/${project.id}`, { revision: projectRevision(project.id), name: "P3" });
    await diffCall("PATCH", `/projects/${project.id}`, { revision: 1, name: "P4" }, { replay: true });
    expect(projectRevision(project.id)).toBe(3);
  });
});
