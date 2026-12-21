import { randomBytes, randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, expect, test, vi } from "vitest";
import type { ProjectPage, TaskAttachment, TaskAttachments, TodayView } from "@feito/core/types";
import { removeDueObjects } from "@/server/attachments/cleanup";
import { StorageError } from "@/server/attachments/object-store";
import { BLOCK_SIZE, sealedSize } from "@/server/crypto/attachment";
import { maxAttachmentsPerTask } from "@feito/core/domain/attachments";
import { finishUpload, startUpload } from "@/server/db/attachments";
import { activateDek, rekeyWithActiveDek } from "@/server/db/rotation";
import { attachmentObjects, taskAttachments } from "@/server/db/schema";
import { withTenant } from "@/server/db/tenant";
import { logger } from "@/server/logger";
import { getRuntime } from "@/server/runtime";
import { accountFixture, failure, getTaskById, newProject, newTask, payload, productAccess, send, type Client } from "./product-client";

// PostgreSQL e Garage descartáveis, dados sintéticos.
const unlimited = { attachments: true, storageBytes: null, fileBytes: null, mcp: true, publicLinks: true };
const storage = () => getRuntime().attachments;

type Upload = {
  id?: string; name?: string; type?: string; duration?: string; length?: number | null;
  body?: Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array>;
};
function upload(client: Client, taskId: string, data: Buffer<ArrayBuffer>, options: Upload = {}) {
  const { id = randomUUID(), name = "arquivo.bin", type = "application/octet-stream", duration, length = data.length } = options;
  const headers: Record<string, string> = { "content-type": type, "x-attachment-id": id, "x-file-name": encodeURIComponent(name) };
  if (length !== null) headers["content-length"] = String(length);
  if (duration !== undefined) headers["x-attachment-duration-ms"] = duration;
  return client("POST", `/tasks/${taskId}/attachments`, undefined, { raw: options.body ?? data, headers });
}
const attach = (client: Client, taskId: string, data: Buffer<ArrayBuffer>, options?: Upload) =>
  upload(client, taskId, data, options).then((response) => payload<TaskAttachment>(response, 201));
const list = (client: Client, taskId: string) =>
  client("GET", `/tasks/${taskId}/attachments`).then((response) => payload<TaskAttachments>(response));
const content = (client: Client, id: string, range?: string, query = "") =>
  client("GET", `/attachments/${id}/content${query}`, undefined, range ? { headers: { range } } : undefined);
const bytes = async (response: Response) => Buffer.from(await response.arrayBuffer());
const revisionOf = (client: Client) =>
  client("GET", "/desktop-sync?cursor=0").then((response) => payload<{ cursor: number }>(response)).then(({ cursor }) => cursor);

const rows = (client: Client) => withTenant(productAccess(client).db, client.tenantId, (tx) => tx.select().from(taskAttachments));
const queue = (client: Client) => withTenant(productAccess(client).db, client.tenantId, (tx) => tx.select().from(attachmentObjects));
const makeDue = (client: Client) => withTenant(productAccess(client).db, client.tenantId, (tx) =>
  tx.update(attachmentObjects).set({ notBefore: sql`now() - interval '1 second'` }));
const cleanUp = () => removeDueObjects(getRuntime().db, storage().store);
async function stored(key: string) {
  try {
    (await storage().store.get(key, { start: 0, end: 0 })).destroy();
    return true;
  } catch (error) {
    if (error instanceof StorageError && error.status === 404) return false;
    throw error;
  }
}

afterEach(() => { vi.restoreAllMocks(); });

