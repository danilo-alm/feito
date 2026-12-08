import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { CreatedMcpKey, McpKey } from "@feito/core/types";
import { POST as mcpRoute } from "@/app/api/mcp/route";
import { DELETE as revokeCurrent } from "@/app/api/v1/mcp-keys/current/route";
import { getRuntime } from "@/server/runtime";
import { accountFixture, failure, getTaskById, newProject, newTask, payload, send, type Client } from "./product-client";

type Reply<T> = { id: number; result: T; error?: { code: number } };
type ToolReply = Reply<{ content: { text: string }[]; isError?: true }>;

const origin = () => getRuntime().identity.config.origin;

function post(secret: string | undefined, body: unknown, headers: Record<string, string> = {}) {
  return mcpRoute(new Request(`${origin()}/api/mcp`, {
    method: "POST", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", ...(secret && { Authorization: `Bearer ${secret}` }), ...headers },
  }));
}

const rpc = (secret: string | undefined, method: string, params?: object, headers?: Record<string, string>) =>
  post(secret, { jsonrpc: "2.0", id: 1, method, params }, headers);

async function tool(secret: string, name: string, args: object = {}) {
  const { result } = await payload<ToolReply>(await rpc(secret, "tools/call", { name, arguments: args }));
  return { failed: result.isError === true, value: JSON.parse(result.content[0].text) };
}

const newKey = (call: Client, name = "Claude") =>
  call("POST", "/mcp-keys", { name }).then((response) => payload<CreatedMcpKey>(response, 201));
const keys = (call: Client) => call("GET", "/mcp-keys").then((response) => payload<{ keys: McpKey[] }>(response));

