import { describe, expect, it } from "vitest";
import { handleLocal, newWorkspace } from "@feito/core/product/local-executor";
import { queueEntries } from "@feito/core/product/queue-entries";
import { claimOperation, executeQueued, type Operation, type Replica } from "@feito/core/product/replica";

const user = { id: "395e9c59-e425-4554-872c-86d9dfcdaeca", email: "ana@feito.test" };

/** Uma conta com fila. Cada mudança é escrita um minuto depois da anterior. */
function account() {
  const workspace = newWorkspace();
  let replica: Replica = { user, cursor: 1, confirmed: workspace, working: workspace, pending: [] };
  let minute = 0;
  const at = (value: number) => new Date(Date.UTC(2026, 2, 10, 12, value)).toISOString();
  const revisionOf = (id: string) => [...replica.working.tasks, ...replica.working.projects, ...replica.working.sections, ...replica.working.labels]
    .find((record) => record.id === id)!.revision;
  return {
    at, revisionOf,
    get replica() { return replica; },
    get pending() { return replica.pending; },
    async run(method: string, path: string, body?: unknown) {
      const executed = await executeQueued(replica, { id: crypto.randomUUID(), method, path, body, authoredAt: at(minute++) });
      expect(executed.result.status, JSON.stringify(executed.result.body)).toBeLessThan(400);
      replica = executed.replica;
      return executed.result.body as { id: string; revision: number };
    },
    edit(collection: string, id: string, fields: object) {
      return this.run("PATCH", `/${collection}/${id}`, { revision: revisionOf(id), ...fields });
    },
    remove(collection: string, id: string) {
      return this.run("DELETE", `/${collection}/${id}?revision=${revisionOf(id)}`);
    },
    /** Marca a fila toda como enviada. */
    send() {
      const done = new Set<string>();
      for (let claimed = claimOperation(replica, done); claimed; claimed = claimOperation(replica, done)) {
        replica = claimed.replica;
        done.add(claimed.operation.id);
      }
    },
    /** O servidor confirmou tudo. */
    settle() { replica = { ...replica, confirmed: replica.working, pending: [] }; },
  };
}

/** Aplica a fila como o servidor, conferindo as revisões, e compara com a cópia de trabalho. */
async function matchesServer({ confirmed, working, pending }: Replica) {
  let workspace = confirmed;
  for (const operation of pending) {
    const result = await handleLocal(workspace, operation);
    expect(result.status, JSON.stringify(result.body)).toBeLessThan(400);
    workspace = result.workspace;
  }
  const { tasks, projects, sections, labels, preferences, taskLabels } = workspace;
  expect({ tasks, projects, sections, labels, preferences, taskLabels }).toEqual({
    tasks: working.tasks, projects: working.projects, sections: working.sections, labels: working.labels,
    preferences: working.preferences, taskLabels: working.taskLabels,
  });
}

async function withSyncedTask(fields: object = {}) {
  const client = account();
  const { id } = await client.run("POST", "/tasks", { title: "Comprar pão", ...fields });
  client.settle();
  return { client, id };
}