test("envia, lista, renomeia e exclui um anexo, com metadados e conteúdo cifrados", async () => {
  const client = await accountFixture();
  const task = await newTask(client, "Com anexos");
  const start = await revisionOf(client);
  const data = Buffer.concat([Buffer.from("conteúdo reconhecível"), randomBytes(2 * BLOCK_SIZE)]);

  const audio = await attach(client, task.id, data, { name: "reunião.webm", type: "audio/webm;codecs=opus", duration: "1234" });
  expect(audio).toEqual({
    id: expect.any(String), taskId: task.id, name: "reunião.webm", contentType: "audio/webm", kind: "audio",
    size: data.length, durationMs: 1234, thumbnail: null, createdAt: expect.any(String), revision: 1,
  });
  const file = await attach(client, task.id, Buffer.alloc(0), { name: "vazio.txt", type: "text/plain", duration: "9" });
  expect(file).toMatchObject({ kind: "file", size: 0, durationMs: null });
  expect(await list(client, task.id)).toEqual({
    attachments: [audio, file], maxBytes: storage().maxBytes, maxPerTask: maxAttachmentsPerTask,
  });
  expect(await revisionOf(client)).toBe(start + 2);
  expect(await queue(client)).toEqual([]);

  const row = (await rows(client)).find(({ id }) => id === audio.id)!;
  expect(row.ciphertext.toString("utf8")).not.toContain("webm");
  const object = await storage().store.get(row.objectKey, { start: 0, end: sealedSize(data.length) - 1 });
  const sealed = Buffer.concat(await object.toArray());
  expect(sealed).toHaveLength(sealedSize(data.length));
  expect(sealed.includes("conteúdo reconhecível")).toBe(false);

  const renamed = await payload<TaskAttachment>(await client("PATCH", `/attachments/${audio.id}`, { name: "ata.webm", revision: 1 }));
  expect(renamed).toEqual({ ...audio, name: "ata.webm", revision: 2 });
  expect(await payload(await client("PATCH", `/attachments/${audio.id}`, { name: "ata.webm", revision: 2 }))).toEqual(renamed);
  const conflict = await failure(await client("PATCH", `/attachments/${audio.id}`, { name: "x", revision: 1 }), 409, "REVISION_CONFLICT");
  expect(conflict.details).toMatchObject({ current: renamed });
  expect(await revisionOf(client)).toBe(start + 3);
  expect((await bytes(await content(client, audio.id))).equals(data)).toBe(true);
  expect(await bytes(await content(client, file.id))).toHaveLength(0);

  const removed = await client("DELETE", `/attachments/${audio.id}`);
  expect(removed.status).toBe(204);
  await failure(await client("DELETE", `/attachments/${audio.id}`), 404, "NOT_FOUND");
  await failure(await content(client, audio.id), 404, "NOT_FOUND");
  expect(await revisionOf(client)).toBe(start + 4);
  expect((await queue(client)).map(({ objectKey }) => objectKey)).toEqual([row.objectKey]);
  expect(await stored(row.objectKey)).toBe(true);
  expect(await cleanUp()).toBeGreaterThanOrEqual(1);
  expect(await stored(row.objectKey)).toBe(false);
  expect(await queue(client)).toEqual([]);
});

test("conta os anexos no detalhe, nas listas e na sincronização das réplicas", async () => {
  const client = await accountFixture();
  const task = await newTask(client, "Contada", { dueDate: (await payload<{ referenceDate: string }>(await client("GET", "/views/today"))).referenceDate });
  const other = await newTask(client, "Sem anexos");
  const start = await revisionOf(client);
  const counted = async () => {
    const today = await payload<TodayView>(await client("GET", "/views/today"));
    const project = await payload<ProjectPage>(await client("GET", `/projects/${task.projectId}`));
    return {
      detail: (await getTaskById(client, task.id)).attachmentCount,
      today: today.today.find(({ id }) => id === task.id)?.attachmentCount,
      project: project.tasks.find(({ id }) => id === task.id)?.attachmentCount,
      other: (await getTaskById(client, other.id)).attachmentCount,
    };
  };
  expect(await counted()).toEqual({ detail: 0, today: 0, project: 0, other: 0 });

  const first = await attach(client, task.id, Buffer.from("um"));
  await attach(client, task.id, Buffer.from("dois"));
  expect(await counted()).toEqual({ detail: 2, today: 2, project: 2, other: 0 });
  const base = await payload<{ workspace: { attachmentCounts: [string, number][] } }>(await client("GET", "/desktop-sync"));
  expect(base.workspace.attachmentCounts).toEqual([[task.id, 2]]);
  const changes = await payload<{ changes: { attachmentCounts: [string, number][] } }>(
    await client("GET", `/desktop-sync?cursor=${start}&incremental=1`));
  expect(changes.changes.attachmentCounts).toEqual([[task.id, 2]]);

  const removedAt = await revisionOf(client);
  expect((await client("DELETE", `/attachments/${first.id}`)).status).toBe(204);
  expect(await counted()).toEqual({ detail: 1, today: 1, project: 1, other: 0 });
  await client("DELETE", `/attachments/${(await list(client, task.id)).attachments[0].id}`);
  const emptied = await payload<{ changes: { attachmentCounts: [string, number][] } }>(
    await client("GET", `/desktop-sync?cursor=${removedAt}&incremental=1`));
  expect(emptied.changes.attachmentCounts).toEqual([[task.id, 0]]);
  expect(await counted()).toEqual({ detail: 0, today: 0, project: 0, other: 0 });
});