describe("MCP no servidor", () => {
  it("apresenta as ferramentas e responde ao protocolo sem sessão", async () => {
    const { secret } = await newKey(await accountFixture());
    const started = await payload<Reply<{ protocolVersion: string; serverInfo: { name: string } }>>(
      await rpc(secret, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } }));
    expect(started.result).toMatchObject({ protocolVersion: "2025-06-18", serverInfo: { name: "feito" } });
    const notified = await post(secret, { jsonrpc: "2.0", method: "notifications/initialized" });
    expect(notified.status).toBe(202);
    expect(await notified.text()).toBe("");
    const { result } = await payload<Reply<{ tools: { name: string }[] }>>(await rpc(secret, "tools/list"));
    expect(result.tools.map(({ name }) => name)).toContain("create_task");
    expect((await payload<Reply<never>>(await rpc(secret, "resources/list"))).error?.code).toBe(-32601);
  });

  it("usa as tarefas da conta dona da chave e de mais nenhuma", async () => {
    const [owner, other] = await Promise.all([accountFixture(), accountFixture()]);
    const [{ secret }, foreign] = await Promise.all([newKey(owner), newKey(other)]);
    const project = await newProject(owner, "Casa");
    const created = await tool(secret, "create_task", { title: "Regar plantas", projectId: project.id });
    expect(created).toMatchObject({ failed: false, value: { workspace: origin(), title: "Regar plantas" } });
    const taskId = created.value.id as string;
    expect(await getTaskById(owner, taskId)).toMatchObject({ title: "Regar plantas" });

    await tool(secret, "edit_task", { taskId, priority: 1 });
    expect(await getTaskById(owner, taskId)).toMatchObject({ priority: 1 });
    expect(JSON.stringify((await tool(secret, "search_tasks", { text: "plantas" })).value)).toContain(taskId);
    for (const [name, args] of [["get_today", {}], ["get_upcoming", {}], ["list_projects", {}], ["get_project", { projectId: project.id }]] as const) {
      expect(await tool(secret, name, args)).toMatchObject({ failed: false });
    }

    const section = await tool(secret, "create_section", { projectId: project.id, name: "Jardim" });
    expect(section).toMatchObject({ failed: false, value: { workspace: origin(), name: "Jardim" } });
    const sectionId = section.value.id as string;
    expect(await tool(secret, "move_task", {
      taskId, target: { type: "position", projectId: project.id, sectionId, parentId: null },
    })).toMatchObject({ failed: false, value: { task: { id: taskId, sectionId } } });
    expect(await getTaskById(owner, taskId)).toMatchObject({ sectionId });
    expect(await tool(foreign.secret, "create_section", { projectId: project.id, name: "Intrusa" }))
      .toMatchObject({ failed: true, value: { error: { code: "NOT_FOUND" } } });

    expect(await tool(foreign.secret, "get_task", { taskId })).toMatchObject({ failed: true, value: { error: { code: "NOT_FOUND" } } });
    await tool(secret, "complete_task", { taskId });
    expect((await getTaskById(owner, taskId)).completedAt).not.toBeNull();
  });

  it("lê uma seção com descrições completas e tarefas em lote, sem expor outra conta", async () => {
    const [owner, other] = await Promise.all([accountFixture(), accountFixture()]);
    const [{ secret }, foreign] = await Promise.all([newKey(owner), newKey(other)]);
    const project = await newProject(owner, "App");
    const section = (await tool(secret, "create_section", { projectId: project.id, name: "Interface" })).value.id as string;
    const created = [];
    for (const [title, description] of [["Menu", "Menu lateral **novo**"], ["Cores", "Tema escuro"]]) {
      created.push((await tool(secret, "create_task", { title, description, projectId: project.id, sectionId: section })).value.id as string);
    }
    const outside = (await tool(secret, "create_task", { title: "Fora", projectId: project.id })).value.id as string;

    const page = await tool(secret, "get_project", { projectId: project.id, sectionId: section, includeDescriptions: true });
    expect(page.failed).toBe(false);
    expect(page.value.tasks.map(({ id, description }: { id: string; description: string }) => [id, description]))
      .toEqual([[created[0], "Menu lateral **novo**"], [created[1], "Tema escuro"]]);
    expect(page.value).not.toHaveProperty("descriptionsOmitted");
    expect(await tool(foreign.secret, "get_project", { projectId: project.id, sectionId: section, includeDescriptions: true }))
      .toMatchObject({ failed: true, value: { error: { code: "NOT_FOUND" } } });

    const foreignTask = (await newTask(other, "Alheia")).id;
    const batch = await tool(secret, "get_tasks", { taskIds: [outside, foreignTask, created[1]] });
    expect(batch.value.tasks.map(({ id }: { id: string }) => id)).toEqual([outside, created[1]]);
    expect(batch.value.tasks[1]).toMatchObject({ description: "Tema escuro", revision: 1 });
    expect(batch.value.notFound).toEqual([foreignTask]);
    expect((await tool(foreign.secret, "get_tasks", { taskIds: created })).value).toMatchObject({ tasks: [], notFound: created });

    await tool(secret, "add_comment", { taskId: outside, body: "Revisado" });
    expect((await tool(secret, "get_comments", { taskId: outside })).value.comments).toMatchObject([{ body: "Revisado" }]);
    expect(await tool(foreign.secret, "get_comments", { taskId: outside })).toMatchObject({ failed: true });
    await tool(secret, "complete_task", { taskId: outside });
    expect(await tool(secret, "reopen_task", { taskId: outside }))
      .toMatchObject({ failed: false, value: { task: { id: outside, status: "active" } } });
    const label = await tool(secret, "create_label", { name: "design" });
    expect(label).toMatchObject({ failed: false, value: { name: "design" } });
    expect(await tool(secret, "create_project", { name: "Novo", parentId: project.id }))
      .toMatchObject({ failed: false, value: { name: "Novo", parentId: project.id } });
  });

  it("edita projetos, seções e etiquetas, desfaz conclusões recorrentes e lê anexos", async () => {
    const [owner, other] = await Promise.all([accountFixture(), accountFixture()]);
    const [{ secret }, foreign] = await Promise.all([newKey(owner), newKey(other)]);
    const project = await newProject(owner, "Casa");
    expect(await tool(secret, "edit_project", { projectId: project.id, name: "Casa nova", defaultSectionName: "Geral" }))
      .toMatchObject({ failed: false, value: { name: "Casa nova", defaultSectionName: "Geral" } });
    expect(await tool(foreign.secret, "edit_project", { projectId: project.id, name: "Intrusa" }))
      .toMatchObject({ failed: true, value: { error: { code: "NOT_FOUND" } } });
    const section = (await tool(secret, "create_section", { projectId: project.id, name: "Sala" })).value.id as string;
    expect(await tool(secret, "edit_section", { projectId: project.id, sectionId: section, description: "Sofá" }))
      .toMatchObject({ failed: false, value: { name: "Sala", description: "Sofá" } });
    const label = (await tool(secret, "create_label", { name: "casa" })).value.id as string;
    expect(await tool(secret, "rename_label", { labelId: label, name: "lar" })).toMatchObject({ failed: false, value: { name: "lar" } });
    expect(await tool(foreign.secret, "rename_label", { labelId: label, name: "x" })).toMatchObject({ failed: true });

    const { referenceDate } = (await tool(secret, "list_projects")).value as { referenceDate: string };
    const task = (await tool(secret, "create_task", {
      title: "Regar", projectId: project.id, recurrence: { frequency: "weekly", anchorDate: referenceDate },
    })).value as { id: string; occurrenceId: string };
    await tool(secret, "complete_task", { taskId: task.id, occurrenceId: task.occurrenceId });
    expect(await tool(secret, "reopen_task", { taskId: task.id, occurrenceId: task.occurrenceId }))
      .toMatchObject({ failed: false, value: { task: { dueDate: referenceDate, occurrenceId: task.occurrenceId } } });

    const attachmentId = randomUUID();
    const text = Buffer.from("lista: café, pão");
    expect((await owner("POST", `/tasks/${task.id}/attachments`, undefined, {
      raw: text, headers: {
        "content-type": "text/plain", "content-length": String(text.length), "x-attachment-id": attachmentId,
        "x-file-name": encodeURIComponent("lista.txt"),
      },
    })).status).toBe(201);
    expect((await tool(secret, "get_attachments", { taskId: task.id })).value.attachments).toMatchObject([{ id: attachmentId }]);
    expect(await tool(secret, "read_attachment", { taskId: task.id, attachmentId }))
      .toMatchObject({ failed: false, value: { text: "lista: café, pão", attachment: { name: "lista.txt" } } });
    expect(await tool(foreign.secret, "read_attachment", { taskId: task.id, attachmentId }))
      .toMatchObject({ failed: true, value: { error: { code: "NOT_FOUND" } } });
  });

  it("edita em lote, lista concluídas e arquiva projetos só na própria conta", async () => {
    const [owner, other] = await Promise.all([accountFixture(), accountFixture()]);
    const [{ secret }, foreign] = await Promise.all([newKey(owner), newKey(other)]);
    const project = await newProject(owner, "Antigo");
    const ids: string[] = [];
    for (const title of ["Um", "Dois"]) ids.push((await tool(secret, "create_task", { title, projectId: project.id })).value.id);
    const batch = await tool(secret, "edit_tasks", { edits: ids.map((taskId) => ({ taskId, priority: 2 })) });
    expect(batch.value.tasks.map(({ priority }: { priority: number }) => priority)).toEqual([2, 2]);
    expect(batch.value.failed).toEqual([]);
    expect((await tool(foreign.secret, "edit_tasks", { edits: [{ taskId: ids[0], priority: 1 }] })).value.failed)
      .toMatchObject([{ taskId: ids[0], error: { code: "NOT_FOUND" } }]);
    expect((await getTaskById(owner, ids[0])).priority).toBe(2);

    await tool(secret, "complete_task", { taskId: ids[0] });
    const { referenceDate } = (await tool(secret, "list_projects")).value as { referenceDate: string };
    const completed = await tool(secret, "get_completed", { from: referenceDate, to: referenceDate });
    expect(completed.value.entries.map(({ taskId }: { taskId: string }) => taskId)).toEqual([ids[0]]);
    expect((await tool(foreign.secret, "get_completed", { from: referenceDate, to: referenceDate })).value.entries).toEqual([]);

    expect(await tool(foreign.secret, "archive_project", { projectId: project.id, archived: true }))
      .toMatchObject({ failed: true, value: { error: { code: "NOT_FOUND" } } });
    expect(await tool(secret, "archive_project", { projectId: project.id, archived: true }))
      .toMatchObject({ failed: false, value: { status: "archived" } });
    const listed = (await tool(secret, "list_projects", { includeArchived: true })).value;
    expect(listed.archivedProjects.map(({ id }: { id: string }) => id)).toEqual([project.id]);
    expect((await tool(foreign.secret, "list_projects", { includeArchived: true })).value.archivedProjects).toEqual([]);
  });

  it("mostra o segredo uma vez, registra o uso e separa as contas", async () => {
    const [owner, other] = await Promise.all([accountFixture(), accountFixture()]);
    const key = await newKey(owner, "  Claude Code  ");
    expect(key).toMatchObject({ name: "Claude Code", lastUsedAt: null, secret: expect.stringMatching(/^feito_mcp_[\w-]{43}$/) });
    expect(JSON.stringify(await keys(owner))).not.toContain(key.secret);
    await payload(await rpc(key.secret, "ping"));
    expect((await keys(owner)).keys).toEqual([expect.objectContaining({ id: key.id, lastUsedAt: expect.any(String) })]);
    expect((await keys(other)).keys).toEqual([]);
    await failure(await other("DELETE", `/mcp-keys/${key.id}`), 404, "NOT_FOUND");
    expect((await owner("DELETE", `/mcp-keys/${key.id}`)).status).toBe(204);
    await failure(await rpc(key.secret, "ping"), 401, "INVALID_MCP_KEY");
  });

  it("deixa quem tem a chave revogá-la", async () => {
    const owner = await accountFixture();
    const { secret } = await newKey(owner);
    const revoke = () => revokeCurrent(new Request(`${origin()}/api/v1/mcp-keys/current`, {
      method: "DELETE", headers: { Authorization: `Bearer ${secret}` },
    }));
    expect((await revoke()).status).toBe(204);
    expect((await keys(owner)).keys).toEqual([]);
    await failure(await revoke(), 401, "INVALID_MCP_KEY");
  });

  it("recusa chaves ausentes, outra origem e a sessão do navegador", async () => {
    const owner = await accountFixture();
    const { secret } = await newKey(owner);
    const missing = await rpc(undefined, "ping");
    expect(missing.headers.get("WWW-Authenticate")).toBe("Bearer");
    await failure(missing, 401, "INVALID_MCP_KEY");
    await failure(await rpc(`feito_mcp_${randomBytes(32).toString("base64url")}`, "ping"), 401, "INVALID_MCP_KEY");
    expect((await rpc(secret, "ping", undefined, { Origin: "https://outro.example" })).status).toBe(403);
    expect((await send("GET", "/mcp-keys")).status).toBe(401);
    expect((await send("GET", "/mcp-keys", undefined, undefined, true, { headers: { Authorization: `Bearer ${secret}` } })).status).toBe(401);
  });

  it("encerra as chaves quando a senha ou o acesso da conta muda", async () => {
    const newPassword = () => randomBytes(24).toString("base64url");
    for (const change of [
      (call: Client) => call.administer("account:revoke-sessions"),
      (call: Client) => call.administer("account:disable"),
      (call: Client) => call.administer("account:reset-password", newPassword()),
    ]) {
      const owner = await accountFixture();
      const { secret } = await newKey(owner);
      await change(owner);
      await failure(await rpc(secret, "ping"), 401, "INVALID_MCP_KEY");
    }
    const provisional = await accountFixture(true);
    await failure(await provisional("POST", "/mcp-keys", { name: "Claude" }), 403, "PASSWORD_CHANGE_REQUIRED");
  });

  it("limita as chaves por conta, mesmo com criações simultâneas", async () => {
    const owner = await accountFixture();
    const responses = await Promise.all(Array.from({ length: 22 }, () => owner("POST", "/mcp-keys", { name: "Claude" })));
    expect(responses.filter(({ status }) => status === 201)).toHaveLength(20);
    expect(responses.filter(({ status }) => status === 409)).toHaveLength(2);
    await newTask(owner, "A conta segue funcionando");
  });
});
