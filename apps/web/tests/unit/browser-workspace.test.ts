import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { handleLocal, newWorkspace } from "@feito/core/product/local-executor";
import { readServerVersion, syncProtocol } from "@feito/core/domain/protocol";
import type { Operation } from "@feito/core/product/replica";
import type { Session } from "@feito/core/types";
import { createProfileWorkspace } from "@feito/ui/client/workspace";
import type { ProfileRecord, ProfileStore, Selection, SpaceData } from "@feito/core/sqlite/profile";

const headers = { "Content-Type": "application/json" };
const init = (method: string, body?: unknown) => ({ method, headers, body: JSON.stringify(body) });
const accountA = { id: "f31dfa86-5de4-40e0-881c-ec0d72ba9fc3", email: "ana@feito.test" };
const accountB = { id: "395e9c59-e425-4554-872c-86d9dfcdaeca", email: "bea@feito.test" };

function memoryStorage() {
  let generation = 0;
  let selection: Selection = { epoch: "", space: { kind: "none" }, discoverSession: true };
  const records = new Map<string, SpaceData>();
  const key = () => selection.space.kind === "account" ? selection.space.user.id : selection.space.kind;
  let fail = false;
  const storage: ProfileStore = {
    read: async () => structuredClone({ generation, selection, data: records.get(key()) } satisfies ProfileRecord),
    async commit(expected, update) {
      if (generation !== expected) return false;
      if (fail) {
        fail = false;
        throw new DOMException("Sem espaço", "QuotaExceededError");
      }
      selection = structuredClone(update.selection ?? selection);
      if (update.deleteAccount) records.delete(update.deleteAccount);
      if (update.data) records.set(key(), structuredClone(update.data));
      if (update.localIfMissing && !records.has("local")) records.set("local", structuredClone(update.localIfMissing));
      generation++;
      return true;
    },
  };
  return { storage, records, failNext: () => { fail = true; } };
}

function server() {
  const accounts = new Map([accountA, accountB].map(({ id }) => [id, { workspace: newWorkspace(), cursor: 0 }]));
  const appliedCounts = new Map<string, number>();
  let cookie: Session["user"] | undefined;
  let online = true;
  let lost = false;
  const applied = new Set<string>();
  const pushes: (Operation & { userId: string })[] = [];
  const pushGate = Promise.withResolvers<void>();
  const pushed = Promise.withResolvers<void>();
  let blockPush = false;
  let logouts = 0;
  return {
    pushes, appliedCounts, pushed: pushed.promise, release: pushGate.resolve,
    logouts: () => logouts,
    signIn: (user?: Session["user"]) => { cookie = user; },
    block: () => { blockPush = true; },
    offline: () => { online = false; },
    online: () => { online = true; },
    lose: () => { lost = true; },
    async network(url: string, request: RequestInit) {
      if (!online) throw new TypeError("Offline");
      if (url === "/api/v1/auth/login") {
        const { email } = JSON.parse(String(request.body)) as { email: string };
        cookie = email === accountA.email ? accountA : accountB;
        return Response.json({ user: cookie, mustChangePassword: false } satisfies Session);
      }
      if (url === "/api/v1/auth/logout") {
        logouts++;
        cookie = undefined;
        return new Response(null, { status: 204 });
      }
      if (!cookie) return Response.json({ error: { code: "UNAUTHENTICATED" } }, { status: 401 });
      const user = cookie;
      const account = accounts.get(user.id)!;
      const expected = new Headers(request.headers).get("X-Feito-Account");
      if (expected && expected !== user.id) {
        return Response.json({ error: { code: "DESKTOP_ACCOUNT_CHANGED" } }, { status: 409 });
      }
      if (url === "/api/v1/auth/session") return Response.json({ user, mustChangePassword: false });
      if (request.method !== "POST") {
        const requested = new URL(url, "https://feito.test").searchParams.get("cursor");
        return Response.json({
          cursor: account.cursor,
          workspace: requested !== null && Number(requested) === account.cursor ? null : account.workspace,
          user,
        });
      }
      const operation = JSON.parse(String(request.body)) as Operation & { userId: string };
      expect(operation.userId).toBe(user.id);
      pushes.push(operation);
      pushed.resolve();
      if (blockPush) await pushGate.promise;
      if (!applied.has(operation.id)) {
        const mutation = await handleLocal(account.workspace, { ...operation, revision: account.cursor });
        expect(mutation.status).toBeLessThan(400);
        account.workspace = mutation.workspace;
        account.cursor++;
        appliedCounts.set(user.id, account.workspace.tasks.length);
        applied.add(operation.id);
      }
      if (lost) {
        lost = false;
        throw new TypeError("Resposta perdida");
      }
      return Response.json({ outcome: "applied" });
    },
  };
}

