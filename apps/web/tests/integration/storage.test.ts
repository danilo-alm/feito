import { randomUUID } from "node:crypto";
import { Temporal } from "@js-temporal/polyfill";
import { sql } from "drizzle-orm";
import { expect, test } from "vitest";
import type { AttachmentRemovalPreview, AttachmentStorage, TaskAttachment } from "@feito/core/types";
import { originalSize, sealedSize } from "@/server/crypto/attachment";
import { previewAttachmentRemoval, removeCompletedAttachments, runStorageJobs } from "@/server/db/storage";
import { attachmentObjects, taskAttachments } from "@/server/db/schema";
import { withTenant } from "@/server/db/tenant";
import { getRuntime } from "@/server/runtime";
import {
  accountFixture, completeTaskById, failure, getTaskById, newProject, newTask, payload, productAccess, type Client,
} from "./product-client";

// PostgreSQL e Garage descartáveis, dados sintéticos.
function attach(client: Client, taskId: string, size: number, name = "arquivo.bin") {
  return client("POST", `/tasks/${taskId}/attachments`, undefined, {
    raw: Buffer.alloc(size, 7),
    headers: {
      "content-type": "application/octet-stream", "content-length": String(size), "x-attachment-id": randomUUID(),
      "x-file-name": encodeURIComponent(name),
    },
  }).then((response) => payload<TaskAttachment>(response, 201));
}
const storage = (client: Client) => client("GET", "/storage").then((response) => payload<AttachmentStorage>(response));
const revisionOf = (client: Client) =>
  client("GET", "/desktop-sync?cursor=0").then((response) => payload<{ cursor: number }>(response)).then(({ cursor }) => cursor);
const queue = (client: Client) => withTenant(productAccess(client).db, client.tenantId, (tx) => tx.select().from(attachmentObjects));
const later = (days: number) => Temporal.Now.instant().add({ hours: 24 * days });
const jobs = (now?: Temporal.Instant) => runStorageJobs(getRuntime().db, getRuntime().keys, {
  size: getRuntime().attachments.store.size, original: originalSize, retention: true, now,
});

/** Uma tarefa aberta, uma concluída, uma recorrente e uma concluída num projeto arquivado, cada uma com anexos. */
async function scenario() {
  const client = await accountFixture();
  const open = await newTask(client, "Aberta");
  const done = await newTask(client, "Concluída");
  const recurring = await newTask(client, "Recorrente");
  const archived = await newProject(client, "Antigo");
  const filed = await newTask(client, "Arquivada", { projectId: archived.id });
  const files = {
    open: await attach(client, open.id, 300),
    done: await attach(client, done.id, 5000, "grande.pdf"),
    doneSmall: await attach(client, done.id, 20),
    recurring: await attach(client, recurring.id, 70),
    filed: await attach(client, filed.id, 900),
  };
  await completeTaskById(client, done);
  await completeTaskById(client, filed);
  // Concluir uma ocorrência avança a série, que segue aberta com os anexos.
  await payload(await client("PUT", `/tasks/${recurring.id}/recurrence`, {
    revision: recurring.revision, frequency: "daily", anchorDate: Temporal.Now.plainDateISO().toString(),
  }));
  const { revision } = (await payload<{ project: { revision: number } }>(await client("GET", `/projects/${archived.id}`))).project;
  expect((await client("POST", `/projects/${archived.id}/archive`, { revision })).status).toBe(200);
  return { client, tasks: { open, done, recurring, filed }, files };
}

test("resume o espaço por situação da tarefa e lista os maiores anexos", async () => {
  const { client, tasks, files } = await scenario();
  const summary = await storage(client);
  expect(summary).toMatchObject({
    bytes: 6290, count: 5, taskCount: 4, open: 370, completed: 5020, archived: 900, measuring: 0, retentionDays: null,
  });
  expect(summary.largest.map(({ id }) => id)).toEqual([files.done.id, files.filed.id, files.open.id, files.recurring.id, files.doneSmall.id]);
  expect(summary.largest[0]).toEqual({
    id: files.done.id, taskId: tasks.done.id, name: "grande.pdf", size: 5000, taskTitle: "Concluída", completedAt: expect.any(String),
  });
  expect(summary.largest[2].completedAt).toBeNull();

  const other = await accountFixture();
  expect(await storage(other)).toMatchObject({ bytes: 0, count: 0, taskCount: 0, largest: [] });
});

