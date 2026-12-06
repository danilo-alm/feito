import { entityId } from "@feito/core/validation/product";
import { handleLocal } from "@feito/core/product/local-executor";
import { canSync } from "@feito/core/product/replica";
import type { SearchResult } from "@feito/core/types";
import { accountReplica, localSpace, type BrowserProductRequest, type BrowserProductResult } from "../storage";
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
      if (method === "POST" && path === "/search") {
        const workspace = storage.searchWorkspace(selected);
        if (!workspace) continue;
        const space = summary.selection.space;
        const { status, body: result } = await handleLocal(workspace, {
          method, path, body, revision: selected.generation,
          session: space.kind === "account" ? { user: space.user, mustChangePassword: false } : undefined,
        });
        if (status !== 200 || !(result as SearchResult).nextCursor) storage.clearSearch();
        return { status, body: result, summary };
      }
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
      const pathname = path.split("?")[0];
      if (method === "GET" && (
        pathname === "/me" || pathname === "/auth/session" || pathname === "/navigation"
        || pathname === "/projects" || pathname === "/labels"
        || pathname === "/views/today" || pathname === "/views/upcoming" || pathname === "/views/postponed"
        || pathname === "/views/activity" || pathname === "/views/completed"
        || pathname === "/focus-sessions" || pathname.startsWith("/focus-sessions/")
        || /^\/labels\/[^/]+\/tasks$/.test(pathname)
        || /^\/tasks\/[^/]+\/(comments|history)$/.test(pathname)
      )) {
        const result = await scoped.executeRead(selected, { method, path, session });
        if (result === "conflict") continue;
        return { ...result, summary };
      }
      if (!read) {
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

      const current = storage.read();
      if (current?.generation !== summary.generation) continue;
      const replica = accountReplica(current);
      const local = localSpace(current);
      const workspace = replica?.working ?? local?.workspace;
      if (!workspace) return fail(409, "WORKSPACE_REQUIRED", "Abra um espaço para continuar.");
      const result = await handleLocal(workspace, {
        method, path, body, authoredAt, revision: summary.generation, taskChanges,
        session: replica ? { user: replica.user, mustChangePassword: false } : undefined,
      });
      return { status: result.status, body: result.body, summary };
    }
    const summary = storage.summary();
    if (!summary) throw new Error("Missing SQLite workspace selection");
    return { status: 409, summary, body: { error: {
      code: "REVISION_CONFLICT", message: "Os dados mudaram em outra aba. Tente de novo.",
    } } };
  };
}