type Controller = ReturnType<typeof createProfileWorkspace>;
const login = (client: Controller, email = accountA.email) => client.fetch("/api/v1/auth/login", init("POST", { email, password: "sintética" }));
const add = (client: Controller, title: string) => client.fetch("/api/v1/tasks", init("POST", { title }));
async function title(client: Controller, id: string) {
  const reply = await client.fetch("/api/v1/tasks/" + id, init("GET"));
  if (!reply.ok) return null;
  return (await reply.json() as { title: string }).title;
}

describe("espaços no navegador", () => {
  it("reabre o espaço local, repete commits concorrentes e não confirma falha de quota", async () => {
    const persisted = memoryStorage();
    const options = { storage: persisted.storage, network: vi.fn() };
    const first = createProfileWorkspace(options);
    await first.openLocal("pt-BR");
    const second = createProfileWorkspace(options);
    await second.refresh();

    const [one, two] = await Promise.all([add(first, "Compras"), add(second, "Cozinha")]);
    expect([one.status, two.status]).toEqual([201, 201]);
    const a = await one.json();
    const b = await two.json();

    persisted.failNext();
    expect((await add(second, "Descartado")).status).toBe(503);
    const reopened = createProfileWorkspace(options);
    await reopened.refresh();
    expect(await title(reopened, a.id)).toBe("Compras");
    expect(await title(reopened, b.id)).toBe("Cozinha");
    const local = persisted.records.get("local");
    expect(local && "workspace" in local && local.workspace.tasks).toHaveLength(2);
    expect(options.network).not.toHaveBeenCalled();
  });

  it("leva a tarefa ao servidor antes de enviar o anexo dela e cancela o envio a pedido", async () => {
    const { storage } = memoryStorage();
    const remote = server();
    const uploads: { path: string; synced: number; init: RequestInit }[] = [];
    let hold = false;
    const client = createProfileWorkspace({
      storage,
      network: async (url, request) => {
        if (!url.endsWith("/attachments")) return remote.network(url, request);
        uploads.push({ path: url, synced: remote.appliedCounts.get(accountA.id) ?? 0, init: request });
        if (!hold) return Response.json({ id: "anexo" }, { status: 201 });
        return new Promise((_, reject) => request.signal!.addEventListener("abort", () => reject(new TypeError("Cancelado"))));
      },
    });
    await login(client);
    await client.sync();
    const task = await (await add(client, "Com anexo")).json() as { id: string };
    const path = `/api/v1/tasks/${task.id}/attachments`;
    const body = new Blob(["bytes"]);
    expect((await client.fetch(path, { method: "POST", body })).status).toBe(201);
    expect(uploads).toMatchObject([{ path, synced: 1 }]);
    expect(uploads[0].init.body).toBe(body);
    expect(new Headers(uploads[0].init.headers).get("X-Feito-Account")).toBe(accountA.id);

    hold = true;
    const controller = new AbortController();
    const sending = client.fetch(path, { method: "POST", body, signal: controller.signal });
    await vi.waitFor(() => expect(uploads).toHaveLength(2));
    controller.abort();
    expect((await sending).status).toBe(503);
  });

  it("espera um servidor compatível para enviar a fila, sem perder nada dela", async () => {
    const remote = server();
    let protocol: unknown = syncProtocol;
    const checkServer = vi.fn(async () => readServerVersion("1.1.0", { version: "9.0.0", protocol }));
    const client = createProfileWorkspace({ storage: memoryStorage().storage, network: remote.network, checkServer });
    await login(client);
    await client.sync();
    expect(client.getStatus()).toMatchObject({ sync: "current", server: { server: "9.0.0", compatibility: { status: "compatible" } } });

    protocol = { oldest: 998, current: 999 };
    await add(client, "Na fila");
    await client.sync({ force: true });
    expect(client.getStatus()).toMatchObject({ sync: "error", pending: 1, server: { compatibility: { status: "incompatible", update: "app" } } });
    expect(client.getStatus().error).toContain("Atualize este app");
    expect(remote.pushes).toEqual([]);

    checkServer.mockRejectedValueOnce(new TypeError("Offline"));
    await client.sync({ force: true });
    expect(client.getStatus()).toMatchObject({ sync: "offline", pending: 1 });

    protocol = syncProtocol;
    await client.sync({ force: true });
    expect(client.getStatus()).toMatchObject({ sync: "current", pending: 0 });
    expect(remote.pushes).toHaveLength(1);
  });

  it("não envia anexos do espaço sem conta", async () => {
    const network = vi.fn(async () => new Response(null, { status: 401 }));
    const client = createProfileWorkspace({ storage: memoryStorage().storage, network });
    await client.openLocal("pt-BR");
    const task = await (await add(client, "Local")).json() as { id: string };
    network.mockClear();
    const reply = await client.fetch(`/api/v1/tasks/${task.id}/attachments`, { method: "POST", body: new Blob(["bytes"]) });
    expect(reply.status).toBe(422);
    expect(network).not.toHaveBeenCalled();
  });

  it("retoma o mesmo ID e a mesma autoria depois de perder a resposta de uma gravação", async () => {
    const persisted = memoryStorage();
    const remote = server();
    const options = { storage: persisted.storage, network: remote.network };
    const first = createProfileWorkspace(options);
    await first.refresh();
    expect((await login(first)).ok).toBe(true);
    await first.sync();

    remote.lose();
    const created = await add(first, "Ação offline");
    const { id } = await created.json();
    await first.sync();
    expect(first.getStatus()).toMatchObject({ pending: 1, sync: "error" });

    const reopened = createProfileWorkspace(options);
    await reopened.refresh();
    expect(await title(reopened, id)).toBe("Ação offline");
    await reopened.sync();
    expect(reopened.getStatus()).toMatchObject({ pending: 0, sync: "current" });
    expect(remote.pushes).toHaveLength(2);
    expect(remote.pushes[0]).toEqual(remote.pushes[1]);
    expect(remote.appliedCounts.get(accountA.id)).toBe(1);
    expect(await title(reopened, id)).toBe("Ação offline");
  });

  it("junta as edições feitas sem conexão e atualiza a contagem e o estado em todas as abas", async () => {
    const persisted = memoryStorage();
    const remote = server();
    const tabs: Controller[] = [];
    const locks = new Map<string, Promise<unknown>>();
    const open = () => {
      const others = () => tabs.filter((tab) => tab !== client);
      const client: Controller = createProfileWorkspace({
        storage: persisted.storage, network: remote.network,
        exclusive: (name, run) => {
          const next = (locks.get(name) ?? Promise.resolve()).then(run);
          locks.set(name, next.catch(() => undefined));
          return next;
        },
        changed: () => { for (const tab of others()) void tab.refresh(); },
        report: (report) => { for (const tab of others()) tab.adopt(report); },
      });
      tabs.push(client);
      return client;
    };
    const first = open();
    const second = open();
    await first.refresh();
    await login(first);
    await first.sync();
    await second.refresh();

    remote.offline();
    const { id } = await (await add(first, "Rascunho")).json();
    await first.sync();
    await vi.waitFor(() => expect(second.getStatus()).toMatchObject({ pending: 1, sync: "offline" }));
    for (const next of ["Um", "Dois", "Três"]) {
      const { revision } = await (await first.fetch("/api/v1/tasks/" + id, init("GET"))).json();
      expect((await first.fetch("/api/v1/tasks/" + id, init("PATCH", { revision, title: next }))).status).toBe(200);
    }
    await first.sync();
    expect(first.getStatus().pending).toBe(1);
    const entries = await second.queue();
    expect(entries).toMatchObject([{ target: "task", action: "create", name: "Três" }]);

    remote.online();
    remote.block();
    const synced = first.sync();
    await remote.pushed;
    expect(second.getStatus()).toMatchObject({ pending: 1, sync: "syncing", sending: [entries[0].id] });
    remote.release();
    await synced;
    await vi.waitFor(() => expect(second.getStatus()).toMatchObject({ pending: 0, sync: "current", sending: undefined }));
    expect(await second.queue()).toEqual([]);
    expect(remote.pushes).toHaveLength(1);
    expect(remote.pushes[0]).not.toHaveProperty("sent");
    expect(await title(second, id)).toBe("Três");
  });

  it("deixa de mostrar a falha anterior quando outra aba já trouxe a revisão", async () => {
    const persisted = memoryStorage();
    const remote = server();
    const options = { storage: persisted.storage, network: remote.network };
    const first = createProfileWorkspace(options);
    await first.refresh();
    await login(first);
    await first.sync();
    const second = createProfileWorkspace(options);
    await second.refresh();
    await second.sync();
    remote.offline();
    await second.sync({ force: true });
    expect(second.getStatus().sync).toBe("offline");
    remote.online();
    await second.sync({ revision: 0 });
    expect(second.getStatus()).toMatchObject({ sync: "current", error: undefined });
  });

  it("preserva uma fila com sessão expirada e só a envia autenticada na conta de origem", async () => {
    const persisted = memoryStorage();
    const remote = server();
    const client = createProfileWorkspace({ storage: persisted.storage, network: remote.network });
    await client.refresh();
    await login(client);
    await client.sync();
    remote.signIn();
    const task = await (await add(client, "Pendente da Ana")).json();
    await client.sync();
    expect(client.getStatus()).toMatchObject({ pending: 1, sync: "login" });

    await login(client, accountB.email);
    await client.sync();
    expect(await title(client, task.id)).toBeNull();
    expect(remote.pushes).toEqual([]);

    await login(client);
    await client.sync();
    expect(client.getStatus()).toMatchObject({ pending: 0, sync: "current" });
    expect(remote.pushes.map((operation) => operation.userId)).toEqual([accountA.id]);
    expect(remote.appliedCounts.get(accountB.id)).toBeUndefined();
    await login(client, accountB.email);
    await client.sync();
    expect(await title(client, task.id)).toBeNull();
  });

  it("sair offline apaga somente a conta, invalida abas e não aceita a confirmação tardia da fila", async () => {
    const persisted = memoryStorage();
    const remote = server();
    const options = { storage: persisted.storage, network: remote.network };
    const first = createProfileWorkspace(options);
    const switched = vi.fn();
    const forgotten = vi.fn();
    const second = createProfileWorkspace({ ...options, onSwitch: switched, onForget: forgotten });
    await first.openLocal("pt-BR");
    const localTask = await (await add(first, "Guardada localmente")).json();
    await login(first);
    await first.sync();
    await second.refresh();
    switched.mockClear();

    remote.block();
    const accountTask = await (await add(first, "Pendente desta conta")).json();
    await remote.pushed;
    const { epoch } = second.getStatus();
    expect(await second.logout(false, epoch)).toEqual({ pending: 1 });
    expect(forgotten).not.toHaveBeenCalled();
    expect(await title(second, accountTask.id)).toBe("Pendente desta conta");

    remote.offline();
    await second.logout(true, epoch);
    expect(forgotten).toHaveBeenCalledExactlyOnceWith(accountA.id);
    await first.refresh();
    expect(first.getStatus().space.kind).toBe("none");
    expect(switched).toHaveBeenCalledOnce();
    expect(persisted.records.has(accountA.id)).toBe(false);
    remote.release();
    await first.sync();
    expect(persisted.records.has(accountA.id)).toBe(false);

    const reopened = createProfileWorkspace(options);
    await reopened.reconnect();
    expect(reopened.getStatus().space.kind).toBe("none");
    await reopened.openLocal("pt-BR");
    expect(await title(reopened, localTask.id)).toBe("Guardada localmente");
    remote.online();
    await reopened.reconnect();
    expect(remote.logouts()).toBe(1);
    expect(persisted.records.has(accountA.id)).toBe(false);
  });
  it("importa Todoist, exporta CSV e restaura o backup no espaço sem conta", async () => {
    const persisted = memoryStorage();
    const network = vi.fn();
    const client = createProfileWorkspace({ storage: persisted.storage, network });
    await client.openLocal("pt-BR");
    const csv = readFileSync(new URL("../fixtures/todoist/casa-nova.csv", import.meta.url), "utf8");
    const body = new Blob([JSON.stringify({ files: [{ name: "casa-nova.csv", content: csv }] })], {
      type: "application/json",
    });
    const request = {
      method: "POST",
      headers: { ...headers, "X-Operation-Id": crypto.randomUUID() },
      body,
    };
    const preview = await client.fetch("/api/v1/import/sources/todoist/preview", request);
    expect(preview.ok).toBe(true);
    const { previewToken, counts } = await preview.json();
    expect(counts).toMatchObject({ projects: 1 });
    const confirm = { ...request, headers: { ...request.headers, "X-Preview-Token": previewToken } };
    const saved = await (await client.fetch("/api/v1/import/sources/todoist/confirm", confirm)).json();
    const replayed = await (await client.fetch("/api/v1/import/sources/todoist/confirm", confirm)).json();
    expect(saved.summary).toEqual(counts);
    expect(replayed).toEqual({ operationId: saved.operationId, summary: saved.summary });
    const exported = await client.fetch("/api/v1/projects/" + saved.projectIds[0] + "/export?format=todoist", init("GET"));
    expect(exported.headers.get("Content-Type")).toContain("text/csv");
    expect(await exported.text()).toContain("Ligar para a companhia de luz");

    const backup = await client.fetch("/api/v1/export", init("GET"));
    const restore = createProfileWorkspace({ storage: memoryStorage().storage, network });
    await restore.openLocal("pt-BR");
    request.headers["X-Operation-Id"] = crypto.randomUUID();
    request.body = await backup.blob();
    const restoring = await (await restore.fetch("/api/v1/import/preview", request)).json();
    expect(restoring).toMatchObject({ destination: { empty: true }, counts: { projects: 2 } });
    const restored = await restore.fetch("/api/v1/import/confirm", {
      ...request, headers: { ...request.headers, "X-Preview-Token": restoring.previewToken, "X-Restore-Mode": "merge", "X-Restore-Preferences": "backup" },
    });
    expect(restored.ok).toBe(true);
    const imported = await (await restore.fetch("/api/v1/projects", init("GET"))).json();
    expect(imported.projects).toEqual(expect.arrayContaining([expect.objectContaining({ name: "casa-nova" })]));
    expect(network).not.toHaveBeenCalled();
  });

});
