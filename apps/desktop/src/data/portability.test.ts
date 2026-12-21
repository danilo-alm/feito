import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { ImportPreview, Navigation, ProjectPage, RestoreOptions, SourceImportPreview } from "@feito/core/types";
import { createDesktop, type Bridge, type ImportUpload } from "./desktop";
import { handleLocal, newWorkspace } from "./local";
import { memoryDesktopBridge } from "./memory-bridge";
import { syncProtocol } from "@feito/core/domain/protocol";

const origin = "https://feito.example";
const user = { id: "b1fa8244-3300-4383-abb7-80fd5216a6fb", email: "feito@example.test" };
const csv = "TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE\ntask,Comprar tinta,,4,1,,,,,\n";
const todoist = () => new Blob([JSON.stringify({ files: [{ name: "Casa nova.csv", content: csv }] })], { type: "application/json" });

function memoryBridge(request: Bridge["request"] = async () => { throw new Error("Sem internet"); }) {
  return memoryDesktopBridge(request).bridge;
}

type Client = ReturnType<typeof createDesktop>;

function upload(client: Client, path: string, body: Blob, operationId: string, token?: string | null, restore?: RestoreOptions) {
  return client.fetch("/api/v1/import" + path, {
    method: "POST", body, headers: {
      "X-Operation-Id": operationId, ...(token && { "X-Preview-Token": token }),
      ...(restore && { "X-Restore-Mode": restore.mode, "X-Restore-Preferences": restore.preferences }),
    },
  });
}

async function projectNames(client: Client) {
  const reply = await client.fetch("/api/v1/navigation", { method: "GET" });
  return (await reply.json() as Navigation).projects.map(({ name }) => name);
}

describe("importação e exportação no espaço local", () => {
  it("importa do Todoist uma única vez e mantém os projetos ao reabrir", async () => {
    const bridge = memoryBridge();
    const client = createDesktop(bridge, vi.fn());
    const id = crypto.randomUUID();
    const preview = await (await upload(client, "/sources/todoist/preview", todoist(), id)).json() as SourceImportPreview;
    expect(preview).toMatchObject({ counts: { projects: 1, tasks: 1 }, errors: [] });
    expect(await projectNames(client)).not.toContain("Casa nova");

    for (let attempt = 0; attempt < 2; attempt++) {
      expect((await upload(client, "/sources/todoist/confirm", todoist(), id, preview.previewToken)).status).toBe(200);
    }
    expect((await client.fetch(`/api/v1/import/operations/${id}`, { method: "GET" })).status).toBe(200);
    const reopened = createDesktop(bridge, vi.fn());
    await reopened.initialize();
    expect((await projectNames(reopened)).filter((name) => name === "Casa nova")).toHaveLength(1);
  });

  it("exporta o backup, o restaura em outro espaço e depois junta ou substitui", async () => {
    const source = createDesktop(memoryBridge(), vi.fn());
    const project = await (await source.fetch("/api/v1/projects", {
      method: "POST", body: JSON.stringify({ name: "Viagem" }),
    })).json() as { id: string };
    const file = await source.fetch(`/api/v1/projects/${project.id}/export?format=todoist`, { method: "GET" });
    expect(file.headers.get("Content-Disposition")).toContain("Viagem.csv");
    const exported = await source.fetch("/api/v1/export", { method: "GET" });
    expect(exported.status).toBe(200);
    const backup = await exported.blob();

    const destination = createDesktop(memoryBridge(), vi.fn());
    const id = crypto.randomUUID();
    const merge = { mode: "merge", preferences: "backup" } as const;
    const preview = await (await upload(destination, "/preview", backup, id)).json() as ImportPreview;
    expect(preview).toMatchObject({ destination: { empty: true }, errors: [] });
    expect((await upload(destination, "/confirm", backup, id, preview.previewToken)).status).toBe(422);
    expect((await upload(destination, "/confirm", backup, id, "outro-token", merge)).status).toBe(410);
    expect((await upload(destination, "/confirm", backup, id, preview.previewToken, merge)).status).toBe(200);
    expect(await projectNames(destination)).toContain("Viagem");

    const again = crypto.randomUUID();
    const second = await (await upload(destination, "/preview", backup, again)).json() as ImportPreview;
    expect(second.destination).toMatchObject({ empty: false, projects: 1 });
    expect((await upload(destination, "/confirm", backup, again, second.previewToken, merge)).status).toBe(200);
    expect((await projectNames(destination)).filter((name) => name === "Viagem")).toHaveLength(2);

    const third = crypto.randomUUID();
    const replace = await (await upload(destination, "/preview", backup, third)).json() as ImportPreview;
    expect(replace.destination).toMatchObject({ empty: false, projects: 2 });
    expect((await upload(destination, "/confirm", backup, third, replace.previewToken,
      { mode: "replace", preferences: "backup" })).status).toBe(200);
    expect((await projectNames(destination)).filter((name) => name === "Viagem")).toHaveLength(1);
  });
});