test("remove só anexos de tarefas concluídas há mais do prazo, numa revisão", async () => {
  const { client, tasks, files } = await scenario();
  const access = productAccess(client);
  expect(await previewAttachmentRemoval(access, 30)).toMatchObject({ count: 0, bytes: 0, taskCount: 0, largest: [] });
  const preview = await previewAttachmentRemoval(access, 30, later(30));
  expect(preview).toEqual({
    olderThanDays: 30, count: 2, bytes: 5020, taskCount: 1,
    largest: [expect.objectContaining({ id: files.done.id }), expect.objectContaining({ id: files.doneSmall.id })],
  } satisfies AttachmentRemovalPreview);
  expect(await previewAttachmentRemoval(access, 30, later(29))).toMatchObject({ count: 0 });

  const start = await revisionOf(client);
  expect(await removeCompletedAttachments(access, 30, later(31))).toEqual({ count: 2, bytes: 5020 });
  expect(await revisionOf(client)).toBe(start + 1);
  expect((await getTaskById(client, tasks.done.id)).attachmentCount).toBe(0);
  expect((await getTaskById(client, tasks.open.id)).attachmentCount).toBe(1);
  expect(await queue(client)).toHaveLength(2);
  expect(await storage(client)).toMatchObject({ bytes: 1270, count: 3, completed: 0, archived: 900 });

  expect(await removeCompletedAttachments(access, 30, later(31))).toEqual({ count: 0, bytes: 0 });
  expect(await revisionOf(client)).toBe(start + 1);
});

test("a prévia e a remoção pela API validam o prazo e exigem a origem", async () => {
  const { client } = await scenario();
  expect(await payload<AttachmentRemovalPreview>(await client("GET", "/storage/removal?olderThanDays=90")))
    .toMatchObject({ olderThanDays: 90, count: 0 });
  await failure(await client("GET", "/storage/removal?olderThanDays=7"), 422, "VALIDATION_FAILED");
  await failure(await client("POST", "/storage/removal", { olderThanDays: 1 }), 422, "VALIDATION_FAILED");
  expect(await payload(await client("POST", "/storage/removal", { olderThanDays: 365 }))).toEqual({ count: 0, bytes: 0 });
  await failure(await client("POST", "/storage/removal", { olderThanDays: 30 }, { headers: { origin: "https://outro.example" } }),
    403, "FORBIDDEN_ORIGIN");
});

test("a regra da conta remove sozinha no job e some quando volta a nunca", async () => {
  const { client, files } = await scenario();
  await failure(await client("PUT", "/storage/retention", { days: 45 }), 422, "VALIDATION_FAILED");
  expect(await payload(await client("PUT", "/storage/retention", { days: 90 }))).toEqual({ retentionDays: 90 });
  expect((await storage(client)).retentionDays).toBe(90);

  await jobs(later(60));
  expect((await storage(client)).count).toBe(5);
  await jobs(later(91));
  const after = await storage(client);
  expect(after.count).toBe(3);
  expect(after.largest.map(({ id }) => id)).not.toContain(files.done.id);

  expect(await payload(await client("PUT", "/storage/retention", { days: null }))).toEqual({ retentionDays: null });
  const other = await scenario();
  await jobs(later(400));
  expect((await storage(other.client)).count).toBe(5);
});

test("mede pelo storage os anexos que ainda não têm tamanho", async () => {
  const { client, files } = await scenario();
  await withTenant(getRuntime().db, client.tenantId, (tx) => tx.update(taskAttachments).set({ sizeBytes: null }));
  expect(await storage(client)).toMatchObject({ bytes: 0, measuring: 5, largest: [] });
  const { measured } = await jobs();
  expect(measured).toBeGreaterThanOrEqual(5);
  const summary = await storage(client);
  expect(summary).toMatchObject({ bytes: 6290, measuring: 0 });
  expect(summary.largest[0].id).toBe(files.done.id);
  const rows = await withTenant(getRuntime().db, client.tenantId, (tx) =>
    tx.execute<{ size_bytes: string }>(sql`select size_bytes from domain.task_attachments order by size_bytes`));
  expect(rows.rows.map(({ size_bytes }) => Number(size_bytes))).toEqual([20, 70, 300, 900, 5000]);
});

test("o tamanho original sai do tamanho do objeto selado", () => {
  for (const size of [0, 1, 65_535, 65_536, 65_537, 131_072, 10_000_000]) expect(originalSize(sealedSize(size))).toBe(size);
  expect(originalSize(0)).toBeUndefined();
  expect(originalSize(15)).toBeUndefined();
});
