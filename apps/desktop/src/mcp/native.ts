import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import type { ToolCall } from "@feito/core/mcp/tools";
import { invalidate } from "@feito/ui/client/store";
import { desktop } from "../data/native";
import { createToolHandler } from "./handler";
import { reduceImage } from "./image";

const STORAGE_KEY = "feito:mcp";
const handle = createToolHandler(desktop, () => { void invalidate(); }, reduceImage);

export type McpClient = "claude-desktop" | "claude-code" | "codex";
export type McpClientState = { state: "missing" | "disconnected" | "app" } | { state: "server"; origin: string };
export type McpConnection = { kind: "app" } | { kind: "server"; origin: string; key: string };
export type McpClients = { claudeDesktop: McpClientState; claudeCode: McpClientState; codex: McpClientState };

type McpState = { enabled: boolean; error?: string };
let state: McpState = { enabled: false };
const listeners = new Set<() => void>();

function publish(next: McpState) {
  state = next;
  listeners.forEach((listener) => listener());
}

export const mcp = {
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  command: () => invoke<string>("mcp_command"),
  clients: () => invoke<McpClients>("mcp_clients"),
  setClient: (client: McpClient, connection: McpConnection | null) => invoke<void>("set_mcp_client", { client, connection }),
};

export async function setMcpEnabled(enabled: boolean) {
  try {
    if (enabled) {
      const channel = new Channel<ToolCall & { id: number }>();
      channel.onmessage = ({ id, ...call }) => {
        void handle(call).then((result) => invoke("answer_mcp", { id, result }));
      };
      await invoke("start_mcp", { channel });
    } else {
      await invoke("stop_mcp");
    }
    publish({ enabled });
  } catch (error) {
    publish({ enabled: false, error: String(error) });
    return;
  }
  try { localStorage.setItem(STORAGE_KEY, String(enabled)); } catch { /* Vale até fechar o app. */ }
}

/** Desativado até o usuário ligar nos ajustes deste computador. */
export function restoreMcp() {
  let enabled = false;
  try { enabled = localStorage.getItem(STORAGE_KEY) === "true"; } catch { /* Continua desativado. */ }
  if (enabled && isTauri()) void setMcpEnabled(true);
}
