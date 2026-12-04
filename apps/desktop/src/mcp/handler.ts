import type { DesktopStatus } from "../data/desktop";
import { tools, type Api } from "./tools";

export type ToolCall = { name: string; arguments?: unknown };
export type ToolResult = { content: { type: "text"; text: string }[]; isError?: true };

type Desktop = {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  getStatus: () => DesktopStatus;
};

class ToolFailure extends Error {}

const text = (value: unknown): ToolResult["content"] => [{ type: "text", text: JSON.stringify(value) }];

function openWorkspace({ active, server }: DesktopStatus) {
  return active === "server" && server ? server.origin : "local";
}

/** Atende as chamadas no espaço aberto, pelas mesmas rotas que a interface usa. */
export function createToolHandler(desktop: Desktop, onChange: () => void) {
  return async (call: ToolCall): Promise<ToolResult> => {
    const tool = Object.hasOwn(tools, call.name) ? tools[call.name] : undefined;
    const fail = (error: unknown): ToolResult => ({ content: text({ error }), isError: true });
    if (!tool) return fail({ message: `Unknown tool: ${call.name}` });
    const input = tool.input.safeParse(call.arguments ?? {});
    if (!input.success) {
      return fail({ message: "Invalid arguments.", issues: input.error.issues.map(({ path, message }) => ({ path: path.join("."), message })) });
    }
    const status = desktop.getStatus();
    if (!status.ready) return fail({ message: "Feito is still opening its data. Try again in a moment." });
    if (status.active === "none") return fail({ message: "No workspace is open in Feito. Ask the user to open one." });

    const workspace = openWorkspace(status);
    const api: Api = async (method, path, body) => {
      // Entre a leitura e a escrita de uma ferramenta, o usuário pode abrir outro espaço.
      if (openWorkspace(desktop.getStatus()) !== workspace) throw new ToolFailure("The open workspace changed. Nothing was saved.");
      const response = await desktop.fetch(`/api/v1${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
      const reply = await response.json();
      if (!response.ok) throw new ToolFailure(JSON.stringify(reply.error));
      return reply;
    };
    try {
      const result = await tool.run(api, input.data);
      if (!tool.readOnly) onChange();
      return { content: text({ workspace, ...result }) };
    } catch (error) {
      if (!(error instanceof ToolFailure)) return fail({ message: "Feito could not complete the action." });
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
  };
}