describe("junção de alterações pendentes", () => {
  it("guarda só o último valor do mesmo campo, com o ID da primeira operação e a hora da última", async () => {
    const { client, id } = await withSyncedTask();
    const first = await client.edit("tasks", id, { title: "Um" });
    const queued = client.pending[0].id;
    for (const title of ["Dois", "Três", "Quatro", "Cinco"]) await client.edit("tasks", id, { title });
    expect(client.pending).toEqual([expect.objectContaining({
      id: queued, authoredAt: client.at(5), body: { revision: 1, title: "Cinco" },
    })]);
    // O servidor vai avançar a revisão uma vez só.
    expect(client.revisionOf(id)).toBe(first.revision);
    await matchesServer(client.replica);
  });

  it("une campos diferentes da mesma tarefa", async () => {
    const { client, id } = await withSyncedTask();
    await client.edit("tasks", id, { title: "Pão francês" });
    await client.edit("tasks", id, { priority: 1 });
    await client.edit("tasks", id, { dueDate: "2026-03-20", dueTime: "09:00" });
    expect(client.pending.map(({ body }) => body)).toEqual([
      { revision: 1, title: "Pão francês", priority: 1, dueDate: "2026-03-20", dueTime: "09:00" },
    ]);
    await matchesServer(client.replica);
  });

  it("mantém o horário apagado junto com a data", async () => {
    const { client, id } = await withSyncedTask({ dueDate: "2026-03-20", dueTime: "09:00" });
    await client.edit("tasks", id, { dueDate: null });
    await client.edit("tasks", id, { title: "Pão" });
    expect(client.pending).toHaveLength(1);
    expect(client.replica.working.tasks[0].data).toMatchObject({ dueDate: null, dueTime: null });
    await matchesServer(client.replica);
  });

  it("envia cada mudança de data, para o servidor contar os mesmos adiamentos", async () => {
    const { client, id } = await withSyncedTask({ dueDate: "2026-03-20" });
    await client.edit("tasks", id, { dueDate: "2026-03-21" });
    await client.edit("tasks", id, { dueDate: "2026-03-25" });
    expect(client.pending).toHaveLength(2);
    expect(client.replica.working.tasks[0].data.postponements).toHaveLength(2);
    await matchesServer(client.replica);
  });

  it("não conta um adiamento quando a data foi tirada antes de escolher a nova", async () => {
    const { client, id } = await withSyncedTask({ dueDate: "2026-03-20", dueTime: "09:00" });
    await client.edit("tasks", id, { dueDate: null });
    await client.edit("tasks", id, { dueDate: "2026-03-21" });
    expect(client.replica.working.tasks[0].data.postponements).toBeUndefined();
    expect(client.replica.working.tasks[0].data).toMatchObject({ dueDate: "2026-03-21", dueTime: null });
    await matchesServer(client.replica);
  });

  it("une nome, cor e preferências e mantém as revisões que o servidor confere", async () => {
    const client = account();
    const project = await client.run("POST", "/projects", { name: "Casa" });
    const section = await client.run("POST", `/projects/${project.id}/sections`, { name: "Cozinha" });
    const label = await client.run("POST", "/labels", { name: "casa" });
    client.settle();
    await client.edit("projects", project.id, { name: "Lar" });
    await client.edit("projects", project.id, { color: "azul" });
    await client.edit("sections", section.id, { name: "Sala" });
    await client.edit("sections", section.id, { name: "Quarto" });
    await client.edit("labels", label.id, { name: "lar" });
    await client.edit("labels", label.id, { name: "moradia" });
    await client.run("PATCH", "/preferences", { todayLayout: "board" });
    await client.run("PATCH", "/preferences", { upcomingLayout: "list" });
    await client.run("PATCH", "/preferences", { todayLayout: "list" });
    expect(client.pending.map(({ path, body }) => [path.split("/")[1], body])).toEqual([
      ["projects", { revision: 1, name: "Lar", color: "azul" }],
      ["sections", { revision: 1, name: "Quarto" }],
      ["labels", { revision: 1, name: "moradia" }],
      ["preferences", { todayLayout: "list", upcomingLayout: "list" }],
    ]);
    // Uma operação seguinte depende da revisão que o servidor terá.
    await client.run("POST", `/projects/${project.id}/archive`, { revision: client.revisionOf(project.id) });
    await matchesServer(client.replica);
  });

  it.each([
    ["tasks", { title: "Nova" }, { title: "Final", description: "Detalhes" }],
    ["projects", { name: "Novo" }, { name: "Final", color: "azul" }],
    ["labels", { name: "nova" }, { name: "final" }],
  ])("põe a edição dentro da criação em %s, com os IDs e a hora da criação", async (collection, body, fields) => {
    const client = account();
    const { id } = await client.run("POST", `/${collection}`, body);
    const [created] = client.pending;
    await client.edit(collection, id, fields);
    await client.edit(collection, id, fields);
    expect(client.pending).toEqual([{ ...created, body: { ...created.body as object, ...fields } }]);
    expect(client.revisionOf(id)).toBe(1);
    await matchesServer(client.replica);
  });

  it.each([["tasks", { title: "Nova" }], ["projects", { name: "Novo" }], ["labels", { name: "nova" }]])(
    "anula a criação e a exclusão em %s", async (collection, body) => {
      const client = account();
      await client.run("POST", "/tasks", { title: "Fica" });
      const { id } = await client.run("POST", `/${collection}`, body);
      await client.remove(collection, id);
      expect(client.pending.map((operation) => (operation.body as { title: string }).title)).toEqual(["Fica"]);
      await matchesServer(client.replica);
    },
  );

  it("nunca altera uma operação que pode ter chegado ao servidor", async () => {
    const { client, id } = await withSyncedTask();
    await client.edit("tasks", id, { title: "Enviada" });
    const created = await client.run("POST", "/tasks", { title: "Criada e enviada" });
    client.send();
    const sent = structuredClone(client.pending);
    await client.edit("tasks", id, { title: "Depois" });
    await client.edit("tasks", id, { title: "Mais tarde" });
    await client.edit("tasks", created.id, { title: "Outra" });
    await client.remove("tasks", created.id);
    expect(client.pending.slice(0, 2)).toEqual(sent);
    expect(client.pending.slice(2).map(({ method, body }) => [method, (body as { title?: string } | undefined)?.title])).toEqual([
      ["PATCH", "Mais tarde"], ["PATCH", "Outra"], ["DELETE", undefined],
    ]);
    await matchesServer(client.replica);
  });

  it("não junta entidades diferentes, mas alcança a própria entidade por trás delas", async () => {
    const client = account();
    const one = await client.run("POST", "/tasks", { title: "Um" });
    const two = await client.run("POST", "/tasks", { title: "Dois" });
    client.settle();
    await client.edit("tasks", one.id, { title: "Um A" });
    await client.edit("tasks", two.id, { title: "Dois A" });
    await client.edit("tasks", one.id, { title: "Um B" });
    expect(client.pending.map(({ body }) => (body as { title: string }).title)).toEqual(["Um B", "Dois A"]);
    await matchesServer(client.replica);
  });

  it("respeita a ordem quando uma operação no meio depende da mesma entidade", async () => {
    const { client, id } = await withSyncedTask();
    await client.edit("tasks", id, { title: "Antes" });
    await client.run("POST", `/tasks/${id}/complete`, { revision: client.revisionOf(id) });
    await client.run("POST", `/tasks/${id}/reopen`, { revision: client.revisionOf(id) });
    await client.edit("tasks", id, { title: "Depois" });
    const label = await client.run("POST", "/labels", { name: "casa" });
    // A etiqueta precisa existir antes de a tarefa usá-la.
    await client.edit("tasks", id, { labelIds: [label.id] });
    expect(client.pending.map(({ method, path }) => `${method} ${path.replace(id, "id")}`)).toEqual([
      "PATCH /tasks/id", "POST /tasks/id/complete", "POST /tasks/id/reopen", "PATCH /tasks/id", "POST /labels", "PATCH /tasks/id",
    ]);
    await matchesServer(client.replica);
  });

  it("não troca a ordem de nomes de etiqueta que só um registro pode ter por vez", async () => {
    const client = account();
    const one = await client.run("POST", "/labels", { name: "a" });
    const two = await client.run("POST", "/labels", { name: "b" });
    client.settle();
    await client.edit("labels", one.id, { name: "c" });
    await client.edit("labels", two.id, { name: "d" });
    await client.edit("labels", one.id, { name: "b" });
    expect(client.pending).toHaveLength(3);
    await matchesServer(client.replica);
  });

  it("deixa ordem, subtarefas, recorrência, conclusão e comentários como foram feitos", async () => {
    const { client, id } = await withSyncedTask();
    const child = await client.run("POST", "/tasks", { title: "Filha", parentId: id });
    await client.run("POST", `/tasks/${child.id}/move`, { revision: client.revisionOf(child.id), target: { type: "promote" } });
    await client.run("POST", `/tasks/${child.id}/comments`, { body: "Oi" });
    const recurrence = { frequency: "daily", anchorDate: "2026-03-20" };
    await client.edit("tasks", id, { recurrence });
    await client.edit("tasks", id, { recurrence: { ...recurrence, frequency: "weekly" } });
    const recurring = await client.run("POST", "/tasks", { title: "Regar", dueDate: "2026-03-20", recurrence: { frequency: "daily" } });
    await client.edit("tasks", recurring.id, { dueDate: "2026-03-25" });
    expect(client.pending).toHaveLength(7);
    await client.remove("tasks", child.id);
    expect(client.pending).toHaveLength(8);
  });

  it("não adianta o fuso horário para antes de uma conclusão", async () => {
    const { client, id } = await withSyncedTask();
    await client.run("PATCH", "/preferences", { timezone: "America/Sao_Paulo" });
    await client.run("POST", `/tasks/${id}/complete`, { revision: 1 });
    await client.run("PATCH", "/preferences", { timezone: "Asia/Tokyo" });
    expect(client.pending).toHaveLength(3);
  });
});

describe("queueEntries", () => {
  it("descreve cada operação só com o tipo, os campos e o nome, inclusive do que já foi excluído", async () => {
    const { client, id } = await withSyncedTask();
    await client.edit("tasks", id, { title: "Pão", description: "Texto particular" });
    await client.run("POST", `/tasks/${id}/comments`, { body: "Comentário particular" });
    const project = await client.run("POST", "/projects", { name: "Casa" });
    await client.run("POST", `/projects/${project.id}/sections`, { name: "Sala" });
    await client.run("PATCH", "/preferences", { todayLayout: "board" });
    await client.remove("tasks", id);
    const entries = queueEntries(client.replica);
    expect(entries.map(({ target, action, fields, name }) => [target, action, fields, name])).toEqual([
      ["task", "edit", ["title", "description"], "Comprar pão"],
      ["comment", "create", [], "Comprar pão"],
      ["project", "create", [], "Casa"],
      ["section", "create", [], "Sala"],
      ["preferences", "edit", ["todayLayout"], undefined],
      ["task", "delete", [], "Comprar pão"],
    ]);
    expect(JSON.stringify(entries)).not.toContain("particular");
    expect(entries.map(({ id }) => id)).toEqual(client.pending.map((operation: Operation) => operation.id));
  });
});