test("guarda a primeira miniatura de uma imagem, cifrada com os metadados", async () => {
  const client = await accountFixture();
  const task = await newTask(client, "Fotos");
  const photo = await attach(client, task.id, randomBytes(64) as Buffer<ArrayBuffer>, { name: "sala.png", type: "image/png" });
  const start = await revisionOf(client);
  const put = (id: string, thumbnail: string) => client("PUT", `/attachments/${id}/thumbnail`, { thumbnail });
  const thumbnail = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), randomBytes(300)]).toString("base64");

  const saved = await payload<TaskAttachment>(await put(photo.id, thumbnail));
  expect(saved).toEqual({ ...photo, thumbnail, revision: 2 });
  expect(await payload(await put(photo.id, "/9j/AAAA"))).toEqual(saved);
  expect((await list(client, task.id)).attachments).toEqual([saved]);
  expect(await revisionOf(client)).toBe(start + 1);
  expect((await rows(client))[0].ciphertext.toString("latin1")).not.toContain(thumbnail.slice(0, 40));

  const file = await attach(client, task.id, Buffer.from("texto"), { name: "nota.txt", type: "text/plain" });
  await failure(await put(file.id, thumbnail), 422, "VALIDATION_FAILED");
  for (const invalid of ["iVBORw0KGgo=", "/9j/<svg>", `/9j/${"A".repeat(32_768)}`]) {
    await failure(await put(photo.id, invalid), 422, "VALIDATION_FAILED");
  }
  await failure(await put(photo.id.replace(/^.{8}/, "00000000"), thumbnail), 404, "NOT_FOUND");
  await failure(await (await accountFixture())("PUT", `/attachments/${photo.id}/thumbnail`, { thumbnail }), 404, "NOT_FOUND");
});

test("entrega o conteúdo com Range e só exibe tipos da lista permitida", async () => {
  const client = await accountFixture();
  const task = await newTask(client, "Mídia");
  const data = randomBytes(2 * BLOCK_SIZE + 10) as Buffer<ArrayBuffer>;
  const { id } = await attach(client, task.id, data, { name: "voz \"1\".mp3", type: "audio/mpeg" });

  const full = await content(client, id);
  expect(full.status).toBe(200);
  expect(Object.fromEntries(full.headers)).toMatchObject({
    "content-type": "audio/mpeg", "accept-ranges": "bytes",
    "content-disposition": "inline; filename=\"voz _1_.mp3\"; filename*=UTF-8''voz%20%221%22.mp3",
    "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox",
    "cache-control": "private, no-store", "cross-origin-resource-policy": "same-origin",
  });
  expect((await bytes(full)).equals(data)).toBe(true);
  expect((await content(client, id, undefined, "?download=1")).headers.get("content-disposition")).toMatch(/^attachment; /);
  await failure(await content(client, id, undefined, "?download=2"), 422, "VALIDATION_FAILED");

  for (const [range, start, end] of [
    ["bytes=0-", 0, data.length - 1], [`bytes=${BLOCK_SIZE - 1}-${BLOCK_SIZE}`, BLOCK_SIZE - 1, BLOCK_SIZE],
    ["bytes=-10", data.length - 10, data.length - 1], [`bytes=${BLOCK_SIZE}-999999999`, BLOCK_SIZE, data.length - 1],
  ] as const) {
    const partial = await content(client, id, range);
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe(`bytes ${start}-${end}/${data.length}`);
    expect((await bytes(partial)).equals(data.subarray(start, end + 1))).toBe(true);
  }
  const beyond = await content(client, id, `bytes=${data.length}-`);
  expect(beyond.headers.get("content-range")).toBe(`bytes */${data.length}`);
  await failure(beyond, 416, "RANGE_NOT_SATISFIABLE");

  for (const [type, name] of [["image/svg+xml", "a.svg"], ["text/html", "a.html"], ["application/pdf", "a.pdf"]]) {
    const other = await attach(client, task.id, Buffer.from("<script>alert(1)</script>"), { type, name });
    const response = await content(client, other.id);
    expect(response.headers.get("content-type")).toBe("application/octet-stream");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; /);
    await response.body?.cancel();
  }
});

