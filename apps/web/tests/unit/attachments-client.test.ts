import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectPage, TaskAttachment, TaskAttachments, TaskDetail, TaskItem } from "@feito/core/types";
import { configureApi } from "@feito/ui/client/api";
import { recorderFailure } from "@feito/ui/client/audio-recorder";
import {
  attachFiles, attachmentFileName, attachmentLimits, attachmentsKey, discardUpload, dragAttachment, formatDuration, hasActiveUploads,
  loadAttachments, onUploadFailure, removeAttachment, retryUpload, type Upload,
} from "@feito/ui/client/attachments";
import { clearCache, getQueryData, setQueryData, useQuery } from "@feito/ui/client/store";

const taskId = "8d3d7a1c-2f52-4a0e-9c8f-0c2ce0f5a111";
const key = attachmentsKey(taskId);

function attachment(id: string): TaskAttachment {
  return { id, taskId, name: `${id}.txt`, contentType: "text/plain", kind: "file", size: 4, durationMs: null, createdAt: "2026-12-03T12:00:00Z" } as TaskAttachment;
}

function page(attachments: TaskAttachment[] = [], limits = { maxBytes: 100, maxPerTask: 3 }) {
  function Register() {
    useQuery<TaskAttachments>(key, () => new Promise(() => {}));
    return null;
  }
  renderToString(createElement(Register));
  setQueryData<TaskAttachments>(key, () => ({ attachments, ...limits }));
  return () => getQueryData<TaskAttachments>(key)!.attachments.map(({ id }) => id);
}

function server() {
  const pending: { url: string; init: RequestInit; respond: (body: unknown, status?: number) => void }[] = [];
  configureApi({
    fetch: (url, init) => new Promise<Response>((resolve) => {
      pending.push({
        url, init,
        respond: (body, status = 201) => resolve(status === 204 ? new Response(null, { status }) : Response.json(body, { status })),
      });
    }),
  });
  return pending;
}

const file = (id: string, size = 4) => ({ id, file: new File([new Uint8Array(size)], `${id}.txt`, { type: "text/plain" }), durationMs: null });
const sentId = (init: RequestInit) => new Headers(init.headers).get("X-Attachment-Id");
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const failure = (code: string) => ({ error: { code, message: "Falhou." } });

afterEach(async () => {
  clearCache();
  await settle();
  configureApi({ fetch: (input, init) => globalThis.fetch(input, init) });
});

describe("envio de anexos", () => {
  it("envia um arquivo por vez e os põe na lista na ordem escolhida", async () => {
    const ids = page();
    const requests = server();
    attachFiles(taskId, [file("a"), file("b")]);
    await settle();
    expect(requests.map(({ init }) => sentId(init))).toEqual(["a"]);
    expect(requests[0].url).toBe(`/api/v1/tasks/${taskId}/attachments`);
    requests[0].respond(attachment("a"));
    await settle();
    expect(ids()).toEqual(["a"]);
    expect(requests.map(({ init }) => sentId(init))).toEqual(["a", "b"]);
    requests[1].respond(attachment("b"));
    await settle();
    expect(ids()).toEqual(["a", "b"]);
    expect(hasActiveUploads()).toBe(false);
  });

  it("repete o envio que falhou com o mesmo ID, sem duplicar o anexo", async () => {
    const ids = page();
    const requests = server();
    const failed: Upload[] = [];
    const stop = onUploadFailure((upload) => failed.push(upload));
    attachFiles(taskId, [file("a")]);
    await settle();
    requests[0].respond(failure("ATTACHMENTS_UNAVAILABLE"), 503);
    await settle();
    expect(failed).toMatchObject([{ id: "a", status: "failed" }]);
    expect(ids()).toEqual([]);
    retryUpload(failed[0]);
    await settle();
    expect(sentId(requests[1].init)).toBe("a");
    requests[1].respond(attachment("a"));
    await settle();
    expect(ids()).toEqual(["a"]);
    stop();
  });

  it("recusa antes de enviar o que passa do tamanho ou da quantidade", async () => {
    const requests = server();
    const loading = loadAttachments(taskId);
    requests[0].respond({ attachments: [], maxBytes: 100, maxPerTask: 3 }, 200);
    await loading;
    expect(attachmentLimits()).toEqual({ maxBytes: 100, maxPerTask: 3 });
    page([attachment("x"), attachment("y")]);
    const refused = vi.fn();
    const stop = onUploadFailure(({ id, status, error }) => refused(id, status, (error as { code: string }).code));
    attachFiles(taskId, [file("grande", 101), file("cabe"), file("sobra")]);
    await settle();
    expect(refused.mock.calls).toEqual([
      ["grande", "rejected", "ATTACHMENT_TOO_LARGE"], ["sobra", "rejected", "ATTACHMENT_LIMIT"],
    ]);
    expect(requests.slice(1).map(({ init }) => sentId(init))).toEqual(["cabe"]);
    stop();
  });

  it("cancela o envio em andamento, ignora a resposta tardia e segue a fila", async () => {
    const ids = page();
    const requests = server();
    attachFiles(taskId, [file("a"), file("b")]);
    await settle();
    discardUpload({ ...file("a"), taskId, status: "sending" });
    expect(requests[0].init.signal?.aborted).toBe(true);
    await settle();
    expect(sentId(requests[1].init)).toBe("b");
    // O envio cancelado que mesmo assim chegou ao servidor é excluído de lá.
    requests[0].respond(attachment("a"));
    await settle();
    expect(ids()).toEqual([]);
    expect(requests[2]).toMatchObject({ url: "/api/v1/attachments/a", init: { method: "DELETE" } });
  });

  it("abandona a fila ao trocar de conta", async () => {
    page();
    const requests = server();
    attachFiles(taskId, [file("a"), file("b")]);
    await settle();
    clearCache();
    expect(requests[0].init.signal?.aborted).toBe(true);
    expect(hasActiveUploads()).toBe(false);
    const ids = page();
    requests[0].respond(attachment("a"));
    await settle();
    expect(requests).toHaveLength(1);
    expect(ids()).toEqual([]);
  });
});

