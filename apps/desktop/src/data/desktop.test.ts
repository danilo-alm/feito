import { describe, expect, it, vi } from "vitest";
import type { Me, TaskAttachment, TaskAttachments, ProjectPage, TaskComment, TaskComments, TaskDetail } from "@feito/core/types";
import type { Task } from "@feito/core/domain/product";
import { memoryCopies } from "./attachment-copies";
import { memoryFiles } from "./attachments";
import { createDesktop, openFailure, recoveryFailure, type Bridge } from "./desktop";
import { handleLocal, newWorkspace, type LocalRequest } from "./local";
import { memoryDesktopBridge } from "./memory-bridge";
import { restoreLocalWorkspace } from "@feito/core/portability/local";
import type { PortableDocument } from "@feito/core/portability/document";
import type { RestoreOptions } from "@feito/core/types";
import { syncProtocol } from "@feito/core/domain/protocol";

const origin = "https://feito.example";
const owner = { id: "b1fa8244-3300-4383-abb7-80fd5216a6fb", email: "feito@example.test" };
const alternate = { id: "ff7ca7e8-46ae-4f7d-aba0-6e6a27713090", email: "outra@example.test" };

function testBridge(serverOrigin = origin) {
  let workspace = newWorkspace();
  let cursor = 0;
  let connectedUser: typeof owner | undefined;
  let online = true;
  let health: { version: string; protocol?: unknown } = { version: "1.4.0", protocol: syncProtocol };
  let loseNextResponse = false;
  const loginEmails: string[] = [];
  let blockedWrites = false;
  let rejectedTaskTitle: string | undefined;
  let incremental: { from: number; changes: unknown } | undefined;
  let incrementalPulls = 0;
  const attempts: Array<LocalRequest & { id: string }> = [];
  const receipts = new Map<string, string>();

  async function changeServer(request: LocalRequest) {
    const result = await handleLocal(workspace, request);
    expect(result.status).toBeLessThan(400);
    workspace = result.workspace;
    cursor++;
    return result.body as TaskDetail;
  }

  const memory = memoryDesktopBridge(async (remoteOrigin, method, path, body, upload) => {
    expect(remoteOrigin).toBe(serverOrigin);
    if (!online) throw new Error("Sem internet");
    if (method === "GET" && path === "/api/health/live") {
      return { status: 200, body: { status: "ok", ...health } };
    }
    if (method === "POST" && path === "/api/v1/auth/login") {
      const { email } = body as { email: string };
      loginEmails.push(email);
      connectedUser = email === alternate.email ? alternate : owner;
      return { status: 200, body: { user: connectedUser, mustChangePassword: false } };
    }
    if (method === "POST" && path === "/api/v1/auth/logout") {
      connectedUser = undefined;
      return { status: 204, body: null };
    }
    if (!connectedUser) return { status: 401, body: null };
    if (method === "GET" && path === "/api/v1/auth/session") return { status: 200, body: { user: connectedUser, mustChangePassword: false } };
    if (method === "POST" && path === "/api/v1/import/preview") return { status: 200, body: { previewToken: "prévia" } };
    if (method === "POST" && path === "/api/v1/import/confirm") {
      expect(upload?.previewToken).toBe("prévia");
      const restored = restoreLocalWorkspace(workspace, JSON.parse(body as string) as PortableDocument, upload!.restore as RestoreOptions);
      workspace = restored.workspace;
      cursor++;
      return { status: 200, body: { operationId: upload!.operationId, summary: {}, taskIds: Object.fromEntries(restored.taskIds) } };
    }
    const url = new URL(path, serverOrigin);
    expect(url.pathname).toBe("/api/v1/desktop-sync");
    if (method === "GET") {
      if (incremental && url.searchParams.get("incremental") === "1"
        && url.searchParams.get("cursor") === String(incremental.from)) {
        incrementalPulls++;
        return { status: 200, body: { user: connectedUser, cursor, workspace: null, changes: incremental.changes } };
      }
      return {
        status: 200,
        body: {
          user: connectedUser,
          cursor, workspace: url.searchParams.get("cursor") === String(cursor) ? null : structuredClone(workspace),
        },
      };
    }

    if (blockedWrites) throw new Error("Não foi possível enviar a operação.");
    const operation = body as LocalRequest & { id: string; userId?: string };
    expect(operation.userId).toBe(connectedUser.id);
    attempts.push(structuredClone(operation));
    if ((operation.body as { title?: string } | undefined)?.title === rejectedTaskTitle && rejectedTaskTitle) {
      return { status: 422, body: { error: { message: "Alteração rejeitada para o teste." } } };
    }
    if (receipts.has(operation.id)) {
      expect(JSON.stringify(operation)).toBe(receipts.get(operation.id));
    } else {
      await changeServer({ ...operation, replay: true });
      receipts.set(operation.id, JSON.stringify(operation));
    }
    if (loseNextResponse) {
      loseNextResponse = false;
      throw new Error("A resposta se perdeu depois da gravação.");
    }
    return { status: 200, body: { outcome: "applied" } };
  });

  return {
    bridge: memory.bridge, getMeta: memory.getMeta, getLayer: memory.getLayer, files: memory.files,
    changeServer, attempts, receipts, loginEmails,
    setOnline: (value: boolean) => { online = value; },
    setHealth: (value: typeof health) => { health = value; },
    rejectTask: (title: string) => { rejectedTaskTitle = title; },
    setBlockedWrites: (value: boolean) => { blockedWrites = value; },
    incrementally: (changes: unknown) => { incremental = { from: cursor, changes }; },
    incrementalPulls: () => incrementalPulls,
    taskRecord: (id: string) => workspace.tasks.find((task) => task.id === id),
    loseResponse: () => { loseNextResponse = true; },
    expireSession: () => { connectedUser = undefined; },
    taskCount: () => workspace.tasks.length,
    comments: () => workspace.comments,
  };
}

function createTask(client: ReturnType<typeof createDesktop>, title: string) {
  return client.fetch("/api/v1/tasks", { method: "POST", body: JSON.stringify({ title }) });
}

function readTask(client: ReturnType<typeof createDesktop>, id: string) {
  return client.fetch(`/api/v1/tasks/${id}`, { method: "GET" });
}

describe("compatibilidade com o servidor", () => {
  it("bloqueia o login antes de enviar as credenciais a um servidor de protocolo incompatível", async () => {
    const server = testBridge();
    server.setHealth({ version: "999.0.0", protocol: { oldest: 999, current: 999 } });
    const client = createDesktop(server.bridge, vi.fn());
    await expect(client.connect(origin, owner.email, "senha de teste")).rejects.toThrow("O servidor usa o Feito 999.0.0, incompatível com a versão");
    await expect(client.connect(origin, owner.email, "senha de teste")).rejects.toThrow("Atualize este app");
    expect(server.loginEmails).toEqual([]);
  });

  it("preserva a fila após uma atualização incompatível e sincroniza na próxima tentativa compatível", async () => {
    const server = testBridge();
    const client = createDesktop(server.bridge, vi.fn());
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    server.setHealth({ version: "999.0.0", protocol: { oldest: 999, current: 999 } });
    await createTask(client, "Tarefa na fila");
    await client.sync();
    expect(client.getStatus()).toMatchObject({
      sync: "error", server: { pending: 1 },
      version: { compatibility: { status: "incompatible", update: "app" } },
    });
    expect(server.attempts).toEqual([]);
    server.setHealth({ version: "999.0.0", protocol: syncProtocol });
    await client.sync();
    expect(client.getStatus()).toMatchObject({ sync: "current", server: { pending: 0 } });
    expect(server.attempts).toHaveLength(1);
  });
});

