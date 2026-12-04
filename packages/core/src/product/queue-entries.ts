import type { Workspace } from "./local-workspace";
import type { Operation, Replica } from "./replica";

export type QueueTarget = "task" | "comment" | "project" | "section" | "label" | "preferences";
export type QueueAction = "create" | "edit" | "delete" | "complete" | "reopen" | "move" | "duplicate" | "archive" | "unarchive" | "recurrence" | "view";

/** What the queue shows about an operation: the kind of change and the name of what changed, never its content. */
export type QueueEntry = {
  id: string;
  authoredAt: string;
  target: QueueTarget;
  action: QueueAction;
  /** Names of the edited fields. */
  fields: string[];
  /** Task title or the name of the project, section or label. */
  name?: string;
};

const targets: Record<string, QueueTarget> = {
  tasks: "task", comments: "comment", projects: "project", sections: "section", labels: "label", preferences: "preferences",
};
const actions: Record<string, QueueAction> = {
  complete: "complete", reopen: "reopen", "undo-completion": "reopen", move: "move", duplicate: "duplicate",
  archive: "archive", unarchive: "unarchive", recurrence: "recurrence", view: "view",
};

function indexNames({ confirmed, working }: Replica) {
  const names = new Map<string, string>();
  const commentTasks = new Map<string, string>();
  // The working copy wins. The confirmed one still knows what was deleted here.
  for (const workspace of [confirmed, working] satisfies Workspace[]) {
    for (const task of workspace.tasks) names.set(task.id, task.data.title);
    for (const list of [workspace.projects, workspace.sections, workspace.labels]) {
      for (const record of list) names.set(record.id, record.data.name);
    }
    for (const comment of workspace.comments ?? []) commentTasks.set(comment.id, comment.taskId);
  }
  return { names, commentTasks };
}

function text(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

/** The queue in sending order. */
export function queueEntries(replica: Replica): QueueEntry[] {
  if (!replica.pending.length) return [];
  const { names, commentTasks } = indexNames(replica);
  // Something created and deleted in the queue is in neither copy, only in the operations that created it.
  for (const { path, body, generatedIds } of replica.pending) {
    const created = generatedIds?.[0];
    const fields = body as { title?: unknown; name?: unknown } | undefined;
    const name = text(fields?.title) ?? text(fields?.name);
    if (created && name && !names.has(created)) names.set(created, name);
    const commented = /^\/tasks\/([^/]+)\/comments$/.exec(path)?.[1];
    if (created && commented) commentTasks.set(created, commented);
  }
  return replica.pending.map((operation: Operation) => {
    const { id, authoredAt, method, path, body, generatedIds } = operation;
    const [collection, recordId, step] = path.split("?")[0].slice(1).split("/");
    const nested = step === "comments" ? "comment" : step === "sections" ? "section" : undefined;
    const target = nested ?? targets[collection] ?? "task";
    const action = (!nested && step && actions[step]) || (method === "POST" ? "create" : method === "DELETE" ? "delete" : "edit");
    const subject = target === "comment" ? commentTasks.get(recordId) ?? recordId
      : action === "create" ? generatedIds?.[0] : recordId;
    return {
      id, authoredAt, target, action,
      fields: action === "edit" && body && typeof body === "object" ? Object.keys(body).filter((field) => field !== "revision") : [],
      name: subject && names.get(subject),
    };
  });
}
