import { entityId } from "@feito/core/validation/product";
import { canSync } from "@feito/core/product/replica";
import type { BrowserProductRequest, BrowserProductResult } from "../storage";
import type { createProfileStorage } from "./profile-storage";
import type { createSqliteStorage } from "./storage";

export function createSqliteProduct(
  storage: ReturnType<typeof createProfileStorage>,
  scoped: ReturnType<typeof createSqliteStorage>,
) {
  return async function execute(request: BrowserProductRequest): Promise<BrowserProductResult> {
    const { epoch, read, method, path, authoredAt, body, taskChanges } = request;
    for (let attempt = 0; attempt < 8; attempt++) {
      const summary = storage.summary();
      if (!summary) throw new Error("Missing SQLite workspace selection");
      const fail = (status: number, code: string, message: string) => ({
        status, summary, body: { error: { code, message } },
      });
      if (summary.selection.epoch !== epoch) return fail(409, "WORKSPACE_CHANGED", "O espaço de trabalho mudou durante a ação.");
      if (!summary.loaded || !summary.spaceId) return fail(409, "WORKSPACE_REQUIRED", "Abra um espaço para continuar.");
      const remote = summary.selection.space.kind === "account";
      if (remote && !read && !canSync(method, path)) {
        return fail(422, "BROWSER_UNAVAILABLE", "Esta ação requer uma conta conectada à instalação.");
      }
      const selected = { epoch, generation: summary.generation, spaceId: summary.spaceId };
      const taskSegment = /^\/tasks\/([^/]+)$/.exec(path)?.[1];
      const taskId = taskSegment && entityId.safeParse(taskSegment).data;
      if (taskId && method === "GET") {
        const result = await scoped.taskDetail(selected, taskId);
        if (result === "conflict") continue;
        return result ? { ...result, summary } : fail(404, "NOT_FOUND", "Recurso não encontrado.");
      }
      const projectSegment = /^\/projects\/([^/?]+)(?:\?|$)/.exec(path)?.[1];
      const projectId = projectSegment && entityId.safeParse(projectSegment).data;
      if (projectId && method === "GET") {
        const result = await scoped.projectDetail(selected, projectId, path);
        if (result === "conflict") continue;
        return result ? { ...result, summary } : fail(404, "NOT_FOUND", "Recurso não encontrado.");
      }
      const space = summary.selection.space;
      const session = space.kind === "account" ? { user: space.user, mustChangePassword: false } : undefined;
      if (read) {
        const result = await scoped.executeRead(selected, { method, path, body, session });
        if (result === "conflict") continue;
        return { ...result, summary };
      }
      const result = await scoped.executeMutation(selected, {
        id: request.id, method, path, body, authoredAt, taskChanges, session,
      });
      if (result === "conflict") continue;
      if (result === "duplicate") {
        return fail(409, "REVISION_CONFLICT", "A alteração já foi gravada. Recarregue e tente de novo.");
      }
      if (result.status >= 400) return { ...result, summary };
      return { ...result, committed: true, summary: storage.summary() ?? summary };
    }
    const summary = storage.summary();
    if (!summary) throw new Error("Missing SQLite workspace selection");
    return { status: 409, summary, body: { error: {
      code: "REVISION_CONFLICT", message: "Os dados mudaram em outra aba. Tente de novo.",
    } } };
  };
}