test("isola contas e exige sessão, origem e troca da senha provisória", async () => {
  const client = await accountFixture();
  const other = await accountFixture();
  const task = await newTask(client, "Privada");
  const attachment = await attach(client, task.id, Buffer.from("só meu"));

  await failure(await other("GET", `/tasks/${task.id}/attachments`), 404, "NOT_FOUND");
  await failure(await upload(other, task.id, Buffer.from("intruso")), 404, "NOT_FOUND");
  await failure(await content(other, attachment.id), 404, "NOT_FOUND");
  await failure(await other("PATCH", `/attachments/${attachment.id}`, { name: "x", revision: 1 }), 404, "NOT_FOUND");
  await failure(await other("DELETE", `/attachments/${attachment.id}`), 404, "NOT_FOUND");
  await failure(await client("GET", `/tasks/${randomUUID()}/attachments`), 404, "NOT_FOUND");
  await failure(await client("GET", "/attachments/nao-e-uuid/content"), 404, "NOT_FOUND");
  expect(await rows(other)).toEqual([]);
  expect(await queue(other)).toEqual([]);

  // O mesmo identificador em outra conta é independente.
  const own = await newTask(other, "Outra");
  expect(await attach(other, own.id, Buffer.from("outro"), { id: attachment.id })).toMatchObject({ id: attachment.id, taskId: own.id });
  expect((await bytes(await content(client, attachment.id))).toString()).toBe("só meu");

  await failure(await send("GET", `/attachments/${attachment.id}/content`), 401, "UNAUTHENTICATED");
  await failure(await send("DELETE", `/attachments/${attachment.id}`, undefined, undefined, false), 403, "FORBIDDEN_ORIGIN");
  await failure(await send("POST", `/tasks/${task.id}/attachments`, undefined, undefined, false, { raw: "x" }), 403, "FORBIDDEN_ORIGIN");
  const provisional = await accountFixture(true);
  expect((await provisional("GET", `/attachments/${attachment.id}/content`)).status).toBe(403);
  expect((await list(client, task.id)).attachments).toEqual([attachment]);
});

test("repetir o envio devolve o mesmo anexo, inclusive em paralelo, e outra tarefa recebe 409", async () => {
  const client = await accountFixture();
  const task = await newTask(client, "Repetida");
  const another = await newTask(client, "Outra");
  const id = randomUUID();
  const data = randomBytes(BLOCK_SIZE + 1) as Buffer<ArrayBuffer>;

  const start = await revisionOf(client);
  const [first, second] = await Promise.all([attach(client, task.id, data, { id }), attach(client, task.id, data, { id })]);
  expect(second).toEqual(first);
  expect(await attach(client, task.id, data, { id })).toEqual(first);
  expect(await revisionOf(client)).toBe(start + 1);
  expect(await rows(client)).toHaveLength(1);
  await failure(await upload(client, another.id, data, { id }), 409, "ATTACHMENT_ID_CONFLICT");

  // O objeto do envio que perdeu a corrida sai do storage e o do anexo fica.
  await makeDue(client);
  await cleanUp();
  expect(await queue(client)).toEqual([]);
  expect((await bytes(await content(client, id))).equals(data)).toBe(true);
});

test("valida cabeçalhos, tamanho e quantidade sem deixar anexos parciais", async () => {
  const client = await accountFixture();
  const task = await newTask(client, "Limites");
  const data = Buffer.from("12345");
  const info = vi.spyOn(logger, "info");

  for (const bad of [{ id: "x" }, { name: "" }, { name: "a/b" }, { duration: "-1" }, { duration: "abc" }]) {
    await failure(await upload(client, task.id, data, bad), 422, "VALIDATION_FAILED");
  }
  await failure(await upload(client, task.id, data, { length: null }), 411, "LENGTH_REQUIRED");
  const large = await failure(await upload(client, task.id, data, { length: storage().maxBytes + 1 }), 413, "ATTACHMENT_TOO_LARGE");
  expect(large.details).toEqual({ maxBytes: storage().maxBytes });
  expect(await queue(client)).toEqual([]);

  await failure(await upload(client, task.id, data, { length: 4 }), 400, "UPLOAD_INTERRUPTED");
  await failure(await upload(client, task.id, data, { length: 6 }), 400, "UPLOAD_INTERRUPTED");
  const broken = new ReadableStream<Uint8Array>({
    pull(controller) { controller.enqueue(randomBytes(1000)); controller.error(new Error("conexão caiu")); },
  });
  await failure(await upload(client, task.id, data, { length: 5000, body: broken }), 400, "UPLOAD_INTERRUPTED");
  expect(await rows(client)).toEqual([]);
  expect(await queue(client)).toHaveLength(3);
  await makeDue(client);
  await cleanUp();
  expect(await queue(client)).toEqual([]);

  // Um modelo enviado uma vez e copiado no banco enche a tarefa até faltar um lugar.
  const secretName = "nome-sigiloso.txt";
  const model = await attach(client, task.id, data, { name: secretName });
  await withTenant(productAccess(client).db, client.tenantId, async (tx) => {
    const [row] = await tx.select().from(taskAttachments).where(eq(taskAttachments.id, model.id));
    const copies = Array.from({ length: maxAttachmentsPerTask - 2 }, () => ({ ...row, id: randomUUID(), objectKey: randomUUID() }));
    await tx.insert(taskAttachments).values(copies);
  });
  const racing = await Promise.all([upload(client, task.id, data), upload(client, task.id, data)]);
  expect(racing.map(({ status }) => status).sort()).toEqual([201, 422]);
  await failure(await upload(client, task.id, data), 422, "ATTACHMENT_LIMIT");
  expect(await rows(client)).toHaveLength(maxAttachmentsPerTask);
  expect(JSON.stringify(info.mock.calls)).not.toContain("nome-sigiloso");
});