describe("idioma do primeiro espaço local", () => {
  it("usa o idioma conhecido", async () => {
    const { bridge, getMeta, getLayer } = testBridge();
    const client = createDesktop(bridge, vi.fn(), vi.fn(), () => "de");
    await client.initialize();
    expect(client.getStatus()).toMatchObject({ active: "local", hasLocal: true });
    expect(getLayer(getMeta()!.localId!)?.preferences.locale).toBe("de");
  });

  it("nasce só com a Entrada: o conteúdo inicial vem no fim do primeiro acesso", async () => {
    const { bridge, getMeta, getLayer } = testBridge();
    const client = createDesktop(bridge, vi.fn(), vi.fn(), () => "fr");
    await client.initialize();
    const layer = getLayer(getMeta()!.localId!)!;
    expect(layer.projects.map(({ isInbox }) => isInbox)).toEqual([true]);
    expect(layer.tasks).toEqual([]);
  });
});

describe("sincronização do desktop", () => {
  it("edita o endereço e substitui a conexão sem persistir a senha", async () => {
    const nextOrigin = "https://novo.feito.example";
    const old = testBridge();
    const next = testBridge(nextOrigin);
    const bridge: Bridge = { ...old.bridge, request: (address, method, path, body) =>
      (address === nextOrigin ? next.bridge : old.bridge).request(address, method, path, body) };
    const client = createDesktop(bridge, vi.fn());
    await client.connect(origin, owner.email, "senha anterior");
    await client.sync();
    next.setOnline(false);
    await expect(client.updateConnection(origin, nextOrigin, owner.email, "senha nova")).rejects.toThrow("Sem internet");
    expect(client.getStatus().servers).toHaveLength(1);
    expect(client.getStatus().server?.origin).toBe(origin);
    next.setOnline(true);
    await client.updateConnection(origin, nextOrigin, owner.email, "senha nova");
    await client.sync();
    expect(client.getStatus().servers).toEqual([expect.objectContaining({ origin: nextOrigin, email: owner.email })]);
    expect(JSON.stringify(await bridge.readMeta())).not.toContain("senha nova");
    const reopened = createDesktop(bridge, vi.fn());
    await reopened.initialize();
    expect(reopened.getStatus().servers).toEqual([expect.objectContaining({ origin: nextOrigin })]);
  });

  it("leva a fila para o novo endereço da mesma conta e isola outra conta sem enviar a fila anterior", async () => {
    const server = testBridge();
    const switched = vi.fn();
    const client = createDesktop(server.bridge, vi.fn(), switched);
    await client.connect(origin, owner.email, "senha anterior");
    await client.sync();
    server.setOnline(false);
    const queued = await (await createTask(client, "Da conta anterior")).json() as TaskDetail;
    await client.sync();
    server.setOnline(true);
    await expect(client.updateConnection(origin, origin, alternate.email, "senha nova")).rejects.toThrow("pendentes");
    expect(client.getStatus().server).toMatchObject({ email: owner.email, pending: 1 });
    expect(server.attempts).toHaveLength(0);
    // O servidor mudou de endereço: o mesmo espaço vai junto, com a fila, sem trocar de espaço.
    const moved = "https://novo.feito.example";
    const request = server.bridge.request;
    // Cada endereço tem a sua sessão: sair do endereço antigo não encerra a do novo.
    server.bridge.request = (address, method, path, body) => address === origin && path === "/api/v1/auth/logout"
      ? Promise.resolve({ status: 204, body: null })
      : request(address === moved ? origin : address, method, path, body);
    await client.updateConnection(origin, moved, owner.email, "senha nova");
    expect(client.getStatus().server).toMatchObject({ origin: moved, email: owner.email, pending: 1 });
    await client.sync();
    expect(server.taskRecord(queued.id)).toBeDefined();
    await client.updateConnection(moved, origin, owner.email, "senha nova");
    server.bridge.request = request;
    expect(switched).toHaveBeenCalledTimes(1);
    // A outra conta tem uma base distinta.
    const other = testBridge();
    server.bridge.request = (address, method, path, body) =>
      other.bridge.request(address, method, path, body);
    await client.updateConnection(origin, origin, alternate.email, "senha nova");
    await client.sync();
    expect(client.getStatus().server).toMatchObject({ email: alternate.email, pending: 0 });
    expect((await readTask(client, queued.id)).status).toBe(404);
    expect(switched).toHaveBeenCalledTimes(2);
    server.bridge.request = request;
  });

  it("gerencia o link público na conta vinculada sem gravar no espaço ou na fila", async () => {
    const server = testBridge();
    const { id } = await server.changeServer({ method: "POST", path: "/projects", body: { name: "Viagem" } });
    const path = `/api/v1/projects/${id}/share`;
    const token = crypto.randomUUID();
    let sessionUser = owner;
    let shared = false;
    const request = server.bridge.request;
    const transport = vi.spyOn(server.bridge, "request").mockImplementation(async (remote, method, route, body) => {
      if (route === "/api/v1/auth/session") return { status: 200, body: { user: sessionUser, mustChangePassword: false } };
      if (route !== path) return request(remote, method, route, body);
      expect(remote).toBe(origin);
      expect(body).toBeUndefined();
      if (method === "DELETE") {
        shared = false;
        return { status: 204, body: null };
      }
      if (method === "PUT") shared = true;
      return { status: 200, body: { enabled: shared, token: shared ? token : null } };
    });
    const client = createDesktop(server.bridge, vi.fn());
    expect((await client.fetch(path, { method: "GET" })).status).toBe(422);
    expect(transport).not.toHaveBeenCalled();
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    const stored = await server.bridge.readMeta();

    expect(await (await client.fetch(path, { method: "GET" })).json()).toEqual({ enabled: false, token: null });
    expect(await (await client.fetch(path, { method: "PUT" })).json()).toEqual({ enabled: true, token });
    expect(await (await client.fetch(path, { method: "GET" })).json()).toEqual({ enabled: true, token });
    expect((await client.fetch(path, { method: "DELETE" })).status).toBe(204);
    expect(await server.bridge.readMeta()).toEqual(stored);
    expect(server.attempts).toHaveLength(0);

    sessionUser = alternate;
    transport.mockClear();
    expect((await client.fetch(path, { method: "PUT" })).status).toBe(401);
    expect(transport.mock.calls).toEqual([[origin, "GET", "/api/v1/auth/session"]]);
    expect(client.getStatus().sync).toBe("login");
  });

  it("sincroniza a tarefa antes de enviar o anexo e devolve os bytes sem gravá-los no espaço", async () => {
    const server = testBridge();
    const request = server.bridge.request;
    server.bridge.request = async (...args) => args[2] === "/api/v1/auth/session"
      ? { status: 200, body: { user: owner, mustChangePassword: false } } : request(...args);
    const bytes = new TextEncoder().encode("conteúdo").buffer as ArrayBuffer;
    const upload = vi.fn<NonNullable<Bridge["uploadAttachment"]>>(async (_origin, taskId) => {
      expect(server.taskRecord(taskId)).toBeDefined();
      return { status: 201, body: { id: "anexo" } };
    });
    server.bridge.uploadAttachment = upload;
    server.bridge.readAttachment = async () => ({ status: 200, body: bytes });
    const client = createDesktop(server.bridge, vi.fn());
    const file = new Blob(["bytes"], { type: "audio/mp4" });
    const id = crypto.randomUUID();
    const send = (taskId: string) => client.fetch(`/api/v1/tasks/${taskId}/attachments`, {
      method: "POST", body: file,
      headers: { "X-Attachment-Id": id, "X-File-Name": "nota.m4a", "Content-Type": "audio/mp4", "X-Attachment-Duration-Ms": "1200" },
    });

    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    const task = await (await createTask(client, "Com anexo")).json() as TaskDetail;
    expect((await send(task.id)).status).toBe(201);
    expect(upload.mock.calls).toEqual([[origin, task.id, file, { id, name: "nota.m4a", contentType: "audio/mp4", durationMs: "1200" }]]);

    const stored = await server.bridge.readMeta();
    const content = await client.fetch(`/api/v1/attachments/${id}/content`, { method: "GET" });
    expect(await content.text()).toBe("conteúdo");
    expect(await server.bridge.readMeta()).toEqual(stored);
  });

  it("guarda os anexos do espaço local neste computador, separados das contas", async () => {
    const server = testBridge();
    server.bridge.files = server.files();
    const upload = vi.fn<NonNullable<Bridge["uploadAttachment"]>>();
    server.bridge.uploadAttachment = upload;
    const client = createDesktop(server.bridge, vi.fn());
    const task = await (await createTask(client, "Local")).json() as TaskDetail;
    const path = `/api/v1/tasks/${task.id}/attachments`;
    const id = crypto.randomUUID();
    const send = (to = path, attachmentId = id, name = "Orçamento.m4a") => client.fetch(to, {
      method: "POST", body: new Blob(["bytes"]),
      headers: {
        "X-Attachment-Id": attachmentId, "X-File-Name": encodeURIComponent(name),
        "Content-Type": "audio/x-m4a", "X-Attachment-Duration-Ms": "1200",
      },
    });

    const created = await send();
    expect(created.status).toBe(201);
    const attachment = await created.json() as TaskAttachment;
    expect(attachment).toMatchObject({
      id, taskId: task.id, name: "Orçamento.m4a", contentType: "audio/mp4", kind: "audio", size: 5, durationMs: 1200,
    });
    // Repetir o envio não duplica, e o mesmo id não serve para outra tarefa.
    expect(await (await send()).json()).toEqual(attachment);
    const other = await (await createTask(client, "Outra")).json() as TaskDetail;
    expect((await send(`/api/v1/tasks/${other.id}/attachments`)).status).toBe(409);
    expect((await send(path, crypto.randomUUID(), "a/b.txt")).status).toBe(422);
    expect((await send(`/api/v1/tasks/${crypto.randomUUID()}/attachments`)).status).toBe(404);
    expect(await (await client.fetch(path, { method: "GET" })).json())
      .toEqual({ attachments: [attachment], maxBytes: 200 * 1024 * 1024, maxPerTask: 50 });
    // A tarefa e as listas sabem quantos anexos há antes de abrir a lista.
    const count = async () => {
      const detail = await (await client.fetch(`/api/v1/tasks/${task.id}`, { method: "GET" })).json() as TaskDetail;
      const page = await (await client.fetch(`/api/v1/projects/${task.projectId}`, { method: "GET" })).json() as ProjectPage;
      return [detail.attachmentCount, page.tasks.find((item) => item.id === task.id)?.attachmentCount];
    };
    expect(await count()).toEqual([1, 1]);
    const content = `/api/v1/attachments/${id}/content`;
    expect(await (await client.fetch(content + "?download=1", { method: "GET" })).text()).toBe("bytes");

    await client.connect(origin, owner.email, "senha de teste");
    server.setOnline(false);
    expect((await client.fetch(content, { method: "GET" })).status).toBe(503);
    expect(upload).not.toHaveBeenCalled();
    await client.switchSpace("local");

    expect((await client.fetch(`/api/v1/attachments/${id}`, { method: "DELETE" })).status).toBe(204);
    expect((await client.fetch(content, { method: "GET" })).status).toBe(404);
    expect(await count()).toEqual([0, 0]);
  });

  function attachmentServer() {
    const server = testBridge();
    const files = new Map<string, { attachment: TaskAttachment; bytes: ArrayBuffer }>();
    const state = { online: true, refuse: undefined as { status: number; body: unknown } | undefined, downloads: 0 };
    const request = server.bridge.request;
    server.bridge.request = async (...args) => {
      const [, method, path] = args;
      if (!state.online) throw new Error("Sem internet");
      if (path === "/api/v1/auth/session") return { status: 200, body: { user: owner, mustChangePassword: false } };
      const list = /^\/api\/v1\/tasks\/([^/]+)\/attachments$/.exec(path);
      if (list) {
        if (!server.taskRecord(list[1])) return { status: 404, body: { error: { code: "NOT_FOUND", message: "x" } } };
        const attachments = [...files.values()].map(({ attachment }) => attachment).filter(({ taskId }) => taskId === list[1]);
        return { status: 200, body: { attachments, maxBytes: 1000, maxPerTask: 50 } };
      }
      const item = /^\/api\/v1\/attachments\/([^/]+)$/.exec(path);
      if (item && method === "DELETE") return { status: files.delete(item[1]) ? 204 : 404, body: null };
      const thumbnail = /^\/api\/v1\/attachments\/([^/]+)\/thumbnail$/.exec(path);
      if (thumbnail && method === "PUT") {
        const file = files.get(thumbnail[1])!;
        file.attachment = { ...file.attachment, ...args[3] as { thumbnail: string }, revision: 2 };
        return { status: 200, body: file.attachment };
      }
      return request(...args);
    };
    server.bridge.uploadAttachment = async (_origin, taskId, file, { id, name, contentType }) => {
      if (!state.online) throw new Error("Sem internet");
      if (state.refuse) return state.refuse;
      const attachment: TaskAttachment = {
        id, taskId, name: decodeURIComponent(name), contentType, kind: "file", size: file.size, durationMs: null, thumbnail: null,
        createdAt: "2026-01-01T00:00:00.000Z", revision: 1,
      };
      files.set(id, { attachment, bytes: await file.arrayBuffer() });
      return { status: 201, body: attachment };
    };
    server.bridge.readAttachment = async (_origin, id) => {
      if (!state.online) throw new Error("Sem internet");
      state.downloads++;
      return { status: 200, body: files.get(id)!.bytes };
    };
    server.bridge.copies = memoryCopies();
    const setOnline = (online: boolean) => { state.online = online; server.setOnline(online); };
    return { server, files, state, setOnline };
  }
  const attach = (client: ReturnType<typeof createDesktop>, taskId: string, text: string, id: string = crypto.randomUUID()) =>
    client.fetch(`/api/v1/tasks/${taskId}/attachments`, {
      method: "POST", body: new Blob([text]), headers: { "X-Attachment-Id": id, "X-File-Name": "nota%20fiscal.txt", "Content-Type": "text/plain" },
    });
  const attachmentsOf = async (client: ReturnType<typeof createDesktop>, taskId: string) =>
    await (await client.fetch(`/api/v1/tasks/${taskId}/attachments`, { method: "GET" })).json() as TaskAttachments;
  const contentOf = (client: ReturnType<typeof createDesktop>, id: string) =>
    client.fetch(`/api/v1/attachments/${id}/content`, { method: "GET" });

  it("abre sem conexão os anexos já vistos e mostra os que não estão no computador", async () => {
    const { server, files, state, setOnline } = attachmentServer();
    const changed = vi.fn();
    const client = createDesktop(server.bridge, changed);
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    const task = await (await createTask(client, "Com anexos")).json() as TaskDetail;
    await client.sync();
    const [seen, unseen] = [crypto.randomUUID(), crypto.randomUUID()];
    for (const id of [seen, unseen]) {
      files.set(id, { bytes: new TextEncoder().encode("texto").buffer as ArrayBuffer, attachment: {
        id, taskId: task.id, name: "a.txt", contentType: "text/plain", kind: "file", size: 5, durationMs: null, thumbnail: null,
        createdAt: "2026-01-01T00:00:00.000Z", revision: 1,
      } });
    }
    expect((await attachmentsOf(client, task.id)).attachments.map(({ copy }) => copy?.stored)).toEqual([false, false]);
    expect(await (await contentOf(client, seen)).text()).toBe("texto");
    await vi.waitFor(async () => expect((await client.attachments.usage())?.servers.get(origin)?.bytes).toBe(5));

    setOnline(false);
    const offline = await attachmentsOf(client, task.id);
    expect(offline).toMatchObject({ offline: true, maxBytes: 1000 });
    expect(offline.attachments.map(({ id, copy }) => [id, copy?.stored])).toEqual([[seen, true], [unseen, false]]);
    expect(await (await contentOf(client, seen)).text()).toBe("texto");
    expect((await contentOf(client, unseen)).status).toBe(503);
    expect(state.downloads).toBe(1);

    // A lista mostrada sem conexão é lida de novo quando o servidor volta.
    changed.mockClear();
    setOnline(true);
    await client.sync();
    expect(changed).toHaveBeenCalled();

    await client.attachments.setKeep(origin, false);
    expect(await (await contentOf(client, seen)).text()).toBe("texto");
    expect(state.downloads).toBe(2);
    expect((await client.attachments.usage())?.servers.get(origin)).toEqual({ bytes: 0, pending: 0, keep: false });
  });

  it("guarda o anexo adicionado sem conexão e o envia depois da tarefa", async () => {
    const { server, files, setOnline } = attachmentServer();
    const client = createDesktop(server.bridge, vi.fn());
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    setOnline(false);
    const task = await (await createTask(client, "Criada sem conexão")).json() as TaskDetail;
    const id = crypto.randomUUID();
    const created = await attach(client, task.id, "bytes", id);
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ id, name: "nota fiscal.txt", copy: { stored: true, pending: true } });
    const cancelled = crypto.randomUUID();
    await attach(client, task.id, "outro", cancelled);
    expect((await client.fetch(`/api/v1/attachments/${cancelled}`, { method: "DELETE" })).status).toBe(204);
    expect((await attachmentsOf(client, task.id)).attachments.map((item) => item.id)).toEqual([id]);
    expect(await (await contentOf(client, id)).text()).toBe("bytes");
    expect(await client.unsentItems(origin)).toEqual({ changes: 1, uploads: 1 });

    setOnline(true);
    expect(await client.sendUnsent(origin)).toEqual({ changes: 0, uploads: 0 });
    expect([...files.keys()]).toEqual([id]);
    expect((await attachmentsOf(client, task.id)).attachments).toMatchObject([{ id, copy: { stored: true, pending: false } }]);
  });

  const photo = (client: ReturnType<typeof createDesktop>, taskId: string, id: string) =>
    client.fetch(`/api/v1/tasks/${taskId}/attachments`, {
      method: "POST", body: new Blob(["foto"]), headers: { "X-Attachment-Id": id, "X-File-Name": "a.png", "Content-Type": "image/png" },
    });
  const setThumbnail = (client: ReturnType<typeof createDesktop>, id: string, thumbnail = "/9j/AAAA") =>
    client.fetch(`/api/v1/attachments/${id}/thumbnail`, { method: "PUT", body: JSON.stringify({ thumbnail }) });

  it("guarda a miniatura da foto no espaço local e recusa a que não é de imagem", async () => {
    const server = testBridge();
    server.bridge.files = memoryFiles(() => true);
    const client = createDesktop(server.bridge, vi.fn());
    const task = await (await createTask(client, "Local")).json() as TaskDetail;
    const [image, text] = [crypto.randomUUID(), crypto.randomUUID()];
    await photo(client, task.id, image);
    await attach(client, task.id, "texto", text);
    expect(await (await setThumbnail(client, image)).json()).toMatchObject({ id: image, kind: "image", thumbnail: "/9j/AAAA" });
    expect((await setThumbnail(client, text)).status).toBe(404);
    expect((await setThumbnail(client, image, "texto")).status).toBe(422);
    expect((await attachmentsOf(client, task.id)).attachments.map(({ thumbnail }) => thumbnail)).toEqual(["/9j/AAAA", null]);
  });

  it("mostra a miniatura sem conexão e a envia depois da foto", async () => {
    const { server, files, state, setOnline } = attachmentServer();
    const client = createDesktop(server.bridge, vi.fn());
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    const task = await (await createTask(client, "Fotos")).json() as TaskDetail;
    await client.sync();
    const [sent, waiting] = [crypto.randomUUID(), crypto.randomUUID()];
    await photo(client, task.id, sent);
    expect((await setThumbnail(client, sent)).status).toBe(200);
    expect(files.get(sent)!.attachment.thumbnail).toBe("/9j/AAAA");
    await attachmentsOf(client, task.id);

    setOnline(false);
    await photo(client, task.id, waiting);
    expect(await (await setThumbnail(client, waiting, "/9j/BBBB")).json()).toMatchObject({ thumbnail: "/9j/BBBB", copy: { pending: true } });
    const offline = (await attachmentsOf(client, task.id)).attachments;
    expect(new Map(offline.map(({ id, thumbnail }) => [id, thumbnail]))).toEqual(new Map([[sent, "/9j/AAAA"], [waiting, "/9j/BBBB"]]));

    setOnline(true);
    expect(await client.sendUnsent(origin)).toEqual({ changes: 0, uploads: 0 });
    expect(files.get(waiting)!.attachment.thumbnail).toBe("/9j/BBBB");
    expect(state.downloads).toBe(0);
  });

  it("mantém no computador o anexo que o servidor recusou e não repete o envio", async () => {
    const { server, files, state, setOnline } = attachmentServer();
    const client = createDesktop(server.bridge, vi.fn());
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    const task = await (await createTask(client, "Tarefa")).json() as TaskDetail;
    await client.sync();
    setOnline(false);
    await attach(client, task.id, "bytes");
    setOnline(true);
    state.refuse = { status: 503, body: null };
    expect(await client.sendUnsent(origin)).toMatchObject({ uploads: 1 });
    state.refuse = { status: 409, body: { error: { code: "PROJECT_ARCHIVED", message: "O projeto está arquivado." } } };
    expect(await client.sendUnsent(origin)).toMatchObject({ uploads: 1 });
    state.refuse = undefined;
    await client.sendUnsent(origin);
    expect(files.size).toBe(0);
    const [refused] = (await attachmentsOf(client, task.id)).attachments;
    expect(refused.copy).toEqual({ stored: true, pending: true, error: "O projeto está arquivado." });
    expect(await (await contentOf(client, refused.id)).text()).toBe("bytes");
  });

  it("remove uma conta do computador sem mudar as outras nem o servidor", async () => {
    const server = testBridge();
    const client = createDesktop(server.bridge, vi.fn());
    await createTask(client, "Local");
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    await createTask(client, "Remota");
    await client.sync();
    await client.removeServer(origin);
    expect(client.getStatus()).toMatchObject({ active: "local", servers: [], sync: "local" });
    expect((await server.bridge.readMeta())?.remotes).toEqual([]);
    expect(server.taskCount()).toBe(1);

    await client.connect(origin, owner.email, "senha de teste");
    await client.deleteLocal();
    server.setOnline(false);
    await client.removeServer(origin);
    expect(client.getStatus().active).toBe("none");
  });

  it("descarta a leitura de um anexo local quando o espaço muda", async () => {
    const server = testBridge();
    const requested = Promise.withResolvers<void>();
    const bytes = Promise.withResolvers<ArrayBuffer | null>();
    server.bridge.files = { ...memoryFiles(() => true), read: () => { requested.resolve(); return bytes.promise; } };
    const client = createDesktop(server.bridge, vi.fn());
    await client.initialize();
    const reading = client.fetch(`/api/v1/attachments/${crypto.randomUUID()}/content`, { method: "GET" });
    await requested.promise;
    await client.deleteLocal();
    bytes.resolve(new ArrayBuffer(1));
    expect((await reading).status).toBe(409);
  });

  it("permite trocar para o espaço local durante a consulta de compartilhamento", async () => {
    const server = testBridge();
    const { id } = await server.changeServer({ method: "POST", path: "/projects", body: { name: "Viagem" } });
    const client = createDesktop(server.bridge, vi.fn());
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();

    const requested = Promise.withResolvers<void>();
    const session = Promise.withResolvers<{ status: number; body: unknown }>();
    const request = server.bridge.request;
    const transport = vi.spyOn(server.bridge, "request").mockImplementation((...args) => {
      if (args[2] !== "/api/v1/auth/session") return request(...args);
      requested.resolve();
      return session.promise;
    });
    const reading = client.fetch(`/api/v1/projects/${id}/share`, { method: "GET" });
    await requested.promise;
    await client.switchSpace("local");
    expect(client.getStatus().active).toBe("local");
    session.resolve({ status: 200, body: { user: owner, mustChangePassword: false } });
    expect((await reading).status).toBe(409);
    expect(transport.mock.calls).toEqual([[origin, "GET", "/api/v1/auth/session"]]);
  });

  it("busca a revisão avisada durante uma leitura em andamento, apenas no espaço remoto ativo", async () => {
    const server = testBridge();
    const client = createDesktop(server.bridge, vi.fn());
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();

    const received = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const request = server.bridge.request;
    const spy = vi.spyOn(server.bridge, "request").mockImplementationOnce(async (...args) => {
      const snapshot = await request(...args);
      received.resolve();
      await resume.promise;
      return snapshot;
    });
    const pulling = client.sync();
    await received.promise;
    const task = await server.changeServer({ method: "POST", path: "/tasks", body: { title: "Atualizada por SSE" } });
    const notified = client.syncForRevision(origin, 1);
    resume.resolve();
    await Promise.all([pulling, notified]);
    expect((await readTask(client, task.id)).status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(2);

    await client.syncForRevision("https://other.example", 2);
    await client.syncForRevision(origin, 1);
    await client.switchSpace("local");
    await client.syncForRevision(origin, 2);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("guarda a pausa por espaço, acumula edições locais e sincroniza os dois lados ao retomar", async () => {
    const server = testBridge();
    const otherOrigin = "https://other.example";
    const other = testBridge(otherOrigin);
    const bridge: Bridge = {
      ...server.bridge,
      request: vi.fn((address, method, path, body) =>
        (address === origin ? server : other).bridge.request(address, method, path, body)),
    };
    const first = createDesktop(bridge, vi.fn());
    await first.connect(origin, owner.email, "senha de teste");
    await first.sync();
    await first.setSyncPaused(origin, true);
    const transport = vi.mocked(bridge.request);
    transport.mockClear();
    const task = await (await createTask(first, "Alteração local")).json() as TaskDetail;
    const website = await server.changeServer({ method: "POST", path: "/tasks", body: { title: "Alteração no site" } });

    const reopened = createDesktop(bridge, vi.fn());
    await reopened.initialize();
    await reopened.sync();
    await reopened.syncForRevision(origin, 1);
    expect(reopened.getStatus().server).toMatchObject({ syncPaused: true, pending: 1 });
    expect((await readTask(reopened, task.id)).status).toBe(200);
    expect((await readTask(reopened, website.id)).status).toBe(404);
    expect(transport).not.toHaveBeenCalled();

    await reopened.connect(otherOrigin, owner.email, "senha de teste");
    await reopened.sync();
    expect(reopened.getStatus().server).toMatchObject({ origin: otherOrigin, syncPaused: false, pending: 0 });
    transport.mockClear();
    await reopened.openServer(origin);
    await reopened.sync();
    expect(transport).not.toHaveBeenCalled();

    await reopened.setSyncPaused(origin, false);
    await vi.waitFor(() => expect(reopened.getStatus()).toMatchObject({
      sync: "current", server: { origin, syncPaused: false, pending: 0 },
    }));
    expect((await readTask(reopened, website.id)).status).toBe(200);
    expect(server.taskRecord(task.id)?.data.title).toBe(task.title);
    expect(other.taskCount()).toBe(0);
  });

  it("guarda rascunhos no espaço aberto e os esquece ao sair da conta", async () => {
    const server = testBridge();
    const client = createDesktop(server.bridge, vi.fn());
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    await client.drafts.write("edit:task", { title: "Texto não salvo", savedAt: "2026-12-10T12:00:00.000Z" });
    expect(await client.drafts.read("edit:task")).toEqual({ title: "Texto não salvo", savedAt: "2026-12-10T12:00:00.000Z" });

    await client.switchSpace("local");
    expect(await client.drafts.read("edit:task")).toBeNull();
    await client.openServer(origin);
    expect(await client.drafts.read("edit:task")).toMatchObject({ title: "Texto não salvo" });

    await client.signOut();
    expect(await client.drafts.read("edit:task")).toBeNull();
  });

  it("restabelece a sessão do mesmo espaço sem sincronizar enquanto ele está pausado", async () => {
    const server = testBridge();
    const client = createDesktop(server.bridge, vi.fn());
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    await client.setSyncPaused(origin, true);
    await createTask(client, "Alteração na fila");
    await client.signOut();
    const transport = vi.spyOn(server.bridge, "request");

    await client.updateConnection(origin, origin, owner.email, "senha de teste");
    expect(transport.mock.calls.map(([, method, path]) => [method, path])).toEqual([
      ["GET", "/api/health/live"], ["POST", "/api/v1/auth/login"],
    ]);
    expect(client.getStatus().server).toMatchObject({ syncPaused: true, pending: 1 });

    await client.setSyncPaused(origin, false);
    await client.sync();
    expect(client.getStatus()).toMatchObject({ sync: "current", server: { syncPaused: false, pending: 0 } });
    expect(server.attempts).toHaveLength(1);
  });

  it("confirma o envio em andamento ao pausar e mantém o restante da fila", async () => {
    const server = testBridge();
    const client = createDesktop(server.bridge, vi.fn());
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    await client.setSyncPaused(origin, true);
    await createTask(client, "Primeira tarefa");
    await createTask(client, "Segunda tarefa");

    const sent = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const request = server.bridge.request;
    vi.spyOn(server.bridge, "request").mockImplementation(async (...args) => {
      const reply = await request(...args);
      if (args[1] === "POST" && args[2] === "/api/v1/desktop-sync") {
        sent.resolve();
        await release.promise;
      }
      return reply;
    });
    await client.setSyncPaused(origin, false);
    await sent.promise;
    const inFlight = client.sync();
    await client.setSyncPaused(origin, true);
    release.resolve();
    await inFlight;
    expect(client.getStatus().server).toMatchObject({ syncPaused: true, pending: 1 });
    expect(server.attempts).toHaveLength(1);

    await client.setSyncPaused(origin, false);
    await client.sync();
    expect(client.getStatus().server).toMatchObject({ syncPaused: false, pending: 0 });
    expect(server.attempts).toHaveLength(2);
  });

  it("pede login ao reabrir sem sessão, reenvia a mesma operação e recebe uma edição do site", async () => {
    const server = testBridge();
    const first = createDesktop(server.bridge, vi.fn());
    await first.connect(origin, owner.email, "senha de teste");
    await first.sync();

    server.setOnline(false);
    const created = await createTask(first, "Criada sem conexão");
    expect(created.status).toBe(201);
    const task = await created.json() as TaskDetail;
    await first.sync();
    expect(first.getStatus()).toMatchObject({ sync: "offline", server: { pending: 1 } });
    expect(server.attempts).toHaveLength(0);

    server.expireSession();
    const onRemoteChange = vi.fn();
    const reopened = createDesktop(server.bridge, onRemoteChange);
    await reopened.initialize();
    expect(reopened.getStatus()).toMatchObject({ sync: "syncing", server: { pending: 1 } });
    expect(await (await readTask(reopened, task.id)).json()).toMatchObject({ title: task.title });

    server.setOnline(true);
    await reopened.sync();
    expect(reopened.getStatus()).toMatchObject({ sync: "login", server: { pending: 1 } });
    expect(server.attempts).toHaveLength(0);
    server.loseResponse();
    await reopened.connect(origin, owner.email, "senha de teste");
    await reopened.sync();
    expect(server.taskCount()).toBe(1);
    expect(reopened.getStatus().server?.pending).toBe(1);

    await reopened.sync();
    expect(reopened.getStatus()).toMatchObject({ sync: "current", server: { pending: 0 } });
    expect(server.attempts).toHaveLength(2);
    expect(server.receipts.size).toBe(1);
    expect(server.taskCount()).toBe(1);

    await server.changeServer({
      method: "PATCH", path: `/tasks/${task.id}`, body: { revision: 1, title: "Alterada no site" },
    });
    await reopened.sync();
    expect(await (await readTask(reopened, task.id)).json()).toMatchObject({ title: "Alterada no site" });
    expect(onRemoteChange).toHaveBeenCalled();
  });

  it("comenta offline, envia os comentários na fila e recebe os do site", async () => {
    const server = testBridge();
    const client = createDesktop(server.bridge, vi.fn());
    await client.connect(origin, owner.email, "senha de teste");
    const task = await (await createTask(client, "Comentada")).json() as TaskDetail;
    await client.sync();

    server.setOnline(false);
    await client.sync();
    const queued = client.getStatus().server?.pending ?? 0;
    const comment = (path: string, method: string, body?: unknown) =>
      client.fetch(`/api/v1${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    const created = await comment(`/tasks/${task.id}/comments`, "POST", { body: "Sem conexão" });
    expect(created.status).toBe(201);
    const local = await created.json() as TaskComment;
    expect((await comment(`/comments/${local.id}`, "PATCH", { revision: 1, body: "Editado sem conexão" })).status).toBe(200);
    await client.sync();
    expect(client.getStatus()).toMatchObject({ server: { pending: queued + 2 } });
    expect(await (await readTask(client, task.id)).json()).toMatchObject({ commentCount: 1 });

    server.setOnline(true);
    await client.sync();
    expect(client.getStatus()).toMatchObject({ sync: "current", server: { pending: 0 } });
    expect(server.comments()).toMatchObject([{ id: local.id, revision: 2, data: { body: "Editado sem conexão" } }]);

    await server.changeServer({ method: "POST", path: `/tasks/${task.id}/comments`, body: { body: "Do site" } });
    await client.sync();
    const listed = await (await comment(`/tasks/${task.id}/comments`, "GET")).json() as TaskComments;
    expect(listed.comments.map(({ body }) => body)).toEqual(["Editado sem conexão", "Do site"]);
  });

  it("retoma a sessão guardada e envia a fila quando o desktop volta a ficar online", async () => {
    const server = testBridge();
    const first = createDesktop(server.bridge, vi.fn());
    await first.connect(origin, owner.email, "senha de teste");
    await first.sync();

    server.setOnline(false);
    const response = await createTask(first, "Pendência retomada após reinício");
    expect(response.status).toBe(201);
    const task = await response.json() as TaskDetail;
    await first.sync();

    // A ponte simula o cookie recuperado pelo Rust após reiniciar o processo.
    const reopened = createDesktop(server.bridge, vi.fn());
    await reopened.initialize();
    expect(reopened.getStatus()).toMatchObject({ sync: "syncing", server: { pending: 1 } });
    await reopened.sync();
    expect(reopened.getStatus()).toMatchObject({ sync: "offline", server: { pending: 1 } });
    expect(await (await readTask(reopened, task.id)).json()).toMatchObject({ title: task.title });

    server.setOnline(true);
    await reopened.sync();
    expect(reopened.getStatus()).toMatchObject({ sync: "current", server: { pending: 0 } });
    expect(server.loginEmails).toEqual([owner.email]);
    expect(server.receipts.size).toBe(1);
    expect(server.taskCount()).toBe(1);
  });

  it("reenvia uma conclusão recorrente e mantém a edição dependente na sequência", async () => {
    const server = testBridge();
    const client = createDesktop(server.bridge, vi.fn());
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    const task = await server.changeServer({
      method: "POST", path: "/tasks", body: {
        title: "Regar plantas", recurrence: { frequency: "daily" }, dueDate: "2026-11-12",
      },
    });
    await client.sync();
    server.setOnline(false);
    const response = await client.fetch(`/api/v1/tasks/${task.id}/complete`, {
      method: "POST", body: JSON.stringify({ revision: task.revision, occurrenceId: task.occurrenceId }),
    });
    expect(response.status).toBe(200);
    const advanced = await (await readTask(client, task.id)).json() as TaskDetail;
    expect(advanced.occurrenceId).not.toBe(task.occurrenceId);
    const edit = await client.fetch(`/api/v1/tasks/${task.id}`, {
      method: "PATCH", body: JSON.stringify({ revision: advanced.revision, title: "Regar as plantas" }),
    });
    expect(edit.status).toBe(200);
    await client.sync();

    server.setOnline(true);
    server.loseResponse();
    await client.sync();
    expect(client.getStatus().server?.pending).toBe(2);
    expect(server.taskRecord(task.id)?.occurrenceId).toBe(advanced.occurrenceId);
    await client.sync();
    expect(client.getStatus()).toMatchObject({ sync: "current", server: { pending: 0 } });
    expect(server.attempts[0]).toEqual(server.attempts[1]);
    expect(server.attempts.map(({ method }) => method)).toEqual(["POST", "POST", "PATCH"]);
    expect(server.receipts.size).toBe(2);
    expect(server.taskCount()).toBe(1);
    expect(server.taskRecord(task.id)).toMatchObject({
      occurrenceId: advanced.occurrenceId, data: { dueDate: advanced.dueDate, title: "Regar as plantas" },
    });
  });

  it("aplica edições e exclusões incrementais sem descartar a tarefa pendente", async () => {
    const server = testBridge();
    const createOnServer = (title: string) => server.changeServer({ method: "POST", path: "/tasks", body: { title } });
    const edited = await createOnServer("A editar no site");
    const removed = await createOnServer("A excluir no site");
    const untouched = await createOnServer("Tarefa que já estava no desktop");
    const client = createDesktop(server.bridge, vi.fn());
    const local = await (await createTask(client, "Tarefa do espaço local")).json() as TaskDetail;
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();

    server.setOnline(false);
    const pending = await (await createTask(client, "Ainda por enviar")).json() as TaskDetail;
    await client.sync();

    const changes: { tasks: { upsert: Task[]; remove: string[] } } = {
      tasks: { upsert: [], remove: [removed.id] },
    };
    server.incrementally(changes);
    await server.changeServer({
      method: "PATCH", path: `/tasks/${edited.id}`, body: { title: "Editada no site", revision: edited.revision },
    });
    changes.tasks.upsert.push(server.taskRecord(edited.id)!);
    await server.changeServer({ method: "DELETE", path: `/tasks/${removed.id}?revision=${removed.revision}` });

    server.setOnline(true);
    server.setBlockedWrites(true);
    await client.sync();
    expect(server.incrementalPulls()).toBe(1);
    expect(client.getStatus().server?.pending).toBe(1);
    expect(await (await readTask(client, edited.id)).json()).toMatchObject({ title: "Editada no site" });
    expect((await readTask(client, removed.id)).status).toBe(404);
    expect((await readTask(client, untouched.id)).status).toBe(200);
    expect((await readTask(client, pending.id)).status).toBe(200);

    server.setBlockedWrites(false);
    await client.sync();
    expect(client.getStatus()).toMatchObject({ sync: "current", server: { pending: 0 } });
    expect(server.taskCount()).toBe(3);
    await client.switchSpace("local");
    expect((await readTask(client, local.id)).status).toBe(200);
  });

  it("junta as edições feitas sem conexão e publica cada mudança da fila", async () => {
    const server = testBridge();
    const client = createDesktop(server.bridge, vi.fn());
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    const task = await (await createTask(client, "Antes")).json() as TaskDetail;
    await client.sync();
    const edit = async (title: string) => {
      const { revision } = await (await readTask(client, task.id)).json() as TaskDetail;
      const reply = await client.fetch(`/api/v1/tasks/${task.id}`, { method: "PATCH", body: JSON.stringify({ revision, title }) });
      expect(reply.status).toBe(200);
    };
    server.setOnline(false);
    const seen: string[] = [];
    const unsubscribe = client.subscribe(() => {
      const { server: space, sending } = client.getStatus();
      const entry = `${space?.pending}${sending?.length ? " enviando" : ""}`;
      if (seen.at(-1) !== entry) seen.push(entry);
    });
    for (const title of ["Um", "Dois", "Três"]) await edit(title);
    await client.sync();
    expect(client.getStatus().server?.pending).toBe(1);
    const saved = (await server.bridge.readMeta())!.remotes[0];
    expect(saved.pending).toMatchObject([{ body: { title: "Três" } }]);
    expect(server.getLayer(saved.id)?.tasks.find(({ id }) => id === task.id)?.data.title).toBe("Três");
    expect(await client.queue(origin)).toMatchObject([{ target: "task", action: "edit", fields: ["title"], name: "Três" }]);
    expect(await client.queue("https://outro.example")).toEqual([]);

    server.setOnline(true);
    await client.sync();
    expect(seen).toEqual(["1", "1 enviando", "0 enviando", "0"]);
    expect(client.getStatus()).toMatchObject({ sync: "current", server: { pending: 0 }, sending: undefined });
    expect(await client.queue(origin)).toEqual([]);
    expect(server.attempts.filter(({ method }) => method === "PATCH")).toHaveLength(1);
    expect(server.attempts.at(-1)).not.toHaveProperty("sent");
    unsubscribe();
  });

  it("não muda a tarefa nem a fila quando a junção não pode ser gravada, e não reescreve o que já saiu", async () => {
    const server = testBridge();
    let failWrites = false;
    const client = createDesktop({ ...server.bridge, commitChanges: async (commit) => {
      if (failWrites) throw new Error("Disco cheio");
      return server.bridge.commitChanges(commit);
    } }, vi.fn());
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    server.setOnline(false);
    const task = await (await createTask(client, "Um")).json() as TaskDetail;
    const edit = (title: string) => client.fetch(`/api/v1/tasks/${task.id}`, {
      method: "PATCH", body: JSON.stringify({ revision: task.revision, title }),
    });
    const before = await server.bridge.readMeta();
    failWrites = true;
    expect((await edit("Dois")).status).toBe(503);
    expect(await server.bridge.readMeta()).toEqual(before);
    expect(await (await readTask(client, task.id)).json()).toMatchObject({ title: "Um" });
    failWrites = false;

    server.setOnline(true);
    server.loseResponse();
    await client.sync();
    expect((await server.bridge.readMeta())!.remotes[0].pending).toMatchObject([{ sent: true, body: { title: "Um" } }]);
    server.setOnline(false);
    expect((await edit("Dois")).status).toBe(200);
    expect((await server.bridge.readMeta())!.remotes[0].pending).toMatchObject([{ sent: true, body: { title: "Um" } }, { body: { title: "Dois" } }]);
    server.setOnline(true);
    await client.sync();
    expect(client.getStatus()).toMatchObject({ sync: "current", server: { pending: 0 } });
    expect(server.taskRecord(task.id)?.data.title).toBe("Dois");
  });

  it("confirma o prefixo da fila e permite descartar uma operação rejeitada", async () => {
    const server = testBridge();
    const client = createDesktop(server.bridge, vi.fn());
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    server.setOnline(false);
    await createTask(client, "Aceita antes da rejeição");
    const denied = await (await createTask(client, "Rejeitada pelo servidor")).json() as TaskDetail;
    const pending = await (await createTask(client, "Enviada após descarte")).json() as TaskDetail;
    await client.sync();

    server.rejectTask(denied.title);
    server.setOnline(true);
    await client.sync();
    const status = client.getStatus();
    expect(status).toMatchObject({ sync: "error", server: { pending: 2 }, blocked: expect.any(String) });
    expect(server.taskCount()).toBe(1);
    expect((await readTask(client, denied.id)).status).toBe(200);

    await client.discardRejected(status.blocked!);
    await client.sync();
    expect(client.getStatus()).toMatchObject({ sync: "current", server: { pending: 0 } });
    expect((await readTask(client, denied.id)).status).toBe(404);
    expect(server.taskRecord(pending.id)).toBeDefined();
  });

  it("troca a URL sem enviar nem perder a fila vinculada ao endereço anterior", async () => {
    const nextOrigin = "https://outro.feito.example";
    const old = testBridge();
    const next = testBridge(nextOrigin);
    const bridge = {
      ...old.bridge,
      request: (address: string, method: string, path: string, body?: unknown) =>
        (address === nextOrigin ? next.bridge : old.bridge).request(address, method, path, body),
    };

    const onWorkspaceSwitch = vi.fn();
    const client = createDesktop(bridge, vi.fn(), onWorkspaceSwitch);
    const local = await (await createTask(client, "Tarefa somente local")).json() as TaskDetail;
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    old.setOnline(false);
    const queued = await (await createTask(client, "Pendente no endereço anterior")).json() as TaskDetail;
    await client.sync();

    next.setOnline(false);
    await expect(client.connect(nextOrigin, owner.email, "senha de teste")).rejects.toThrow("Sem internet");
    expect(client.getStatus().server).toMatchObject({ origin, pending: 1 });
    next.setOnline(true);
    await client.connect(nextOrigin, owner.email, "senha de teste");
    await client.sync();
    expect(client.getStatus().server).toMatchObject({ origin: nextOrigin, pending: 0 });
    expect(onWorkspaceSwitch).toHaveBeenCalledTimes(2);
    expect(next.attempts).toHaveLength(0);
    expect((await readTask(client, queued.id)).status).toBe(404);

    const reopened = createDesktop(bridge, vi.fn());
    await reopened.initialize();
    await reopened.switchSpace("local");
    expect((await readTask(reopened, local.id)).status).toBe(200);

    await reopened.openServer(origin);
    await reopened.sync();
    expect(reopened.getStatus().server).toMatchObject({ origin, pending: 1 });
    expect((await readTask(reopened, queued.id)).status).toBe(200);
    old.setOnline(true);
    await reopened.sync();
    expect(reopened.getStatus().server).toMatchObject({ origin, pending: 0 });
    expect(old.taskRecord(queued.id)).toBeDefined();
    expect(old.attempts).toHaveLength(1);
    expect(next.attempts).toHaveLength(0);
  });

  it("exclui apenas o espaço local e permite conectar ou criar um novo", async () => {
    const server = testBridge();
    const client = createDesktop(server.bridge, vi.fn());
    const deleted = await (await createTask(client, "Tarefa do espaço excluído")).json() as TaskDetail;
    await client.deleteLocal();
    expect(client.getStatus()).toMatchObject({ active: "none", hasLocal: false });
    expect((await readTask(client, deleted.id)).status).toBe(404);
    expect(server.loginEmails).toHaveLength(0);

    const reopened = createDesktop(server.bridge, vi.fn());
    await reopened.initialize();
    expect(reopened.getStatus()).toMatchObject({ active: "none", hasLocal: false });
    await reopened.connect(origin, owner.email, "senha de teste");
    await reopened.sync();
    expect(reopened.getStatus()).toMatchObject({ active: "server", hasLocal: false });
    await reopened.createLocal("pt-BR");
    expect(reopened.getStatus()).toMatchObject({ active: "local", hasLocal: true });
    expect((await readTask(reopened, deleted.id)).status).toBe(404);

    await reopened.openServer(origin);
    await reopened.sync();
    server.setOnline(false);
    const queued = await (await createTask(reopened, "Pendente no servidor")).json() as TaskDetail;
    await reopened.sync();
    await reopened.deleteLocal();
    expect(reopened.getStatus()).toMatchObject({ active: "server", hasLocal: false, server: { pending: 1 } });
    expect((await readTask(reopened, queued.id)).status).toBe(200);
  });

  it("oferece levar o espaço local para uma conta vazia e o tira deste computador depois", async () => {
    const server = testBridge();
    const client = createDesktop(server.bridge, vi.fn());
    await createTask(client, "Feita no espaço local");
    const offer = await client.connect(origin, owner.email, "senha de teste");
    expect(offer).toEqual({ local: { tasks: 1, projects: 0 }, account: { tasks: 0, projects: 0, empty: true } });
    await client.bringLocal(true);
    await client.sync();
    expect(server.taskCount()).toBe(1);
    expect(client.getStatus()).toMatchObject({ active: "server", hasLocal: false, server: { pending: 0 } });
    const { inboxProjectId } = await (await client.fetch("/api/v1/me", { method: "GET" })).json() as Me;
    const page = await (await client.fetch(`/api/v1/projects/${inboxProjectId}`, { method: "GET" })).text();
    expect(page).toContain("Feita no espaço local");
  });

  it("não oferece nada quando o espaço local só tem a Entrada, e junta numa conta que já tem tarefas", async () => {
    const empty = testBridge();
    expect(await createDesktop(empty.bridge, vi.fn()).connect(origin, owner.email, "senha de teste")).toBeUndefined();

    const server = testBridge();
    await server.changeServer({ method: "POST", path: "/tasks", body: { title: "Já na conta" } });
    const client = createDesktop(server.bridge, vi.fn());
    await createTask(client, "Do espaço local");
    const offer = await client.connect(origin, owner.email, "senha de teste");
    expect(offer).toMatchObject({ account: { tasks: 1, empty: false } });
    await client.bringLocal(false);
    expect(server.taskCount()).toBe(2);
    expect(client.getStatus()).toMatchObject({ hasLocal: false });
  });

  it("isola o espaço local e mantém a fila se a sessão expirar ou a conta mudar", async () => {
    const server = testBridge();
    const client = createDesktop(server.bridge, vi.fn());
    const local = await (await createTask(client, "Somente neste computador")).json() as TaskDetail;
    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    expect((await readTask(client, local.id)).status).toBe(404);
    expect(await (await client.fetch("/api/v1/me", { method: "GET" })).json() as Me).toMatchObject({ user: owner });

    server.expireSession();
    expect((await createTask(client, "Na fila da conta original")).status).toBe(201);
    await client.sync();
    expect(client.getStatus()).toMatchObject({ sync: "login", server: { pending: 1, email: owner.email } });

    await expect(client.connect(origin, alternate.email, "senha de teste")).rejects.toThrow("mesma conta");
    expect(client.getStatus()).toMatchObject({ sync: "login", server: { pending: 1, email: owner.email } });
    expect(server.taskCount()).toBe(0);

    await client.switchSpace("local");
    expect((await readTask(client, local.id)).status).toBe(200);
    expect(client.getStatus().sync).toBe("local");

    await client.connect(origin, owner.email, "senha de teste");
    await client.sync();
    expect(client.getStatus()).toMatchObject({ sync: "current", server: { pending: 0 } });
    expect(server.taskCount()).toBe(1);
  });
});

it("mantém o idioma na reabertura offline e o envia com a fila do espaço remoto", async () => {
  const server = testBridge();
  const client = createDesktop(server.bridge, vi.fn());
  await client.connect(origin, owner.email, "senha sintética");
  await client.sync();
  server.setOnline(false);
  const response = await client.fetch("/api/v1/preferences", { method: "PATCH", body: JSON.stringify({ locale: "en" }) });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ locale: "en" });
  const reopened = createDesktop(server.bridge, vi.fn());
  await reopened.initialize();
  const me = await (await reopened.fetch("/api/v1/me", { method: "GET" })).json() as Me;
  expect(me.preferences.locale).toBe("en");
  server.setOnline(true);
  await reopened.sync();
  expect(reopened.getStatus().server?.pending).toBe(0);
  expect(server.attempts).toContainEqual(expect.objectContaining({ path: "/preferences", body: { locale: "en" } }));
  const saved = await server.bridge.readMeta();
  expect(server.getLayer(saved!.remotes[0].id, "confirmed")?.preferences.locale).toBe("en");
});

it("commits a title through the bounded native command before publishing the updated task", async () => {
  const { bridge } = testBridge();
  const client = createDesktop(bridge, vi.fn());
  await client.initialize();
  const task = await (await createTask(client, "Antes")).json() as TaskDetail;

  const confirmation = Promise.withResolvers<number>();
  const arrived = Promise.withResolvers<void>();
  const originalCommit = bridge.commitChanges.bind(bridge);
  const commitChanges = vi.spyOn(bridge, "commitChanges").mockImplementationOnce(async (commit) => {
    arrived.resolve();
    const gen = await confirmation.promise;
    await originalCommit(commit);
    return gen;
  });
  const writeSpace = vi.spyOn(bridge, "writeSpace");
  const change = client.fetch(`/api/v1/tasks/${task.id}`, {
    method: "PATCH", body: JSON.stringify({ revision: task.revision, title: "Depois" }),
  });
  await arrived.promise;
  expect(writeSpace).not.toHaveBeenCalled();
  expect(commitChanges).toHaveBeenCalledTimes(1);
  confirmation.resolve((await bridge.readMeta())!.generation + 1);
  const reply = await change;
  expect(await reply.json()).toMatchObject({ title: "Depois", revision: task.revision + 1 });
  expect(await (await readTask(client, task.id)).json()).toMatchObject({ title: "Depois" });
});

describe("dados locais que não abrem", () => {
  const missingKey = { code: "key-missing", message: "A chave do Feito não foi encontrada no cofre do sistema." };

  function brokenBridge(failure: { code: string; message: string }) {
    const healthy = testBridge().bridge;
    let broken = true;
    const reset = vi.fn(async () => { broken = false; });
    const bridge: Bridge = {
      ...healthy,
      async readMeta() {
        if (broken) throw failure;
        return healthy.readMeta();
      },
      reset,
    };
    return { bridge, reset, repair: () => { broken = false; } };
  }

  it("começa do zero com um espaço local novo depois de perder a chave", async () => {
    const { bridge, reset } = brokenBridge(missingKey);
    const client = createDesktop(bridge, vi.fn());
    await expect(client.initialize()).rejects.toBe(missingKey);
    expect(client.getStatus().ready).toBe(false);
    expect(reset).not.toHaveBeenCalled();
    await client.startOver();
    expect(reset).toHaveBeenCalledOnce();
    expect(client.getStatus()).toMatchObject({ ready: true, active: "local", hasLocal: true, servers: [] });
  });

  it("não separa dados que já voltaram a abrir", async () => {
    const { bridge, reset, repair } = brokenBridge(missingKey);
    const client = createDesktop(bridge, vi.fn());
    await expect(client.initialize()).rejects.toBe(missingKey);
    repair();
    await client.initialize();
    await client.startOver();
    expect(reset).not.toHaveBeenCalled();
  });

  it("mantém a tela de erro quando o armazenamento recusa começar do zero", async () => {
    const refusal = { code: "vault-unavailable", message: "Não foi possível acessar a chave do Feito no cofre do sistema." };
    const { bridge, reset } = brokenBridge(missingKey);
    reset.mockRejectedValueOnce(refusal);
    const writeSpace = vi.spyOn(bridge, "writeSpace");
    const client = createDesktop(bridge, vi.fn());
    await expect(client.startOver()).rejects.toBe(refusal);
    expect(writeSpace).not.toHaveBeenCalled();
    expect(client.getStatus().ready).toBe(false);
  });

  it("identifica o motivo informado pelo armazenamento", async () => {
    for (const code of ["key-missing", "vault-unavailable", "unreadable", "newer-version", "storage"]) {
      expect(openFailure({ code })).toBe(code);
    }
    for (const unknown of [new Error("falha"), "falha", { code: "outro" }, null, undefined]) {
      expect(openFailure(unknown)).toBe("storage");
      expect(recoveryFailure(unknown)).toBe("storage");
    }
    for (const code of ["wrong-code", "damaged", "vault-unavailable"]) expect(recoveryFailure({ code })).toBe(code);
    const bridge: Bridge = {
      ...testBridge().bridge,
      readMeta: async () => { throw { code: "newer-version", message: "Os dados foram salvos por uma versão mais nova do Feito." }; },
    };
    const failure = await createDesktop(bridge, vi.fn()).initialize().catch(openFailure);
    expect(failure).toBe("newer-version");
  });
});
