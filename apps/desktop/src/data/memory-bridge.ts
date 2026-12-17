import { agendaDate } from "@feito/core/domain/product";
import { applyChangeset, type LocalChanges } from "@feito/core/product/changeset";
import { loadScopedProduct, type SqliteScopePayload } from "@feito/core/product/local-workspace";
import type { MutationScope } from "@feito/core/product/port";
import type { SnapshotChanges } from "@feito/core/product/replica";
import type { SQLiteChangesCommit, SQLiteSelection } from "@feito/core/product/sqlite-batches";
import { memoryFiles } from "./attachments";
import type { Workspace } from "./local";
import type {
  Bridge, DesktopDraftRequest, DesktopReconcileRequest, DesktopReplayCommit, DesktopScopeRequest, RemoteSpaceMeta, SpaceMeta, SpaceWrite,
} from "./desktop";
import type { StoredDraft } from "@feito/core/types";

function applyLocalChanges(workspace: Workspace, changes: LocalChanges): Workspace {
  let next = changes.product ? applyChangeset(workspace, changes.product) : workspace;
  if (changes.preferences) next = { ...next, preferences: changes.preferences };
  if (changes.comments) {
    const { upsert, remove } = changes.comments;
    const filtered = next.comments.filter(({ id }) => id !== upsert?.id && id !== remove);
    next = { ...next, comments: upsert ? [...filtered, upsert] : filtered };
  }
  if (changes.focusSessions) {
    const { upsert = [], remove } = changes.focusSessions;
    const changed = new Map(upsert.map((item) => [item.id, item]));
    const filtered = next.focusSessions.filter(({ id }) => id !== remove && !changed.has(id));
    next = { ...next, focusSessions: [...filtered, ...changed.values()] };
  }
  return next;
}

function applySnapshotPayload(workspace: Workspace | undefined, payload: Record<string, unknown>): Workspace {
  const replace = payload.replace === true;
  const base: Workspace = replace || !workspace
    ? {
      preferences: (payload.preferences ?? workspace?.preferences) as Workspace["preferences"],
      projects: [], sections: [], tasks: [], labels: [], taskLabels: [], occurrences: [], comments: [], focusSessions: [],
      attachmentCounts: [],
    }
    : workspace;
  const changes = payload as SnapshotChanges;
  const applyTable = <T extends { id: string }>(rows: T[], delta?: { upsert: T[]; remove: string[] }) => {
    if (!delta) return rows;
    const map = new Map(rows.map((row) => [row.id, row]));
    for (const id of delta.remove) map.delete(id);
    for (const row of delta.upsert) map.set(row.id, row);
    return [...map.values()];
  };
  const tasks = applyTable(base.tasks, changes.tasks);
  const taskIds = new Set(tasks.map((t) => t.id));
  const taskLabels = new Map([...base.taskLabels, ...(changes.taskLabels ?? [])]);
  const replacedOcc = new Map(changes.occurrences);
  return {
    preferences: changes.preferences ?? base.preferences,
    projects: applyTable(base.projects, changes.projects),
    sections: applyTable(base.sections, changes.sections),
    tasks,
    labels: applyTable(base.labels, changes.labels),
    taskLabels: [...taskLabels].filter(([id, ids]) => taskIds.has(id) && ids.length > 0),
    occurrences: [
      ...base.occurrences.filter(({ taskId }) => taskIds.has(taskId) && !replacedOcc.has(taskId)),
      ...[...replacedOcc].flatMap(([id, rows]) => taskIds.has(id) ? rows : []),
    ],
    comments: applyTable(base.comments, changes.comments).filter(({ taskId }) => taskIds.has(taskId)),
    focusSessions: applyTable(base.focusSessions, changes.focusSessions),
    attachmentCounts: [...new Map([...base.attachmentCounts, ...(changes.attachmentCounts ?? [])])]
      .filter(([id, total]) => taskIds.has(id) && total > 0),
  };
}