test("aceita tarefa concluída e recusa escrita em projeto arquivado", async () => {
  const client = await accountFixture();
  const project = await newProject(client);
  const task = await newTask(client, "Concluída", { projectId: project.id });
  expect((await client("POST", `/tasks/${task.id}/complete`, { revision: task.revision })).status).toBe(200);
  const attachment = await attach(client, task.id, Buffer.from("depois"));
  const { revision } = (await payload<{ project: { revision: number } }>(await client("GET", `/projects/${project.id}`))).project;
  expect((await client("POST", `/projects/${project.id}/archive`, { revision })).status).toBe(200);

  await failure(await upload(client, task.id, Buffer.from("não")), 409, "PROJECT_ARCHIVED");
  await failure(await client("PATCH", `/attachments/${attachment.id}`, { name: "x", revision: 1 }), 409, "PROJECT_ARCHIVED");
  await failure(await client("DELETE", `/attachments/${attachment.id}`), 409, "PROJECT_ARCHIVED");
  expect((await list(client, task.id)).attachments).toEqual([attachment]);
  expect((await bytes(await content(client, attachment.id))).toString()).toBe("depois");
});

test("excluir tarefas agenda a remoção de todos os objetos, inclusive de subtarefas", async () => {
  const client = await accountFixture();
  const project = await newProject(client);
  const loose = await newTask(client, "Solta");
  const child = await newTask(client, "Filha", { parentId: loose.id });
  const inProject = await newTask(client, "No projeto", { projectId: project.id });
  for (const task of [loose, child, inProject]) await attach(client, task.id, Buffer.from(task.id));
  const keys = (await rows(client)).map(({ objectKey }) => objectKey).sort();

  const current = await getTaskById(client, loose.id);
  expect((await client("DELETE", `/tasks/${loose.id}?revision=${current.revision}&withChildren=true`)).status).toBeLessThan(300);
  expect(await queue(client)).toHaveLength(2);
  // Um projeto só é excluído vazio, depois das tarefas.
  expect((await client("DELETE", `/tasks/${inProject.id}?revision=${inProject.revision}`)).status).toBeLessThan(300);
  expect((await client("DELETE", `/projects/${project.id}?revision=${project.revision}`)).status).toBe(204);
  expect((await queue(client)).map(({ objectKey }) => objectKey).sort()).toEqual(keys);
  expect(await rows(client)).toEqual([]);

  await cleanUp();
  expect(await queue(client)).toEqual([]);
  for (const key of keys) expect(await stored(key)).toBe(false);
});

