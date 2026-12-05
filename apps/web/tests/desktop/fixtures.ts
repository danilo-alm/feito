import { expect, test as base, type Page } from "@playwright/test";
import { newWorkspace } from "../../../desktop/src/data/local";
import type { StoredAttachment } from "../../../desktop/src/data/attachments";
import type { Bridge } from "../../../desktop/src/data/desktop";
import type { SQLiteSelection, SQLiteTitleEdit } from "@feito/core/product/sqlite-batches";

export const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await use(page);
    expect(errors, "Erros não tratados na interface do desktop").toEqual([]);
  },
});

/** Simula a fronteira nativa, mantendo a detecção do Tauri e a barra de título reais. */
export async function mockDesktop(page: Page, initial: Awaited<ReturnType<Bridge["read"]>>, simulateServer = false,
  /** O cofre perdeu a chave; este código abre os dados. Sem código, não há chave de recuperação. */
  lostKey?: { code?: string }) {
  await page.addInitScript(({ initial, simulateServer, lostKey }) => {
    let locked = !!lostKey;
    let recoveryCode = lostKey?.code;
    let stored = initial;
    const attachments = new Map<string, StoredAttachment>();
    const attachmentBytes = new Map<string, ArrayBuffer>();
    type Document = NonNullable<typeof initial>["value"];
    const working = (value: Document) => value.server?.working ?? (value.active === "local" ? value.local : undefined);
    let callbackId = 0;
    let claude: { kind: "app" } | { kind: "server"; origin: string; key: string } | null = null;
    let mcpKeys: { id: string; name: string; createdAt: string; lastUsedAt: string | null }[] = [];
    let failNextClient = true;
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => ++callbackId,
        unregisterCallback: () => undefined,
        async invoke(command: string, args?: {
          generation: number | null; value: Document; path?: string; body?: { email: string; name?: string }; origin?: string;
          selection?: SQLiteSelection; edit?: SQLiteTitleEdit; method?: string; connection?: typeof claude; request?: { action: string }; code?: string; id?: string;
          spaceId?: string; taskId?: string; thumbnail?: string;
        }, options?: { headers?: Record<string, string> }) {
          switch (command) {
            case "read_workspace":
              if (locked) throw { code: "key-missing", message: "A chave do Feito não foi encontrada no cofre do sistema." };
              return structuredClone(stored);
            case "reset_workspace":
              locked = false;
              recoveryCode = undefined;
              stored = null;
              return;
            case "has_recovery_key": return recoveryCode !== undefined;
            case "create_recovery_key": return recoveryCode = "7K3M9QXT2WHB5RNZ8CDV4YEP6JFA";
            case "open_with_recovery_key":
              if (args?.code !== recoveryCode) throw { code: "wrong-code", message: "Este código não abre estes dados." };
              locked = false;
              return;
            case "write_workspace": {
              if (!args || args.generation !== (stored?.generation ?? null)) throw new Error("Geração inválida");
              stored = { generation: (args.generation ?? 0) + 1, value: structuredClone(args.value) };
              return structuredClone(stored);
            }
            // The native store reads only the related rows; the whole working workspace is a superset for these routes.
            case "read_workspace_context": {
              if (!stored || args?.selection?.generation !== stored.generation) throw new Error("Geração inválida");
              return structuredClone(working(stored.value) ?? null);
            }
            case "write_workspace_title": {
              const edit = args?.edit;
              if (!stored || !edit || edit.selection.generation !== stored.generation) throw new Error("Geração inválida");
              const value = structuredClone(stored.value);
              const task = working(value)?.tasks.find(({ id }) => id === edit.taskId);
              if (!task || task.revision !== edit.revision) throw new Error("Conflito ao salvar");
              task.data.title = edit.title;
              if (!edit.amend) task.revision += 1;
              const pending = value.server?.pending;
              const amended = pending?.findIndex(({ id }) => id === edit.operation?.id) ?? -1;
              if (edit.operation && amended >= 0) pending!.splice(amended, 1, edit.operation);
              else if (edit.operation) pending?.push(edit.operation);
              stored = { generation: stored.generation + 1, value };
              return stored.generation;
            }
            case "mark_operation_sent": {
              if (!stored || args?.selection?.generation !== stored.generation) throw new Error("Geração inválida");
              const value = structuredClone(stored.value);
              const operation = value.server?.pending.find(({ id }) => id === args.id);
              if (operation) operation.sent = true;
              stored = { generation: stored.generation + 1, value };
              return stored.generation;
            }
            case "server_request": {
              if (!simulateServer) throw new Error("Servidor indisponível na prévia");
              const server = stored?.value.server;
              if (!server) throw new Error("Servidor não configurado");
              if (args?.path === "/api/v1/auth/logout") return { status: 204, body: null };
              if (args?.path?.startsWith("/api/v1/mcp-keys")) {
                if (args.method === "GET") return { status: 200, body: { keys: mcpKeys } };
                if (args.method === "DELETE") {
                  mcpKeys = mcpKeys.filter(({ id }) => !args.path!.endsWith(id));
                  return { status: 204, body: null };
                }
                const key = { id: crypto.randomUUID(), name: args.body!.name!, createdAt: new Date().toISOString(), lastUsedAt: null };
                mcpKeys = [key, ...mcpKeys];
                return { status: 201, body: { ...key, secret: `feito_mcp_${"a".repeat(43)}` } };
              }
              if (args?.path === "/api/v1/auth/login") return { status: 200, body: { user: { ...server.user, email: args.body?.email }, mustChangePassword: false } };
              return { status: 200, body: { user: { ...server.user, email: args?.body?.email ?? server.user.email }, cursor: 0, workspace: server.confirmed } };
            }
            case "start_product_events": return ++callbackId;
            case "stop_product_events": return;
            case "list_local_attachments":
              return [...attachments.entries()]
                .filter(([key, attachment]) => key.startsWith(`${args?.spaceId}:`) && attachment.taskId === args?.taskId)
                .map(([, attachment]) => attachment);
            case "save_local_attachment": {
              const spaceId = decodeURIComponent(options!.headers!["x-space-id"]);
              const attachment = JSON.parse(decodeURIComponent(options!.headers!["x-attachment"])) as StoredAttachment;
              attachments.set(`${spaceId}:${attachment.id}`, attachment);
              attachmentBytes.set(`${spaceId}:${attachment.id}`, (args as unknown as Uint8Array).slice().buffer);
              return "stored";
            }
            case "read_local_attachment": return attachmentBytes.get(`${args?.spaceId}:${args?.id}`) ?? null;
            case "delete_local_attachment":
              attachments.delete(`${args?.spaceId}:${args?.id}`);
              attachmentBytes.delete(`${args?.spaceId}:${args?.id}`);
              return;
            case "set_local_thumbnail": {
              const key = `${args?.spaceId}:${args?.id}`;
              const attachment = attachments.get(key);
              if (!attachment || !args?.thumbnail) return null;
              const updated = { ...attachment, thumbnail: args.thumbnail };
              attachments.set(key, updated);
              return updated;
            }
            case "attachment_copies":
              switch (args?.request?.action) {
                case "list":
                case "reconcile":
                case "pending": return [];
                case "usage": return { limit: 2 * 1024 ** 3, free: null, local: 0, spaces: [] };
                default: throw new Error(`Ação inesperada: ${args?.request?.action}`);
              }
            case "start_mcp":
            case "stop_mcp": return;
            case "mcp_clients": return {
              claudeDesktop: !claude ? { state: "disconnected" } : claude.kind === "app" ? { state: "app" } : { state: "server", origin: claude.origin },
              claudeCode: { state: "missing" },
            };
            case "set_mcp_client":
              if (failNextClient) {
                failNextClient = false;
                throw "O arquivo de configuração do Claude tem um erro e não foi alterado. Corrija-o e tente de novo.";
              }
              // O app nativo revoga a chave da conexão que sai.
              if (claude?.kind === "server") mcpKeys = mcpKeys.filter(({ name }) => name !== "Claude Desktop");
              claude = args?.connection ?? null;
              return;
            case "mcp_command": return "/Applications/Feito.app/Contents/MacOS/feito-desktop";
            case "plugin:window|is_maximized":
            case "plugin:window|is_fullscreen": return false;
            case "plugin:window|is_focused": return true;
            case "plugin:event|listen": return ++callbackId;
            case "plugin:event|unlisten": return;
            default: throw new Error(`Comando inesperado: ${command}`);
          }
        },
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
    });
  }, { initial, simulateServer, lostKey });
}

/** Existing interaction scenarios explicitly exercise the Portuguese interface. */
export function newPortugueseWorkspace() {
  const workspace = newWorkspace();
  workspace.preferences.locale = "pt-BR";
  return workspace;
}

/** Abre uma seção dos Ajustes: aba em telas largas, linha da lista no celular. */
export async function openSettingsSection(page: Page, name: string) {
  await expect(page.locator(".settings")).toBeVisible();
  if (page.viewportSize()!.width >= 600) {
    await page.getByRole("tab", { name, exact: true }).click();
    return;
  }
  const back = page.locator(".back-label, .set-back").filter({ visible: true });
  if (await back.count()) await back.click();
  await page.locator(".set-list a").filter({ has: page.getByText(name, { exact: true }) }).click();
  await expect(page.getByRole("heading", { name, level: 1, exact: true })).toBeVisible();
}