function scopePayloadFromWorkspace(workspace: Workspace, scope: MutationScope): SqliteScopePayload {
  const product = loadScopedProduct(workspace, scope);
  const occurrence = scope.occurrence;
  const previousCompletion = occurrence
    ? workspace.occurrences.find((record) => record.taskId === occurrence.taskId && record.occurrenceId === occurrence.occurrenceId)
    : undefined;
  return {
    preferences: workspace.preferences,
    projects: [...product.projects.values()],
    sections: [...product.sections.values()],
    tasks: [...product.tasks.values()],
    labels: [...product.labels.values()],
    taskLabels: [...product.taskLabels],
    commentCounts: [...product.commentCounts],
    attachmentCounts: [...product.attachmentCounts],
    existing: [...product.existing],
    counts: {
      activeByProject: [...product.counts.activeByProject],
      totalByProject: [...product.counts.totalByProject],
      bySection: [...product.counts.bySection],
      activeByLabel: [...product.counts.activeByLabel],
    },
    previousCompletion: previousCompletion ?? null,
  };
}

/**
 * In-memory implementation of the metadata-only + scoped desktop `Bridge`, used for browser previews
 * and desktop unit tests. Mirrors the exact Rust SQLite semantics without holding documents in `desktop.ts`.
 */
export function memoryDesktopBridge(
  request: Bridge["request"],
  overrides: Partial<Bridge> = {},
) {
  let meta: SpaceMeta | null = null;
  const layers = new Map<string, { working: Workspace; confirmed?: Workspace }>();

  const checkSelection = (selection: SQLiteSelection) => {
    if (!meta || meta.generation !== selection.generation || meta.spaceId !== selection.spaceId) {
      throw new Error("Os dados locais mudaram em outra janela. Recarregue e tente de novo.");
    }
  };

  /** Rascunhos por espaço; somem com o espaço, como na tabela com `ON DELETE CASCADE`. */
  const drafts = new Map<string, Map<string, StoredDraft>>();
  const openDrafts = (spaceId: string, epoch: string) =>
    meta?.spaceId === spaceId && meta.epoch === epoch && layers.has(spaceId) ? drafts.get(spaceId) ?? new Map<string, StoredDraft>() : null;

  const getWorkspace = (spaceId: string, layer: "working" | "confirmed" = "working") => {
    const entry = layers.get(spaceId);
    if (!entry) return undefined;
    return layer === "confirmed" ? entry.confirmed : entry.working;
  };

  const bridge: Bridge = {
    async readMeta() {
      return structuredClone(meta);
    },
    async writeSpace(expected: number | null, update: SpaceWrite) {
      if ((meta?.generation ?? null) !== expected) {
        throw new Error("Os dados locais mudaram em outra janela. Recarregue e tente de novo.");
      }
      const nextGen = (expected ?? 0) + 1;
      if (update.kind === "init") {
        if (update.localId && update.snapshot) {
          layers.set(update.localId, { working: applySnapshotPayload(undefined, update.snapshot as Record<string, unknown>) });
          meta = {
            generation: nextGen, epoch: "", spaceId: update.localId, currentServerId: null,
            discoverSession: false, revokeSession: null, localId: update.localId, remotes: [],
          };
        } else {
          meta = {
            generation: nextGen, epoch: "", spaceId: null, currentServerId: null,
            discoverSession: false, revokeSession: null, localId: null, remotes: [],
          };
        }
      } else if (!meta) {
        throw new Error("O armazenamento do Feito ainda não foi aberto.");
      } else if (update.kind === "createLocal") {
        if (meta.localId) layers.delete(meta.localId);
        layers.set(update.localId, { working: applySnapshotPayload(undefined, update.snapshot as Record<string, unknown>) });
        meta = { ...meta, generation: nextGen, localId: update.localId, spaceId: update.localId };
      } else if (update.kind === "deleteLocal") {
        const wasLocal = meta.spaceId !== null && meta.spaceId === meta.localId;
        if (meta.localId) layers.delete(meta.localId);
        meta = { ...meta, generation: nextGen, localId: null, spaceId: wasLocal ? null : meta.spaceId };
      } else if (update.kind === "replaceLocal") {
        if (!meta.localId) throw new Error("Sem espaço local.");
        layers.set(meta.localId, { working: applySnapshotPayload(undefined, update.snapshot as Record<string, unknown>) });
        meta = { ...meta, generation: nextGen };
      } else if (update.kind === "switchSpace") {
        meta = {
          ...meta, generation: nextGen, spaceId: update.spaceId,
          currentServerId: update.serverId ?? meta.currentServerId,
        };
      } else if (update.kind === "connectServer") {
        let remotes = meta.remotes.filter((r) => {
          const dropDiffAccount = r.origin === update.origin && r.id !== update.id;
          if (dropDiffAccount) layers.delete(r.id);
          return !dropDiffAccount;
        });
        const existing = remotes.find((r) => r.id === update.id);
        const nextRemote: RemoteSpaceMeta = existing
          ? { ...existing, origin: update.origin, user: { id: update.userId, email: update.email }, cursor: update.cursor }
          : {
            id: update.id, origin: update.origin, user: { id: update.userId, email: update.email },
            cursor: update.cursor, notice: null, syncPaused: false, pending: [],
          };
        remotes = existing ? remotes.map((r) => r.id === update.id ? nextRemote : r) : [...remotes, nextRemote];
        if (update.snapshot) {
          const confirmed = applySnapshotPayload(undefined, update.snapshot as Record<string, unknown>);
          layers.set(update.id, { confirmed, working: structuredClone(confirmed) });
        }
        meta = { ...meta, generation: nextGen, spaceId: update.id, currentServerId: update.id, remotes };
      } else if (update.kind === "removeServer") {
        const removed = meta.remotes.find((r) => r.origin === update.origin);
        if (removed) layers.delete(removed.id);
        const remotes = meta.remotes.filter((r) => r.origin !== update.origin);
        const wasCurrent = removed && meta.currentServerId === removed.id;
        const wasActive = removed && meta.spaceId === removed.id;
        meta = {
          ...meta, generation: nextGen, remotes,
          currentServerId: wasCurrent ? null : meta.currentServerId,
          spaceId: wasActive ? (meta.localId ?? null) : meta.spaceId,
        };
      } else if (update.kind === "setSyncPaused") {
        meta = {
          ...meta, generation: nextGen,
          remotes: meta.remotes.map((r) => r.origin === update.origin ? { ...r, syncPaused: update.paused } : r),
        };
      } else if (update.kind === "discardPending") {
        const entry = layers.get(update.spaceId);
        if (entry?.confirmed) entry.working = structuredClone(entry.confirmed);
        meta = {
          ...meta, generation: nextGen,
          remotes: meta.remotes.map((r) => r.id === update.spaceId
            ? { ...r, notice: null, pending: r.pending.filter((op) => op.id !== update.operationId) } : r),
        };
      }
      return structuredClone(meta);
    },
    async readLayer(selection: SQLiteSelection, layer: "working" | "confirmed" = "working") {
      checkSelection(selection);
      const ws = getWorkspace(selection.spaceId, layer);
      return ws ? structuredClone(ws) : null;
    },
    async readLocalLayer() {
      const ws = meta?.localId ? getWorkspace(meta.localId, "working") : undefined;
      return ws ? structuredClone(ws) : null;
    },
    async readContext(selection: SQLiteSelection, kind: "task" | "project", id: string) {
      checkSelection(selection);
      const ws = getWorkspace(selection.spaceId, "working");
      if (!ws) return null;
      if (kind === "task" && !ws.tasks.some((t) => t.id === id)) return null;
      if (kind === "project" && !ws.projects.some((p) => p.id === id)) return null;
      return structuredClone(ws);
    },
    async readScope({ selection, layer = "working", query }: DesktopScopeRequest) {
      checkSelection(selection);
      const ws = getWorkspace(selection.spaceId, layer);
      if (!ws) return null;
      if (query.kind === "scope") return structuredClone(scopePayloadFromWorkspace(ws, query.scope as MutationScope));
      if (query.kind === "summary") {
        const projects = new Map(ws.projects.map((p) => [p.id, p]));
        const labelMap = new Map(ws.taskLabels);
        const projectCounts = new Map<string, number>();
        const labelCounts = new Map<string, number>();
        let base = 0; let today = 0; let tomorrow = 0;
        for (const t of ws.tasks) {
          if (t.data.completedAt !== null || projects.get(t.projectId)?.data.archived !== false) continue;
          projectCounts.set(t.projectId, (projectCounts.get(t.projectId) ?? 0) + 1);
          for (const lid of labelMap.get(t.id) ?? []) labelCounts.set(lid, (labelCounts.get(lid) ?? 0) + 1);
          const due = agendaDate(t.data);
          if (due) {
            if (due <= query.dates[0]) base++;
            else if (due === query.dates[1]) today++;
            else if (due === query.dates[2]) tomorrow++;
          }
        }
        return structuredClone({
          timezone: ws.preferences.timezone, projects: ws.projects, labels: ws.labels,
          projectCounts: [...projectCounts], labelCounts: [...labelCounts], todayBuckets: [base, today, tomorrow],
        });
      }
      if (query.kind === "taskView") {
        const spec = query.spec;
        const projects = new Map(ws.projects.map((p) => [p.id, p]));
        const labelMap = new Map(ws.taskLabels);
        const visible = ws.tasks.filter((t) => projects.get(t.projectId)?.data.archived === false);
        let candidates = [] as Workspace["tasks"];
        if (spec.mode === "today") {
          candidates = visible.filter((t) =>
            (t.data.completedAt === null && (agendaDate(t.data) ?? "9999-99-99") <= spec.maxDue)
            || (spec.includeCompleted === 1 && t.data.completedAt !== null && t.data.completedAt >= spec.minCompleted));
        } else if (spec.mode === "upcoming") {
          candidates = visible.filter((t) =>
            t.data.completedAt === null && [t.data.dueDate, t.data.deadline].some((date) =>
              date !== null && date >= spec.minDue && date <= spec.maxDue));
        } else if (spec.mode === "label") {
          candidates = visible
            .filter((t) => t.data.completedAt === null && (labelMap.get(t.id)?.includes(spec.labelId) ?? false) && (!spec.after || t.id > spec.after))
            .sort((a, b) => a.id.localeCompare(b.id))
            .slice(0, spec.limit);
        } else if (spec.mode === "taskIds") {
          const wanted = new Set(spec.ids);
          candidates = visible.filter((t) => wanted.has(t.id));
        } else if (spec.mode === "projectIds") {
          const wanted = new Set(spec.ids);
          const done = new Set(spec.doneIds);
          candidates = visible.filter((t) => t.parentId === null && wanted.has(t.projectId) && (t.data.completedAt === null || done.has(t.id)));
        } else if (spec.mode === "postponed") {
          candidates = visible.filter((t) => t.data.completedAt === null && t.data.postponements !== undefined);
        }
        const candidateIds = candidates.map((t) => t.id);
        const candidateSet = new Set(candidateIds);
        const parentIds = new Set(candidates.flatMap((t) => t.parentId ? [t.parentId] : []));
        const related = ws.tasks.filter((t) => candidateSet.has(t.id) || parentIds.has(t.id) || (t.parentId !== null && candidateSet.has(t.parentId)));
        const projIds = new Set(related.map((t) => t.projectId));
        const secIds = new Set(related.flatMap((t) => t.sectionId ? [t.sectionId] : []));
        const taskLabels = ws.taskLabels.filter(([id]) => candidateSet.has(id));
        const usedLabels = new Set(taskLabels.flatMap(([, ids]) => ids));
        return structuredClone({
          timezone: ws.preferences.timezone,
          projectExists: !spec.checkProjectId || ws.projects.some((p) => p.id === spec.checkProjectId) ? 1 : 0,
          labelExists: !spec.checkLabelId || ws.labels.some((l) => l.id === spec.checkLabelId) ? 1 : 0,
          candidateIds,
          tasks: related,
          projects: ws.projects.filter((p) => projIds.has(p.id)),
          sections: ws.sections.filter((s) => secIds.has(s.id)),
          taskLabels,
          labels: ws.labels.filter((l) => usedLabels.has(l.id)),
          attachmentCounts: ws.attachmentCounts.filter(([id]) => related.some((t) => t.id === id)),
        });
      }
      if (query.kind === "history") {
        if (query.taskId) {
          const task = ws.tasks.find((t) => t.id === query.taskId);
          return structuredClone({
            timezone: ws.preferences.timezone,
            taskExists: task ? 1 : 0,
            projects: [],
            tasks: task ? [task] : [],
            occurrences: ws.occurrences.filter((o) => o.taskId === query.taskId),
          });
        }
        const occTaskIds = new Set(ws.occurrences.map((o) => o.taskId));
        const allTasks = new Map(ws.tasks.map((t) => [t.id, t]));
        const included = new Set<string>();
        for (const t of ws.tasks) {
          if (t.data.completedAt !== null || occTaskIds.has(t.id)) {
            let cur: Workspace["tasks"][number] | undefined = t;
            while (cur && !included.has(cur.id)) {
              included.add(cur.id);
              cur = cur.parentId ? allTasks.get(cur.parentId) : undefined;
            }
          }
        }
        return structuredClone({
          timezone: ws.preferences.timezone,
          taskExists: 1,
          projects: ws.projects,
          tasks: ws.tasks.filter((t) => included.has(t.id)),
          occurrences: ws.occurrences,
        });
      }
      if (query.kind === "search") {
        const spec = query.spec;
        const projects = new Map(ws.projects.map((p) => [p.id, p]));
        const labelMap = new Map(ws.taskLabels);
        let rows = ws.tasks
          .filter((t) => projects.get(t.projectId)?.data.archived === false)
          .filter((t) => !spec.projectId || t.projectId === spec.projectId)
          .filter((t) => !spec.labelId || (labelMap.get(t.id)?.includes(spec.labelId) ?? false))
          .filter((t) => spec.includeCompleted === 1 || t.data.completedAt === null)
          .filter((t) => spec.priority === null || t.data.priority === spec.priority)
          .filter((t) => {
            if (!spec.dateKind) return true;
            if (spec.dateKind === "today") return t.data.dueDate === spec.today;
            if (spec.dateKind === "overdue") return t.data.completedAt === null && t.data.dueDate !== null && t.data.dueDate < spec.today;
            if (spec.dateKind === "none") return t.data.dueDate === null;
            return t.data.dueDate !== null && t.data.dueDate >= spec.dateFrom! && t.data.dueDate <= spec.dateTo!;
          })
          .map((t) => [t.id, t.data.title, t.data.description, t.data.completedAt !== null ? 1 : 0] as [string, string, string, number]);
        if (spec.hasText === 0) {
          rows = rows
            .filter(([id, , , completed]) => !spec.afterId || completed > spec.afterCompleted! || (completed === spec.afterCompleted! && id > spec.afterId))
            .sort((a, b) => a[3] - b[3] || (a[0] < b[0] ? -1 : Number(a[0] > b[0])))
            .slice(0, spec.limit);
        }
        return structuredClone({
          projectExists: !spec.projectId || ws.projects.some((p) => p.id === spec.projectId) ? 1 : 0,
          labelExists: !spec.labelId || ws.labels.some((l) => l.id === spec.labelId) ? 1 : 0,
          rows,
        });
      }
      if (query.kind === "revision") {
        const map = {
          tasks: ws.tasks, projects: ws.projects, sections: ws.sections, labels: ws.labels,
          comments: ws.comments, "focus-sessions": ws.focusSessions,
        };
        return map[query.collection].find((item) => item.id === query.id)?.revision ?? null;
      }
      if (query.kind === "me") {
        const inbox = ws.projects.find((p) => p.isInbox);
        return inbox ? { preferences: structuredClone(ws.preferences), inboxProjectId: inbox.id } : null;
      }
      if (query.kind === "preferences") return structuredClone(ws.preferences);
      if (query.kind === "taskComments") {
        return {
          exists: ws.tasks.some((t) => t.id === query.taskId) ? 1 : 0,
          comments: structuredClone(ws.comments.filter((c) => c.taskId === query.taskId)),
        };
      }
      if (query.kind === "commentContext") {
        const comment = query.commentId ? ws.comments.find((c) => c.id === query.commentId) ?? null : null;
        const taskId = query.taskId ?? comment?.taskId;
        const task = taskId ? ws.tasks.find((t) => t.id === taskId) : undefined;
        const project = task ? ws.projects.find((p) => p.id === task.projectId) : undefined;
        if (!task || !project) return null;
        return structuredClone({
          task, project, comment, count: ws.comments.filter((c) => c.taskId === task.id).length,
        });
      }
      if (query.kind === "focusSessions") return structuredClone(ws.focusSessions);
      return null;
    },
    async commitChanges({ selection, changes, queue }: SQLiteChangesCommit) {
      checkSelection(selection);
      const entry = layers.get(selection.spaceId);
      if (!entry || !meta) throw new Error("Espaço não encontrado.");
      entry.working = applyLocalChanges(entry.working, changes);
      if (queue) {
        const remote = meta.remotes.find((r) => r.id === selection.spaceId);
        if (!remote) throw new Error("Espaço remoto não encontrado.");
        if (queue.kind === "append") remote.pending = [...remote.pending, structuredClone(queue.operation)];
        else if (queue.kind === "amend") {
          remote.pending = remote.pending.map((op) => op.id === queue.operation.id ? structuredClone(queue.operation) : op);
        } else if (queue.kind === "cancel") {
          remote.pending = remote.pending.filter((op) => op.id !== queue.operationId);
        }
      }
      meta = { ...meta, generation: meta.generation + 1 };
      return meta.generation;
    },
    async reconcileReplica({ selection, snapshot, removed, cursor, notice, email }: DesktopReconcileRequest) {
      checkSelection(selection);
      const entry = layers.get(selection.spaceId);
      if (!entry || !meta) throw new Error("Espaço não encontrado.");
      if (snapshot) {
        entry.confirmed = applySnapshotPayload(entry.confirmed, snapshot as Record<string, unknown>);
      }
      if (entry.confirmed) entry.working = structuredClone(entry.confirmed);
      const drop = new Set(removed);
      meta = {
        ...meta, generation: meta.generation + 1,
        remotes: meta.remotes.map((r) => r.id === selection.spaceId ? {
          ...r, cursor,
          notice: notice ?? r.notice,
          user: email ? { ...r.user, email } : r.user,
          pending: r.pending.filter((op) => !drop.has(op.id)),
        } : r),
      };
      return meta.generation;
    },
    async applyReplay({ selection, changes }: DesktopReplayCommit) {
      checkSelection(selection);
      const entry = layers.get(selection.spaceId);
      if (!entry || !meta) throw new Error("Espaço não encontrado.");
      if (changes) entry.working = applyLocalChanges(entry.working, changes);
      meta = { ...meta, generation: meta.generation + 1 };
      return meta.generation;
    },
    async markSent(selection: SQLiteSelection, id: string) {
      checkSelection(selection);
      if (!meta) throw new Error("Sem seleção.");
      meta = {
        ...meta, generation: meta.generation + 1,
        remotes: meta.remotes.map((r) => r.id === selection.spaceId
          ? { ...r, pending: r.pending.map((op) => op.id === id ? { ...op, sent: true as const } : op) } : r),
      };
      return meta.generation;
    },
    async drafts(draft: DesktopDraftRequest) {
      if (draft.kind === "clear") {
        drafts.delete(draft.spaceId);
        return null;
      }
      const space = openDrafts(draft.spaceId, draft.epoch);
      if (!space) return null;
      if (draft.kind === "read") return structuredClone(space.get(draft.context) ?? null);
      if (draft.kind === "remove") space.delete(draft.context);
      else {
        space.set(draft.context, {
          savedAt: draft.savedAt,
          ...(draft.title !== null && { title: draft.title }),
          ...(draft.description !== null && { description: draft.description }),
        });
        drafts.set(draft.spaceId, space);
      }
      return null;
    },
    request,
    ...overrides,
  };

  return {
    bridge,
    getMeta: () => meta,
    setMeta: (next: SpaceMeta | null) => { meta = next; },
    getLayer: (spaceId: string, layer: "working" | "confirmed" = "working") => getWorkspace(spaceId, layer),
    hasTask: (spaceId: string, taskId: string) => !!getWorkspace(spaceId, "working")?.tasks.some((t) => t.id === taskId),
    /** Files of the local space, counted per task like the native triggers do. */
    files: () => memoryFiles(
      (spaceId, taskId) => !!getWorkspace(spaceId, "working")?.tasks.some((t) => t.id === taskId),
      (spaceId, taskId, delta) => {
        const entry = layers.get(spaceId);
        if (!entry) return;
        const counts = new Map(entry.working.attachmentCounts);
        const total = (counts.get(taskId) ?? 0) + delta;
        if (total > 0) counts.set(taskId, total);
        else counts.delete(taskId);
        entry.working = { ...entry.working, attachmentCounts: [...counts] };
      },
    ),
  };
}
