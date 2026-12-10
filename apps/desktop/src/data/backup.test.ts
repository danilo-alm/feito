import { deflateRawSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { crc32, readZip } from "@feito/core/portability/zip";
import { starterIdCount } from "@feito/core/product/starter";
import type { ImportPreview, RestoreOptions, SearchResult, TaskAttachments } from "@feito/core/types";
import type { AttachmentFiles } from "./attachments";
import { createDesktop, type Bridge, type LocalBackup } from "./desktop";
import { memoryDesktopBridge } from "./memory-bridge";

// Gerado por `save_local_backup`, no armazenamento nativo.
const nativeZip = "UEsDBAoAAAAAAAAAIQAnKX84FQAAABUAAAAKAAAAZGFkb3MuanNvbnsidHlwZSI6ImZlaXRvLWRhdGEifVBLAwQKAAAAAAAAACEA+BNK+ggAAAAIAAAAIAAAAGFuZXhvcy8wMDAxLUNvbnRyYXRvIHByaXZhZG8ucGRmY29udGV1ZG9QSwMECgAAAAAAAAAhAFeDmCH4AAAA+AAAAAsAAABhbmV4b3MuanNvbnsiYXR0YWNobWVudHMiOlt7ImNvbnRlbnRUeXBlIjoiYXBwbGljYXRpb24vcGRmIiwiY3JlYXRlZEF0IjoiMjAyNi0wMS0wMVQwMDowMDowMC4wMDBaIiwiZHVyYXRpb25NcyI6bnVsbCwibmFtZSI6IkNvbnRyYXRvIHByaXZhZG8ucGRmIiwicGF0aCI6ImFuZXhvcy8wMDAxLUNvbnRyYXRvIHByaXZhZG8ucGRmIiwic2l6ZSI6OCwidGFza0lkIjoidDEifV0sInNjaGVtYVZlcnNpb24iOjEsInR5cGUiOiJmZWl0by1hdHRhY2htZW50cyJ9UEsBAgoDCgAAAAAAAAAhACcpfzgVAAAAFQAAAAoAAAAAAAAAAAAAAICBAAAAAGRhZG9zLmpzb25QSwECCgMKAAAAAAAAACEA+BNK+ggAAAAIAAAAIAAAAAAAAAAAAAAAgIE9AAAAYW5leG9zLzAwMDEtQ29udHJhdG8gcHJpdmFkby5wZGZQSwECCgMKAAAAAAAAACEAV4OYIfgAAAD4AAAACwAAAAAAAAAAAAAAgIGDAAAAYW5leG9zLmpzb25QSwUGAAAAAAMAAwC/AAAApAEAAAAA";

type File = { path: string; contents: string; crc?: number };

function zip(files: File[], { deflate = false, zip64 = false } = {}) {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const { path, contents, crc = crc32(Buffer.from(contents)) } of files) {
    const name = Buffer.from(path);
    const data = deflate ? deflateRawSync(contents) : Buffer.from(contents);
    const size = Buffer.byteLength(contents);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(deflate ? 8 : 0, 10);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(size, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(zip64 ? 0xffffffff : offset, 42);
    const extra = Buffer.alloc(zip64 ? 12 : 0);
    if (zip64) {
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(8, 2);
      extra.writeBigUInt64LE(BigInt(offset), 4);
      entry.writeUInt16LE(extra.length, 30);
    }
    parts.push(local, name, data);
    directory.push(entry, name, extra);
    offset += local.length + name.length + data.length;
  }
  const list = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt32LE(zip64 ? 0xffffffff : list.length, 12);
  end.writeUInt32LE(zip64 ? 0xffffffff : offset, 16);
  const large = Buffer.alloc(zip64 ? 76 : 0);
  if (zip64) {
    large.writeUInt32LE(0x06064b50, 0);
    large.writeBigUInt64LE(BigInt(list.length), 40);
    large.writeBigUInt64LE(BigInt(offset), 48);
    large.writeUInt32LE(0x07064b50, 56);
    large.writeBigUInt64LE(BigInt(offset + list.length), 64);
  }
  return new Blob([Buffer.concat([...parts, list, large, end])]);
}

/** Um espaço local com uma tarefa e um anexo, e o que ele entrega para gravar no backup. */
async function exported() {
  let backup: LocalBackup | undefined;
  const { client } = local({ saveBackup: async (request) => { backup = request; return "feito-dados.zip"; } });
  const task = await (await client.fetch("/api/v1/tasks", {
    method: "POST", body: JSON.stringify({ title: "Pintar a sala" }),
  })).json() as { id: string };
  expect(await client.saveBackup()).toBe("feito-dados.zip");
  const index = { type: "feito-attachments", schemaVersion: 1, attachments: [{
    path: "anexos/0001-foto.jpg", taskId: backup!.tasks[task.id], name: "foto.jpg", contentType: "image/jpeg",
    size: 4, durationMs: null, createdAt: "2026-01-01T00:00:00.000Z",
  }] };
  return [
    { path: "dados.json", contents: backup!.document },
    { path: "anexos/0001-foto.jpg", contents: "foto" },
    { path: "anexos.json", contents: JSON.stringify(index) },
  ] as [File, File, File];
}

function local(extra: Partial<Bridge> = {}, save?: AttachmentFiles["save"]) {
  const memory = memoryDesktopBridge(async () => { throw new Error("Sem internet"); });
  const files = memory.files();
  const client = createDesktop({
    ...memory.bridge,
    files: save ? { ...files, save } : files,
    ...extra,
  }, vi.fn());
  const send = (action: string, body: Blob, id: string, token?: string | null,
    { mode, preferences }: RestoreOptions = { mode: "merge", preferences: "backup" }) => client.fetch(`/api/v1/import/${action}`, {
    method: "POST", body, headers: {
      "X-Operation-Id": id, ...(token && { "X-Preview-Token": token }), "X-Restore-Mode": mode, "X-Restore-Preferences": preferences,
    },
  });
  const tasks = async () => (await (await client.fetch("/api/v1/search", {
    method: "POST", body: JSON.stringify({ text: "Pintar" }),
  })).json() as SearchResult).results;
  return { client, send, tasks };
}

describe("backup com anexos", () => {
  it("lê o ZIP gravado pelo armazenamento nativo", async () => {
    const entries = await readZip(new Blob([Buffer.from(nativeZip, "base64")]));
    expect([...entries.keys()]).toEqual(["dados.json", "anexos/0001-Contrato privado.pdf", "anexos.json"]);
    expect(await (await entries.get("anexos/0001-Contrato privado.pdf")!.read()).text()).toBe("conteudo");
  });

  it.each([{}, { deflate: true }, { zip64: true }])("restaura as tarefas com os arquivos (%o)", async (options) => {
    const file = zip(await exported(), options);
    const { client, send, tasks } = local();
    const id = crypto.randomUUID();
    const preview = await (await send("preview", file, id)).json() as ImportPreview;
    expect(preview).toMatchObject({ errors: [], destination: { empty: true }, counts: { tasks: 1 }, attachments: { count: 1, size: 4 } });
    // Repetir a confirmação não duplica os anexos.
    for (let attempt = 0; attempt < 2; attempt++) expect((await send("confirm", file, id, preview.previewToken)).status).toBe(200);

    const [task] = await tasks();
    const list = await (await client.fetch(`/api/v1/tasks/${task.id}/attachments`, { method: "GET" })).json() as TaskAttachments;
    expect(list.attachments).toMatchObject([{ name: "foto.jpg", kind: "image", taskId: task.id, createdAt: "2026-01-01T00:00:00.000Z" }]);
    const content = await client.fetch(`/api/v1/attachments/${list.attachments[0].id}/content`, { method: "GET" });
    expect(await content.text()).toBe("foto");
  });

  it("junta o backup a uma tarefa inicial que recebeu um anexo, sem perder o anexo", async () => {
    const file = zip(await exported());
    const { client, send, tasks } = local();
    // O fim do primeiro acesso adiciona o conteúdo inicial.
    await client.fetch("/api/v1/starter", { method: "POST", body: JSON.stringify({
      locale: "en", timezone: "UTC", ids: Array.from({ length: starterIdCount }, () => crypto.randomUUID()),
    }) });
    const { results: [task] } = await (await client.fetch("/api/v1/search", {
      method: "POST", body: JSON.stringify({ text: "Welcome" }),
    })).json() as SearchResult;
    const id = crypto.randomUUID();
    const preview = await (await send("preview", file, id)).json() as ImportPreview;
    expect(preview.destination.empty).toBe(true);
    const upload = await client.fetch(`/api/v1/tasks/${task.id}/attachments`, {
      method: "POST", body: new Blob(["nota"]),
      headers: { "Content-Type": "text/plain", "X-Attachment-Id": crypto.randomUUID(), "X-File-Name": "nota.txt" },
    });
    expect(upload.status).toBe(201);
    expect(await (await send("preview", file, crypto.randomUUID())).json())
      .toMatchObject({ destination: { empty: false, attachments: 1 } });
    // A prévia viu o espaço vazio; a confirmação junta, e o anexo novo continua.
    expect((await send("confirm", file, id, preview.previewToken)).status).toBe(200);
    const kept = await (await client.fetch(`/api/v1/tasks/${task.id}/attachments`, { method: "GET" })).json() as TaskAttachments;
    expect(kept.attachments).toMatchObject([{ name: "nota.txt" }]);
    expect(await tasks()).toHaveLength(1);
  });

  it("substitui o espaço e apaga os arquivos das tarefas que saíram", async () => {
    const file = zip(await exported());
    const { client, send, tasks } = local();
    const old = await (await client.fetch("/api/v1/tasks", {
      method: "POST", body: JSON.stringify({ title: "Tarefa antiga" }),
    })).json() as { id: string };
    const attachmentId = crypto.randomUUID();
    expect((await client.fetch(`/api/v1/tasks/${old.id}/attachments`, {
      method: "POST", body: new Blob(["velho"]),
      headers: { "Content-Type": "text/plain", "X-Attachment-Id": attachmentId, "X-File-Name": "velho.txt" },
    })).status).toBe(201);
    const id = crypto.randomUUID();
    const preview = await (await send("preview", file, id)).json() as ImportPreview;
    expect(preview.destination).toMatchObject({ empty: false, projects: 0, tasks: 1, attachments: 1 });
    expect((await send("confirm", file, id, preview.previewToken, { mode: "replace", preferences: "backup" })).status).toBe(200);
    expect((await client.fetch(`/api/v1/attachments/${attachmentId}/content`, { method: "GET" })).status).toBe(404);
    const search = await (await client.fetch("/api/v1/search", {
      method: "POST", body: JSON.stringify({ text: "Tarefa antiga" }),
    })).json() as SearchResult;
    expect(search.results).toEqual([]);
    const [task] = await tasks();
    const list = await (await client.fetch(`/api/v1/tasks/${task.id}/attachments`, { method: "GET" })).json() as TaskAttachments;
    expect(list.attachments).toMatchObject([{ name: "foto.jpg" }]);
  });

  it("recusa na prévia um ZIP incompleto, de outro app ou sem um dos arquivos", async () => {
    const [document, photo, index] = await exported();
    const { send } = local();
    for (const [file, message] of [
      [zip([document, photo, index]).slice(0, -10), "incompleto"],
      [zip([photo]), "não é um backup"],
      [zip([document, photo]), "lista de anexos"],
      [zip([document, index]), "foto.jpg"],
      [zip([document, { ...photo, contents: "outro tamanho" }, index]), "foto.jpg"],
    ] as const) {
      const reply = await send("preview", file, crypto.randomUUID());
      expect(reply.status).toBe(422);
      const { error } = await reply.json() as { error: { details: { errors: { message: string }[] } } };
      expect(error.details.errors[0].message).toContain(message);
    }
  });

  it("deixa o espaço vazio quando um anexo não pode ser restaurado, e permite tentar de novo", async () => {
    const [document, photo, index] = await exported();
    const broken = local();
    const corrupted = zip([document, { ...photo, crc: 1 }, index]);
    const first = crypto.randomUUID();
    const preview = await (await broken.send("preview", corrupted, first)).json() as ImportPreview;
    expect((await broken.send("confirm", corrupted, first, preview.previewToken)).status).toBe(422);
    expect(await broken.tasks()).toEqual([]);

    let full = true;
    const saved: string[] = [];
    const disk = local({}, async (_space, { name }) => {
      if (full) throw new Error("Disco cheio");
      saved.push(name);
      return "stored";
    });
    const file = zip([document, photo, index]);
    const id = crypto.randomUUID();
    const { previewToken } = await (await disk.send("preview", file, id)).json() as ImportPreview;
    const failed = await disk.send("confirm", file, id, previewToken);
    expect(await failed.json()).toMatchObject({ error: { code: "ATTACHMENTS_NOT_RESTORED" } });
    expect(await disk.tasks()).toEqual([]);
    full = false;
    expect((await disk.send("confirm", file, id, previewToken)).status).toBe(200);
    expect(await disk.tasks()).toHaveLength(1);
    expect(saved).toEqual(["foto.jpg"]);
  });
});
