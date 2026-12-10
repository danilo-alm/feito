import "server-only";
import { callTool, toolList, type ToolPort } from "@feito/core/mcp/tools";
import { z } from "zod";
import type { ProductAccess } from "@/server/db/product";
import { version } from "../../../package.json";
import { getToday, getUpcoming } from "./agenda";
import { getRuntime } from "@/server/runtime";
import { listTaskAttachments, readAttachmentBytes } from "./attachments";
import { createComment, listComments } from "./comments";
import { reduceImage } from "./images";
import { createLabel, renameLabel } from "./labels";
import { getCompleted } from "./history";
import {
  createProject, createSection, editProject, editSection, getNavigation, getProject, listProjects, setProjectArchived,
} from "./projects";
import { searchTasks } from "./search";
import { completeTask, createTask, editTask, getTask, moveTask, reopenTask, undoTaskCompletion } from "./tasks";

const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const INSTRUCTIONS = "Feito is the user's personal task app. Tools act on the user's account on this Feito server, "
  + "and every result names its address. Use ids returned by the tools. Dates are civil dates in the account time zone; "
  + "referenceDate is its current date.";

const message = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).default({}),
});
const toolCall = z.object({ name: z.string(), arguments: z.unknown() });

type Server = { access: ProductAccess; origin: string; secret: string };

function toolPort({ access, secret }: Server): ToolPort {
  return {
    getToday: (includeCompleted) => getToday(access, includeCompleted),
    getUpcoming: (start) => getUpcoming(access, start),
    getNavigation: () => getNavigation(access),
    listArchivedProjects: () => listProjects(access, "archived"),
    getCompleted: (from, to) => getCompleted(access, from, to),
    getProject: (id, includeCompleted) => getProject(access, id, includeCompleted),
    searchTasks: (input) => searchTasks(access, secret, input),
    getTask: (id) => getTask(access, id),
    getComments: (taskId) => listComments(access, taskId),
    getAttachments: (taskId) => listTaskAttachments(access, getRuntime().attachments, taskId),
    readAttachment: (id) => readAttachmentBytes(access, getRuntime().attachments, id),
    reduceImage,
    createTask: (input) => createTask(access, input),
    editTask: (id, input) => editTask(access, id, input),
    completeTask: (id, input) => completeTask(access, id, input),
    moveTask: (id, input) => moveTask(access, id, input),
    reopenTask: (id, revision) => reopenTask(access, id, revision),
    undoCompletion: (id, input) => undoTaskCompletion(access, id, { ...input, completedChildIds: [] }),
    addComment: (taskId, body) => createComment(access, taskId, { body }),
    createProject: (details) => createProject(access, details),
    editProject: (id, { revision, ...patch }) => editProject(access, id, revision, patch),
    setProjectArchived: (id, revision, archived) => setProjectArchived(access, id, revision, archived),
    createLabel: (name) => createLabel(access, name),
    renameLabel: (id, revision, name) => renameLabel(access, id, revision, name),
    createSection: (projectId, details, anchor) => createSection(access, projectId, details, anchor),
    editSection: (id, { revision, ...patch }) => editSection(access, id, revision, patch),
  };
}

/** Answers one JSON-RPC message, without a session between requests. Notifications have no answer. */
export async function answerMcp(server: Server, input: unknown) {
  const parsed = message.safeParse(input);
  const failure = (id: string | number | null, code: number, text: string) => ({ jsonrpc: "2.0", id, error: { code, message: text } });
  if (!parsed.success) return failure(null, -32600, "Invalid request");
  const { id, method, params } = parsed.data;
  if (id === undefined) return undefined;
  const success = (result: object) => ({ jsonrpc: "2.0", id, result });

  switch (method) {
    case "initialize":
      return success({
        protocolVersion: PROTOCOL_VERSIONS.find((known) => known === params.protocolVersion) ?? PROTOCOL_VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "feito", title: "Feito", version },
        instructions: INSTRUCTIONS,
      });
    case "ping": return success({});
    case "tools/list": return success({ tools: toolList() });
    case "tools/call": {
      const call = toolCall.safeParse(params);
      if (!call.success) return failure(id, -32602, "Invalid params");
      return success((await callTool(toolPort(server), server.origin, call.data)).result);
    }
    default: return failure(id, -32601, "Method not found");
  }
}