describe("lista de anexos", () => {
  it("devolve só o anexo cuja exclusão falhou", async () => {
    const ids = page([attachment("a"), attachment("b")]);
    const requests = server();
    const first = removeAttachment(attachment("a"));
    const second = removeAttachment(attachment("b"));
    const rejected = expect(first).rejects.toMatchObject({ code: "ATTACHMENTS_UNAVAILABLE" });
    expect(ids()).toEqual([]);
    requests[0].respond(failure("ATTACHMENTS_UNAVAILABLE"), 503);
    requests[1].respond(null, 204);
    await rejected;
    await second;
    expect(ids()).toEqual(["a"]);
  });

  it("conta os anexos na tarefa e nas listas ao enviar e ao excluir, e desfaz só a exclusão que falhou", async () => {
    page([attachment("a")]);
    const register = <T,>(name: string, value: T) => {
      function Register() {
        useQuery<T>(name, () => new Promise(() => {}));
        return null;
      }
      renderToString(createElement(Register));
      setQueryData<T>(name, () => value);
    };
    const item = { id: taskId, revision: 1, projectId: "p", attachmentCount: 1 } as TaskItem;
    register<TaskDetail>(`task:${taskId}`, { ...item, children: [] } as unknown as TaskDetail);
    register<ProjectPage>("project:p", { tasks: [item] } as unknown as ProjectPage);
    const counts = () => [
      getQueryData<TaskDetail>(`task:${taskId}`)!.attachmentCount,
      getQueryData<ProjectPage>("project:p")!.tasks[0].attachmentCount,
    ];
    const requests = server();

    attachFiles(taskId, [file("b")]);
    await settle();
    requests[0].respond(attachment("b"));
    await settle();
    expect(counts()).toEqual([2, 2]);

    const removing = removeAttachment(attachment("a"));
    expect(counts()).toEqual([1, 1]);
    requests[1].respond(failure("ATTACHMENTS_UNAVAILABLE"), 503);
    await expect(removing).rejects.toMatchObject({ code: "ATTACHMENTS_UNAVAILABLE" });
    expect(counts()).toEqual([2, 2]);

    const removed = removeAttachment(attachment("b"));
    requests[2].respond(null, 204);
    await removed;
    expect(counts()).toEqual([1, 1]);
  });

  it("trata como vazia só a tarefa que ainda não chegou ao servidor", async () => {
    const answer = (body: unknown, status: number) => configureApi({ fetch: async () => Response.json(body, { status }) });
    answer(failure("NOT_FOUND"), 404);
    expect(await loadAttachments(taskId)).toMatchObject({ attachments: [] });
    answer(failure("ATTACHMENTS_UNAVAILABLE"), 503);
    await expect(loadAttachments(taskId)).rejects.toMatchObject({ status: 503 });
  });
});

it("arrasta o arquivo original, com a miniatura junto ao cursor, para outro app", async () => {
  const dragged: { name: string; bytes: number[]; preview: number[] }[] = [];
  configureApi({
    fetch: async () => new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "image/png" } }),
    dragFile: async (name, file, preview) => {
      dragged.push({ name, bytes: [...new Uint8Array(await file.arrayBuffer())], preview: [...preview] });
    },
  });
  try {
    const photo = { ...attachment("foto"), name: "Foto do quadro.png", kind: "image", thumbnail: btoa("\x09\x08") } as TaskAttachment;
    await dragAttachment(photo);
    await dragAttachment({ ...attachment("ata"), name: "ata.pdf" });
    expect(dragged).toEqual([
      { name: "Foto do quadro.png", bytes: [1, 2, 3], preview: [9, 8] },
      { name: "ata.pdf", bytes: [1, 2, 3], preview: [] },
    ]);
  } finally {
    configureApi({ dragFile: undefined });
  }
});

it("ajusta nomes ao que o servidor aceita e preserva a extensão", () => {
  expect(attachmentFileName(" a/b\\c\n.pdf ")).toBe("a-b-c.pdf");
  expect(attachmentFileName("")).toBe("arquivo");
  const long = attachmentFileName(`${"x".repeat(300)}.jpeg`);
  expect(long).toHaveLength(255);
  expect(long.endsWith(".jpeg")).toBe(true);
});

it("mostra a duração e traduz as falhas do microfone em estados da tela", () => {
  expect([formatDuration(42_900), formatDuration(3_661_000)]).toEqual(["0:42", "1:01:01"]);
  const named = (name: string) => recorderFailure(new DOMException("", name));
  expect(["NotAllowedError", "NotFoundError", "NotReadableError", "NotSupportedError"].map(named))
    .toEqual(["blocked", "missing", "busy", "unsupported"]);
});