describe("dados de exemplo das capturas", () => {
  it.each(["pt-BR", "en"])("restaura docs/preview-data/feito-%s.json num espaço novo", async (locale) => {
    const file = new URL(`../../../../docs/preview-data/feito-${locale}.json`, import.meta.url);
    const backup = new Blob([readFileSync(file)], { type: "application/json" });
    const client = createDesktop(memoryBridge(), vi.fn());
    const id = crypto.randomUUID();
    const preview = await (await upload(client, "/preview", backup, id)).json() as ImportPreview;
    expect(preview).toMatchObject({ destination: { empty: true }, errors: [] });
    expect((await upload(client, "/confirm", backup, id, preview.previewToken, { mode: "replace", preferences: "backup" })).status).toBe(200);
    const navigation = await client.fetch("/api/v1/navigation", { method: "GET" });
    const { projects } = await navigation.json() as Navigation;
    const home = projects.find(({ name }) => name === (locale === "en" ? "New home" : "Casa nova"));
    expect(home).toBeDefined();
    const page = await client.fetch(`/api/v1/projects/${home!.id}`, { method: "GET" });
    const { tasks } = await page.json() as ProjectPage;
    expect(tasks).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: locale === "en" ? "Call the power company" : "Ligar para a companhia de luz", dueTime: "09:30", durationMinutes: 20 }),
      expect.objectContaining({ title: locale === "en" ? "Fridge delivery" : "Entrega da geladeira", dueTime: "08:00", durationMinutes: 240 }),
    ]));
  });
});

describe("importação e exportação numa conta conectada", () => {
  async function connected() {
    let workspace = newWorkspace();
    let cursor = 0;
    let loseResponse = false;
    let offline = false;
    const uploads: { path: string; body: unknown; upload?: ImportUpload }[] = [];
    const bridge = memoryBridge(async (_origin, method, path, body, sent) => {
      if (offline) throw new Error("Sem internet");
      if (path === "/api/health/live") return { status: 200, body: { status: "ok", version: "1.4.0", protocol: syncProtocol } };
      if (path.startsWith("/api/v1/auth/")) return { status: 200, body: { user, mustChangePassword: false } };
      if (path.startsWith("/api/v1/import/")) {
        if (method === "GET") return { status: 200, body: { status: "completed" } };
        uploads.push({ path, body, upload: sent });
        if (path.endsWith("/confirm")) {
          workspace = (await handleLocal(workspace, { method: "POST", path: "/projects", body: { name: "Casa nova" } })).workspace;
          cursor++;
          if (loseResponse) throw new Error("A resposta se perdeu depois da gravação.");
        }
        return { status: 200, body: { previewToken: "assinado" } };
      }
      expect(method).toBe("GET");
      return { status: 200, body: { user, cursor, workspace: structuredClone(workspace) } };
    });
    const client = createDesktop(bridge, vi.fn());
    await client.connect(origin, user.email, "senha de teste");
    await client.sync();
    return { client, uploads, loseResponse: () => { loseResponse = true; }, disconnect: () => { offline = true; } };
  }

  it("envia o arquivo original ao servidor e mostra o projeto importado", async () => {
    const { client, uploads } = await connected();
    const id = crypto.randomUUID();
    expect((await upload(client, "/sources/todoist/preview", todoist(), id)).status).toBe(200);
    expect((await upload(client, "/sources/todoist/confirm", todoist(), id, "assinado")).status).toBe(200);
    const body = await todoist().text();
    expect(uploads).toEqual([
      { path: "/api/v1/import/sources/todoist/preview", body, upload: { operationId: id, previewToken: null } },
      { path: "/api/v1/import/sources/todoist/confirm", body, upload: { operationId: id, previewToken: "assinado" } },
    ]);
    expect(await projectNames(client)).toContain("Casa nova");
  });

  it("envia ao servidor a escolha de juntar ou substituir o backup", async () => {
    const { client, uploads } = await connected();
    const id = crypto.randomUUID();
    const backup = new Blob([JSON.stringify({ type: "feito-data" })]);
    const restore = { mode: "replace", preferences: "current" } as const;
    expect((await upload(client, "/confirm", backup, id, "assinado", restore)).status).toBe(200);
    expect(uploads.at(-1)).toMatchObject({ path: "/api/v1/import/confirm", upload: { operationId: id, previewToken: "assinado", restore } });
    const missing = await upload(client, "/confirm", backup, crypto.randomUUID(), "assinado");
    expect(missing.status).toBe(422);
  });

  it("permite verificar o resultado quando a resposta se perde", async () => {
    const { client, loseResponse } = await connected();
    loseResponse();
    const id = crypto.randomUUID();
    const reply = await upload(client, "/sources/todoist/confirm", todoist(), id, "assinado");
    expect(await reply.json()).toMatchObject({ error: { code: "NETWORK_ERROR" } });
    expect((await client.fetch(`/api/v1/import/operations/${id}`, { method: "GET" })).status).toBe(200);
    expect(await projectNames(client)).toContain("Casa nova");
  });

  it("não importa com a sincronização pausada ou com a fila pendente, e exporta a cópia local", async () => {
    const { client, uploads, disconnect } = await connected();
    await client.setSyncPaused(origin, true);
    const paused = await upload(client, "/preview", todoist(), crypto.randomUUID());
    expect(await paused.json()).toMatchObject({ error: { code: "SYNC_PAUSED" } });

    disconnect();
    await client.fetch("/api/v1/projects", { method: "POST", body: JSON.stringify({ name: "Só aqui" }) });
    await client.setSyncPaused(origin, false);
    const pending = await upload(client, "/preview", todoist(), crypto.randomUUID());
    expect(await pending.json()).toMatchObject({ error: { code: "SYNC_PENDING" } });
    expect(uploads).toEqual([]);
    expect(await (await client.fetch("/api/v1/export", { method: "GET" })).text()).toContain("Só aqui");
  });
});
