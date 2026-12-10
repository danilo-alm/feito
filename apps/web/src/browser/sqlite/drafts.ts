import type { Database } from "@sqlite.org/sqlite-wasm";
import type { StoredDraft } from "@feito/ui/client/task-drafts";
import type { BrowserDraftRequest } from "../storage";

/** Rascunhos esquecidos há mais tempo que isso saem na próxima gravação. */
export const DRAFT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/** Rascunhos de tarefa do espaço aberto. As consultas conferem a seleção: outra conta não lê nem grava. */
export function createDraftStorage(db: Database, queries: Record<string, string>) {
  return (request: BrowserDraftRequest): StoredDraft | null => {
    const { spaceId, epoch, context } = request;
    if (request.kind === "read") {
      const row = db.selectObject(queries["task-draft-read.sql"], [spaceId, epoch, context]);
      if (!row) return null;
      return {
        savedAt: String(row.saved_at),
        ...(typeof row.title === "string" && { title: row.title }),
        ...(typeof row.description === "string" && { description: row.description }),
      };
    }
    if (request.kind === "remove") {
      db.exec({ sql: queries["task-draft-remove.sql"], bind: [spaceId, epoch, context] });
      return null;
    }
    const { draft } = request;
    db.transaction("IMMEDIATE", () => {
      db.exec({ sql: queries["task-draft-prune.sql"], bind: [new Date(Date.now() - DRAFT_RETENTION_MS).toISOString()] });
      db.exec({
        sql: queries["task-draft-write.sql"],
        bind: [spaceId, epoch, context, draft.title ?? null, draft.description ?? null, draft.savedAt],
      });
    });
    return null;
  };
}
