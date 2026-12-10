import { callTool, toolFailure, type ToolCall, type ToolPort, type ToolResult } from "@feito/core/mcp/tools";
import { ApiError } from "@feito/core/product/errors";
import type { DesktopStatus } from "../data/desktop";

type Desktop = {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  getStatus: () => DesktopStatus;
};

function openWorkspace({ active, server }: DesktopStatus) {
  return active === "server" && server ? server.origin : "local";
}

const query = (values: Record<string, string | boolean | undefined>) => {
  const set = Object.entries(values).flatMap(([key, value]) => value === undefined ? [] : [[key, String(value)]]);
  return set.length ? `?${new URLSearchParams(set)}` : "";
};

/** Atende as chamadas no espaço aberto, pelas mesmas rotas que a interface usa. */
export function createToolHandler(desktop: Desktop, onChange: () => void, reduceImage: ToolPort["reduceImage"]) {
  return async (call: ToolCall): Promise<ToolResult> => {
    const status = desktop.getStatus();
    if (!status.ready) return toolFailure({ message: "Feito is still opening its data. Try again in a moment." });
    if (status.active === "none") return toolFailure({ message: "No workspace is open in Feito. Ask the user to open one." });

    const workspace = openWorkspace(status);
    const send = async (method: string, path: string, body?: unknown) => {
      // Entre a leitura e a escrita de uma ferramenta, o usuário pode abrir outro espaço.
      if (openWorkspace(desktop.getStatus()) !== workspace) {
        throw new ApiError(409, "WORKSPACE_CHANGED", "The open workspace changed. Nothing was saved.");
      }
      const response = await desktop.fetch(`/api/v1${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
      if (!response.ok) {
        const { error } = await response.json();
        throw new ApiError(response.status, error.code, error.message, error.details);
      }
      return response;
    };
    const api = async <T>(method: string, path: string, body?: unknown) => await (await send(method, path, body)).json() as T;
    const port: ToolPort = {
      getToday: (includeCompleted) => api("GET", `/views/today${query({ includeCompleted })}`),
      getUpcoming: (start) => api("GET", `/views/upcoming${query({ start })}`),
      getNavigation: () => api("GET", "/navigation"),
      listArchivedProjects: () => api("GET", `/projects${query({ status: "archived" })}`),
      getCompleted: (from, to) => api("GET", `/views/completed${query({ from, to })}`),
      getProject: (id, includeCompleted) => api("GET", `/projects/${id}${query({ includeCompleted })}`),
      searchTasks: (input) => api("POST", "/search", input),
      getTask: (id) => api("GET", `/tasks/${id}`),
      getComments: (taskId) => api("GET", `/tasks/${taskId}/comments`),
      getAttachments: (taskId) => api("GET", `/tasks/${taskId}/attachments`),
      readAttachment: async (id) => new Uint8Array(await (await send("GET", `/attachments/${id}/content`)).arrayBuffer()),
      reduceImage,
      createTask: (input) => api("POST", "/tasks", input),
      editTask: (id, input) => api("PATCH", `/tasks/${id}`, input),
      completeTask: (id, input) => api("POST", `/tasks/${id}/complete`, input),
      moveTask: (id, input) => api("POST", `/tasks/${id}/move`, input),
      reopenTask: (id, revision) => api("POST", `/tasks/${id}/reopen`, { revision }),
      undoCompletion: (id, input) => api("POST", `/tasks/${id}/undo-completion`, input),
      addComment: (taskId, body) => api("POST", `/tasks/${taskId}/comments`, { body }),
      createProject: (details) => api("POST", "/projects", details),
      editProject: (id, input) => api("PATCH", `/projects/${id}`, input),
      setProjectArchived: (id, revision, archived) => api("POST", `/projects/${id}/${archived ? "archive" : "unarchive"}`, { revision }),
      createLabel: (name) => api("POST", "/labels", { name }),
      renameLabel: (id, revision, name) => api("PATCH", `/labels/${id}`, { revision, name }),
      createSection: (projectId, details, anchor) => api("POST", `/projects/${projectId}/sections`, { ...details, ...anchor }),
      editSection: (id, input) => api("PATCH", `/sections/${id}`, input),
    };
    try {
      const { result, wrote } = await callTool(port, workspace, call);
      if (wrote) onChange();
      return result;
    } catch {
      return toolFailure({ message: "Feito could not complete the action." });
    }
  };
}