test("a limpeza preserva envios em andamento e vence os abandonados", async () => {
  const client = await accountFixture();
  const access = productAccess(client);
  const task = await newTask(client, "Corrida");
  const id = randomUUID();
  const started = await startUpload(access, task.id, id, unlimited, 1);
  if ("existing" in started) throw new Error("Envio inesperado.");
  await cleanUp();
  expect(await queue(client)).toMatchObject([{ objectKey: started.objectKey, attempts: 0 }]);

  // Vencido o prazo, a limpeza toma o objeto e o envio atrasado não vira anexo.
  await makeDue(client);
  const remove = vi.spyOn(storage().store, "remove").mockRejectedValueOnce(new StorageError(500));
  await expect(cleanUp()).rejects.toThrow(StorageError);
  const [claimed] = await queue(client);
  expect(claimed.attempts).toBe(1);
  expect(claimed.notBefore.getTime()).toBeGreaterThan(Date.now());
  await expect(finishUpload(access, {
    id, taskId: task.id, objectKey: started.objectKey, revision: 1,
    data: {
      name: "a", contentType: "text/plain", size: 1, durationMs: null, thumbnail: null, createdAt: new Date().toISOString(),
      key: randomBytes(32).toString("base64"),
    },
  }, unlimited)).rejects.toMatchObject({ status: 503, code: "ATTACHMENTS_UNAVAILABLE" });
  expect(await rows(client)).toEqual([]);

  await makeDue(client);
  await cleanUp();
  expect(remove).toHaveBeenCalledWith(started.objectKey);
  expect(await queue(client)).toEqual([]);
});

test("com o storage fora do ar, responde 503 e preserva os dados", async () => {
  const client = await accountFixture();
  const task = await newTask(client, "Offline");
  const attachment = await attach(client, task.id, Buffer.from("antes"));
  const runtime = getRuntime();
  const original = runtime.attachments;
  const { readAttachmentConfig } = await import("@/server/crypto/config");
  // O runtime vem de outro bundle na build de produção, com outra cópia das classes de erro.
  vi.resetModules();
  const { createAttachments } = await import("@/server/attachments/runtime");
  const offline = createAttachments(runtime.db, runtime.keys, { ...readAttachmentConfig(), storageUrl: "http://127.0.0.1:9/feito-attachments" });
  try {
    runtime.attachments = offline;
    await failure(await upload(client, task.id, randomBytes(3 * BLOCK_SIZE) as Buffer<ArrayBuffer>), 503, "ATTACHMENTS_UNAVAILABLE");
    await failure(await content(client, attachment.id), 503, "ATTACHMENTS_UNAVAILABLE");
    expect((await list(client, task.id)).attachments).toEqual([attachment]);
    expect((await client("DELETE", `/attachments/${attachment.id}`)).status).toBe(204);
    expect(await queue(client)).toHaveLength(2);
    await failure(await send("GET", `/tasks/${task.id}/attachments`), 401, "UNAUTHENTICATED");
    expect((await client("DELETE", `/tasks/${task.id}?revision=${task.revision}`)).status).toBeLessThan(300);
  } finally {
    runtime.attachments = original;
    await offline.close();
  }
  await makeDue(client);
  await cleanUp();
  expect(await queue(client)).toEqual([]);
});

test("objeto trocado ou ausente no storage não é entregue", async () => {
  const client = await accountFixture();
  const task = await newTask(client, "Adulterada");
  const [a, b] = [await attach(client, task.id, Buffer.from("aaaa")), await attach(client, task.id, Buffer.from("bbbb"))];
  const stored = await rows(client);
  const keyOf = (id: string) => stored.find((row) => row.id === id)!.objectKey;
  const object = Buffer.concat(await (await storage().store.get(keyOf(b.id), { start: 0, end: sealedSize(4) - 1 })).toArray());
  await storage().store.put(keyOf(a.id), object.length, (async function* () { yield object; })());
  await failure(await content(client, a.id), 500, "INTERNAL_ERROR");
  await storage().store.remove(keyOf(b.id));
  await failure(await content(client, b.id), 503, "ATTACHMENTS_UNAVAILABLE");
});

test("a rotação de DEK recifra só os metadados", async () => {
  const client = await accountFixture();
  const task = await newTask(client, "Rotação");
  const data = randomBytes(BLOCK_SIZE + 5) as Buffer<ArrayBuffer>;
  const attachment = await attach(client, task.id, data, { name: "chave.txt" });
  const [before] = await rows(client);
  const put = vi.spyOn(storage().store, "put");

  const version = await activateDek(productAccess(client));
  expect(await rekeyWithActiveDek(productAccess(client))).toBeGreaterThan(0);
  const [after] = await rows(client);
  expect(after).toMatchObject({ dekVersion: version, objectKey: before.objectKey, revision: 1 });
  expect(after.ciphertext.equals(before.ciphertext)).toBe(false);
  expect(put).not.toHaveBeenCalled();
  expect((await list(client, task.id)).attachments).toEqual([attachment]);
  expect((await bytes(await content(client, attachment.id))).equals(data)).toBe(true);
});
