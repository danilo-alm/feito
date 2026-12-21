import { expect, test as base, type Page } from "@playwright/test";
import { newWorkspace, type Workspace } from "../../../desktop/src/data/local";
import type { StoredAttachment } from "../../../desktop/src/data/attachments";
import type {
  DesktopReconcileRequest, DesktopReplayCommit, DesktopScopeRequest, RemoteSpaceMeta, SpaceMeta, SpaceWrite,
} from "../../../desktop/src/data/desktop";
import type { LocalChanges } from "@feito/core/product/changeset";
import type { MutationScope } from "@feito/core/product/port";
import type { Operation, Replica, SnapshotChanges } from "@feito/core/product/replica";
import type { SQLiteChangesCommit, SQLiteSelection } from "@feito/core/product/sqlite-batches";
import type { AttachmentStorage } from "@feito/core/types";
import { version as appVersion } from "../../../desktop/package.json";

export const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await use(page);
    expect(errors, "Erros não tratados na interface do desktop").toEqual([]);
  },
});

export type MockProfile = {
  generation: number;
  serverVersion?: string;
  serverProtocol?: { oldest: number; current: number };
  /** The account a new connection signs in to, before this computer keeps any. */
  newAccount?: { user: { id: string; email: string }; workspace: Workspace };
  value: {
    version: 1;
    active: "local" | "server" | "none";
    local?: Workspace;
    server?: Replica & { origin: string; syncPaused?: boolean };
    servers?: (Replica & { origin: string; syncPaused?: boolean })[];
    previousServers?: (Replica & { origin: string; syncPaused?: boolean })[];
  };
};

export type ServerRequest = { method: string; path: string; body?: unknown };

/** Responde a pedidos ao servidor antes das respostas fixas de `mockDesktop`. Sem resposta, valem as fixas. */
export const answerServer = (page: Page, answer: (request: ServerRequest) => { status: number; body: unknown } | undefined) =>
  page.exposeFunction("testServer", answer);

/** Simula a fronteira nativa, mantendo a detecção do Tauri e a barra de título reais. */
export async function mockDesktop(
  page: Page,
  initial: MockProfile | null,
  simulateServer = false,
  /** O cofre perdeu a chave; este código abre os dados. Sem código, não há chave de recuperação. */
  lostKey?: { code?: string },
  /** Quando verdadeiro, guarda o estado em sessionStorage para sobreviver a reloads. */
  persist = false,
) {
  await page.addInitScript(({ initial, simulateServer, lostKey, persist, appVersion }) => {
    const STORAGE_KEY = "test:native-desktop-state";
    let locked = !!lostKey;
    let recoveryCode = lostKey?.code;

    type LayerPair = { working: Workspace; confirmed?: Workspace };
    let meta: SpaceMeta | null = null;
    const layers = new Map<string, LayerPair>();

    const saveState = () => {
      if (!persist) return;
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ meta, layers: [...layers.entries()] }));
    };

    const persisted = persist ? sessionStorage.getItem(STORAGE_KEY) : null;
    if (persisted) {
      const parsed = JSON.parse(persisted) as { meta: SpaceMeta | null; layers: [string, LayerPair][] };
      meta = parsed.meta;
      for (const [k, v] of parsed.layers) layers.set(k, v);
    } else if (initial) {
      const val = initial.value;
      const localId = val.local ? (val.local.projects.find((p) => p.isInbox)?.id ?? "local") : null;
      if (val.local && localId) layers.set(localId, { working: structuredClone(val.local) });
      const allServers = val.servers ?? [
        ...(val.server ? [val.server] : []),
        ...(val.previousServers ?? []),
      ];
      const remotes: RemoteSpaceMeta[] = allServers.map((s) => {
        const id = `${s.origin}:${s.user.id}`;
        layers.set(id, {
          working: structuredClone(s.working),
          confirmed: s.confirmed ? structuredClone(s.confirmed) : undefined,
        });
        return {
          id, origin: s.origin, user: structuredClone(s.user), cursor: s.cursor,
          notice: s.notice ?? null, syncPaused: s.syncPaused === true, pending: structuredClone(s.pending),
        };
      });
      const currentServer = val.server ? remotes.find((r) => r.origin === val.server!.origin) : remotes[0];
      const spaceId = val.active === "local" ? localId : val.active === "server" ? (currentServer?.id ?? null) : null;
      meta = {
        generation: initial.generation, epoch: "", spaceId,
        currentServerId: currentServer?.id ?? null,
        discoverSession: false, revokeSession: null, localId, remotes,
      };
      saveState();
    }

    const applyTable = <T extends { id: string }>(rows: T[], delta?: { upsert: T[]; remove: string[] }) => {
      if (!delta) return rows;
      const map = new Map(rows.map((r) => [r.id, r]));
      for (const id of delta.remove) map.delete(id);
      for (const row of delta.upsert) map.set(row.id, row);
      return [...map.values()];
    };

    const applyChanges = (ws: Workspace, changes: LocalChanges): Workspace => {
      let next = ws;
      if (changes.product) {
        const p = changes.product;
        const tasks = applyTable(next.tasks, p.tasks);
        const taskIds = new Set(tasks.map((t) => t.id));
        const taskLabels = new Map(next.taskLabels);
        for (const id of p.taskLabels.remove) taskLabels.delete(id);
        for (const [id, ids] of p.taskLabels.upsert) {
          if (ids.length && taskIds.has(id)) taskLabels.set(id, ids);
          else taskLabels.delete(id);
        }
        for (const id of p.tasks.remove) taskLabels.delete(id);
        const occs = next.occurrences.filter((o) =>
          taskIds.has(o.taskId)
          && !(p.occurrences.remove && o.taskId === p.occurrences.remove.taskId && o.occurrenceId === p.occurrences.remove.occurrenceId));
        if (p.occurrences.insert && !occs.some((o) => o.taskId === p.occurrences.insert!.taskId && o.occurrenceId === p.occurrences.insert!.occurrenceId)) {
          occs.push(p.occurrences.insert);
        }
        next = {
          ...next,
          projects: applyTable(next.projects, p.projects),
          sections: applyTable(next.sections, p.sections),
          tasks,
          labels: applyTable(next.labels, p.labels),
          taskLabels: [...taskLabels].filter(([id]) => taskIds.has(id)),
          occurrences: occs,
          comments: next.comments.filter((c) => taskIds.has(c.taskId)),
        };
      }
      if (changes.preferences) next = { ...next, preferences: changes.preferences };
      if (changes.comments) {
        const { upsert, remove } = changes.comments;
        const filtered = next.comments.filter((c) => c.id !== upsert?.id && c.id !== remove);
        next = { ...next, comments: upsert ? [...filtered, upsert] : filtered };
      }
      if (changes.focusSessions) {
        const { upsert = [], remove } = changes.focusSessions;
        const changed = new Map(upsert.map((s) => [s.id, s]));
        const filtered = next.focusSessions.filter((s) => s.id !== remove && !changed.has(s.id));
        next = { ...next, focusSessions: [...filtered, ...changed.values()] };
      }
      return next;
    };

    const applySnapshot = (ws: Workspace | undefined, payload: Record<string, unknown>): Workspace => {
      const replace = payload.replace === true;
      const base: Workspace = replace || !ws
        ? {
          preferences: (payload.preferences ?? ws?.preferences) as Workspace["preferences"],
          projects: [], sections: [], tasks: [], labels: [], taskLabels: [], occurrences: [], comments: [], focusSessions: [],
          attachmentCounts: [],
        }
        : ws;
      const c = payload as SnapshotChanges;
      const tasks = applyTable(base.tasks, c.tasks);
      const taskIds = new Set(tasks.map((t) => t.id));
      const taskLabels = new Map([...base.taskLabels, ...(c.taskLabels ?? [])]);
      const replacedOcc = new Map(c.occurrences);
      return {
        preferences: c.preferences ?? base.preferences,
        projects: applyTable(base.projects, c.projects),
        sections: applyTable(base.sections, c.sections),
        tasks,
        labels: applyTable(base.labels, c.labels),
        taskLabels: [...taskLabels].filter(([id, ids]) => taskIds.has(id) && ids.length > 0),
        occurrences: [
          ...base.occurrences.filter((o) => taskIds.has(o.taskId) && !replacedOcc.has(o.taskId)),
          ...[...replacedOcc].flatMap(([id, rows]) => taskIds.has(id) ? rows : []),
        ],
        comments: applyTable(base.comments, c.comments).filter((cm) => taskIds.has(cm.taskId)),
        focusSessions: applyTable(base.focusSessions, c.focusSessions),
        attachmentCounts: [...new Map([...base.attachmentCounts, ...(c.attachmentCounts ?? [])])]
          .filter(([id, total]) => taskIds.has(id) && total > 0),
      };
    };

    const scopePayload = (ws: Workspace, scope: MutationScope) => {
      const commentCounts = new Map<string, number>();
      for (const c of ws.comments) commentCounts.set(c.taskId, (commentCounts.get(c.taskId) ?? 0) + 1);
      // Like load-scope.sql, every requested project, section and label has a count, zero included.
      const activeByProject = new Map(ws.projects.map((p) => [p.id, 0]));
      const totalByProject = new Map(ws.projects.map((p) => [p.id, 0]));
      const bySection = new Map(ws.sections.map((s) => [s.id, 0]));
      const activeByLabel = new Map(ws.labels.map((l) => [l.id, 0]));
      const labelMap = new Map(ws.taskLabels);
      for (const t of ws.tasks) {
        totalByProject.set(t.projectId, (totalByProject.get(t.projectId) ?? 0) + 1);
        if (t.sectionId) bySection.set(t.sectionId, (bySection.get(t.sectionId) ?? 0) + 1);
        if (t.data.completedAt === null) {
          activeByProject.set(t.projectId, (activeByProject.get(t.projectId) ?? 0) + 1);
          for (const lid of labelMap.get(t.id) ?? []) activeByLabel.set(lid, (activeByLabel.get(lid) ?? 0) + 1);
        }
      }
      const existing: string[] = [];
      for (const check of scope.ids ?? []) {
        const list = check.collection === "projects" ? ws.projects : check.collection === "sections" ? ws.sections : check.collection === "tasks" ? ws.tasks : ws.labels;
        if (list.some((item) => item.id === check.id)) existing.push(`${check.collection}:${check.id}`);
      }
      const previousCompletion = scope.occurrence
        ? ws.occurrences.find((o) => o.taskId === scope.occurrence!.taskId && o.occurrenceId === scope.occurrence!.occurrenceId) ?? null
        : null;
      return {
        preferences: ws.preferences, projects: ws.projects, sections: ws.sections, tasks: ws.tasks,
        labels: ws.labels, taskLabels: ws.taskLabels, commentCounts: [...commentCounts],
        attachmentCounts: ws.attachmentCounts, existing,
        counts: {
          activeByProject: [...activeByProject], totalByProject: [...totalByProject],
          bySection: [...bySection], activeByLabel: [...activeByLabel],
        },
        previousCompletion,
      };
    };

    const attachments = new Map<string, StoredAttachment>();
    // Like the native triggers, local files keep the count of their task.
    const countAttachment = (spaceId: string, taskId: string, delta: number) => {
      const entry = layers.get(spaceId);
      if (!entry) return;
      const counts = new Map(entry.working.attachmentCounts);
      const total = (counts.get(taskId) ?? 0) + delta;
      if (total > 0) counts.set(taskId, total);
      else counts.delete(taskId);
      entry.working = { ...entry.working, attachmentCounts: [...counts] };
    };
    const attachmentBytes = new Map<string, ArrayBuffer>();
    let callbackId = 0;
    const callbacks = new Map<number, (data: unknown) => void>();
    const focusTrayListeners = new Map<number, EventListener>();
    type Connection = { kind: "app" } | { kind: "server"; origin: string; key: string };
    let claude: Connection | null = null;
    let codex: Connection | null = null;
    let mcpKeys: { id: string; name: string; createdAt: string; lastUsedAt: string | null }[] = [];
    let failNextClient = true;

    const checkSelection = (selection?: SQLiteSelection) => {
      if (!meta || !selection || meta.generation !== selection.generation || meta.spaceId !== selection.spaceId) {
        throw new Error("Geração inválida");
      }
    };

    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: (callback?: (data: unknown) => void) => {
          const id = ++callbackId;
          if (callback) callbacks.set(id, callback);
          return id;
        },
        unregisterCallback: (id: number) => callbacks.delete(id),
        async invoke(command: string, args?: {
          generation?: number | null; expected?: number | null; update?: SpaceWrite;
          layer?: "working" | "confirmed"; selection?: SQLiteSelection;
          request?: DesktopScopeRequest & DesktopReconcileRequest & DesktopReplayCommit & { action?: string };
          commit?: SQLiteChangesCommit;
          path?: string; body?: { email: string; name?: string }; origin?: string;
          method?: string; client?: string; connection?: Connection | null; code?: string; id?: string;
          spaceId?: string; taskId?: string; thumbnail?: string;
          presentation?: { clock: { mode: string }; tooltip: string };
          event?: string; handler?: number; eventId?: number;
        }, options?: { headers?: Record<string, string> }) {
          switch (command) {
            case "read_meta":
              if (locked) throw { code: "key-missing", message: "A chave do Feito não foi encontrada no cofre do sistema." };
              return structuredClone(meta);
            case "reset_workspace":
              locked = false;
              recoveryCode = undefined;
              meta = null;
              layers.clear();
              saveState();
              return;
            case "has_recovery_key": return recoveryCode !== undefined;
            case "create_recovery_key": return recoveryCode = "7K3M9QXT2WHB5RNZ8CDV4YEP6JFA";
            case "open_with_recovery_key":
              if (args?.code !== recoveryCode) throw { code: "wrong-code", message: "Este código não abre estes dados." };
              locked = false;
              return;
            case "write_space": {
              const expected = args?.generation ?? null;
              const update = args?.update;
              if (!update || (meta?.generation ?? null) !== expected) throw new Error("Geração inválida");
              const nextGen = (expected ?? 0) + 1;
              if (update.kind === "init") {
                if (update.localId && update.snapshot) {
                  layers.set(update.localId, { working: applySnapshot(undefined, update.snapshot as Record<string, unknown>) });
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
                throw new Error("Sem espaço.");
              } else if (update.kind === "createLocal") {
                if (meta.localId) layers.delete(meta.localId);
                layers.set(update.localId, { working: applySnapshot(undefined, update.snapshot as Record<string, unknown>) });
                meta = { ...meta, generation: nextGen, localId: update.localId, spaceId: update.localId };
              } else if (update.kind === "deleteLocal") {
                const wasLocal = meta.spaceId !== null && meta.spaceId === meta.localId;
                if (meta.localId) layers.delete(meta.localId);
                meta = { ...meta, generation: nextGen, localId: null, spaceId: wasLocal ? null : meta.spaceId };
              } else if (update.kind === "replaceLocal") {
                if (!meta.localId) throw new Error("Sem espaço local.");
                layers.set(meta.localId, { working: applySnapshot(undefined, update.snapshot as Record<string, unknown>) });
                meta = { ...meta, generation: nextGen };
              } else if (update.kind === "switchSpace") {
                meta = { ...meta, generation: nextGen, spaceId: update.spaceId, currentServerId: update.serverId ?? meta.currentServerId };
              } else if (update.kind === "connectServer") {
                let remotes = meta.remotes.filter((r) => {
                  const dropDiff = r.origin === update.origin && r.id !== update.id;
                  if (dropDiff) layers.delete(r.id);
                  return !dropDiff;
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
                  const confirmed = applySnapshot(undefined, update.snapshot as Record<string, unknown>);
                  layers.set(update.id, { confirmed, working: structuredClone(confirmed) });
                }
                meta = { ...meta, generation: nextGen, spaceId: update.id, currentServerId: update.id, remotes };
              } else if (update.kind === "removeServer") {
                const removed = meta.remotes.find((r) => r.origin === update.origin);
                if (removed) layers.delete(removed.id);
                const remotes = meta.remotes.filter((r) => r.origin !== update.origin);
                meta = {
                  ...meta, generation: nextGen, remotes,
                  currentServerId: removed && meta.currentServerId === removed.id ? null : meta.currentServerId,
                  spaceId: removed && meta.spaceId === removed.id ? (meta.localId ?? null) : meta.spaceId,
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
                    ? { ...r, notice: null, pending: r.pending.filter((op: Operation) => op.id !== update.operationId) } : r),
                };
              }
              saveState();
              return structuredClone(meta);
            }
            case "read_layer": {
              checkSelection(args?.selection);
              const entry = layers.get(args!.selection!.spaceId);
              const layer = args?.layer === "confirmed" ? entry?.confirmed : entry?.working;
              return layer ? structuredClone(layer) : null;
            }
            case "read_local_layer": {
              const local = meta?.localId ? layers.get(meta.localId)?.working : undefined;
              return local ? structuredClone(local) : null;
            }
            case "read_workspace_context": {
              checkSelection(args?.selection);
              return structuredClone(layers.get(args!.selection!.spaceId)?.working ?? null);
            }
            case "read_scope": {
              const req = args?.request;
              checkSelection(req?.selection);
              const entry = layers.get(req!.selection.spaceId);
              const ws = req?.layer === "confirmed" ? entry?.confirmed : entry?.working;
              if (!ws || !req) return null;
              const q = req.query;
              if (q.kind === "scope") return structuredClone(scopePayload(ws, q.scope as MutationScope));
              if (q.kind === "summary") {
                const projects = new Map(ws.projects.map((p) => [p.id, p]));
                const labelMap = new Map(ws.taskLabels);
                const projectCounts = new Map<string, number>();
                const labelCounts = new Map<string, number>();
                let base = 0; let today = 0; let tomorrow = 0;
                for (const t of ws.tasks) {
                  if (t.data.completedAt !== null || projects.get(t.projectId)?.data.archived !== false) continue;
                  projectCounts.set(t.projectId, (projectCounts.get(t.projectId) ?? 0) + 1);
                  for (const lid of labelMap.get(t.id) ?? []) labelCounts.set(lid, (labelCounts.get(lid) ?? 0) + 1);
                  if (t.data.dueDate) {
                    if (t.data.dueDate <= q.dates[0]) base++;
                    else if (t.data.dueDate === q.dates[1]) today++;
                    else if (t.data.dueDate === q.dates[2]) tomorrow++;
                  }
                }
                return structuredClone({
                  timezone: ws.preferences.timezone, projects: ws.projects, labels: ws.labels,
                  projectCounts: [...projectCounts], labelCounts: [...labelCounts], todayBuckets: [base, today, tomorrow],
                });
              }
              if (q.kind === "taskView") {
                const spec = q.spec;
                const projects = new Map(ws.projects.map((p) => [p.id, p]));
                const labelMap = new Map(ws.taskLabels);
                const visible = ws.tasks.filter((t) => projects.get(t.projectId)?.data.archived === false);
                let candidates = [] as Workspace["tasks"];
                if (spec.mode === "today") {
                  candidates = visible.filter((t) =>
                    (t.data.completedAt === null && t.data.dueDate !== null && t.data.dueDate <= spec.maxDue)
                    || (spec.includeCompleted === 1 && t.data.completedAt !== null && t.data.completedAt >= spec.minCompleted));
                } else if (spec.mode === "upcoming") {
                  candidates = visible.filter((t) =>
                    t.data.completedAt === null && t.data.dueDate !== null && t.data.dueDate >= spec.minDue && t.data.dueDate <= spec.maxDue);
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
              if (q.kind === "history") {
                if (q.taskId) {
                  const task = ws.tasks.find((t) => t.id === q.taskId);
                  return structuredClone({
                    timezone: ws.preferences.timezone,
                    taskExists: task ? 1 : 0,
                    projects: [],
                    tasks: task ? [task] : [],
                    occurrences: ws.occurrences.filter((o) => o.taskId === q.taskId),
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
              if (q.kind === "search") {
                const spec = q.spec;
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
              if (q.kind === "revision") {
                const map = {
                  tasks: ws.tasks, projects: ws.projects, sections: ws.sections, labels: ws.labels,
                  comments: ws.comments, "focus-sessions": ws.focusSessions,
                };
                return map[q.collection].find((item) => item.id === q.id)?.revision ?? null;
              }
              if (q.kind === "me") {
                const inbox = ws.projects.find((p) => p.isInbox);
                return inbox ? { preferences: structuredClone(ws.preferences), inboxProjectId: inbox.id } : null;
              }
              if (q.kind === "preferences") return structuredClone(ws.preferences);
              if (q.kind === "taskComments") {
                return { exists: ws.tasks.some((t) => t.id === q.taskId) ? 1 : 0, comments: structuredClone(ws.comments.filter((c) => c.taskId === q.taskId)) };
              }
              if (q.kind === "commentContext") {
                const comment = q.commentId ? ws.comments.find((c) => c.id === q.commentId) ?? null : null;
                const taskId = q.taskId ?? comment?.taskId;
                const task = taskId ? ws.tasks.find((t) => t.id === taskId) : undefined;
                const project = task ? ws.projects.find((p) => p.id === task.projectId) : undefined;
                if (!task || !project) return null;
                return structuredClone({ task, project, comment, count: ws.comments.filter((c) => c.taskId === task.id).length });
              }
              if (q.kind === "focusSessions") return structuredClone(ws.focusSessions);
              return null;
            }
            case "commit_changes": {
              const commit = args?.commit;
              checkSelection(commit?.selection);
              const entry = layers.get(commit!.selection.spaceId);
              if (!entry || !meta) throw new Error("Espaço não encontrado");
              entry.working = applyChanges(entry.working, commit!.changes);
              if (commit!.queue) {
                const remote = meta.remotes.find((r) => r.id === commit!.selection.spaceId);
                if (!remote) throw new Error("Espaço remoto não encontrado");
                if (commit!.queue.kind === "append") remote.pending = [...remote.pending, structuredClone(commit!.queue.operation)];
                else if (commit!.queue.kind === "amend") {
                  const target = commit!.queue.operation;
                  remote.pending = remote.pending.map((op) => op.id === target.id ? structuredClone(target) : op);
                } else if (commit!.queue.kind === "cancel") {
                  const dropId = commit!.queue.operationId;
                  remote.pending = remote.pending.filter((op) => op.id !== dropId);
                }
              }
              meta = { ...meta, generation: meta.generation + 1 };
              saveState();
              return meta.generation;
            }
            case "reconcile_replica": {
              const req = args?.request;
              checkSelection(req?.selection);
              const entry = layers.get(req!.selection.spaceId);
              if (!entry || !meta) throw new Error("Espaço não encontrado");
              if (req!.snapshot) entry.confirmed = applySnapshot(entry.confirmed, req!.snapshot as Record<string, unknown>);
              if (entry.confirmed) entry.working = structuredClone(entry.confirmed);
              const drop = new Set(req!.removed);
              meta = {
                ...meta, generation: meta.generation + 1,
                remotes: meta.remotes.map((r) => r.id === req!.selection.spaceId ? {
                  ...r, cursor: req!.cursor, notice: req!.notice ?? r.notice,
                  user: req!.email ? { ...r.user, email: req!.email } : r.user,
                  pending: r.pending.filter((op) => !drop.has(op.id)),
                } : r),
              };
              saveState();
              return meta.generation;
            }
            case "apply_replay": {
              const req = args?.request;
              checkSelection(req?.selection);
              const entry = layers.get(req!.selection.spaceId);
              if (!entry || !meta) throw new Error("Espaço não encontrado");
              if (req!.changes) entry.working = applyChanges(entry.working, req!.changes);
              meta = { ...meta, generation: meta.generation + 1 };
              saveState();
              return meta.generation;
            }
            case "mark_operation_sent": {
              checkSelection(args?.selection);
              meta = {
                ...meta!, generation: meta!.generation + 1,
                remotes: meta!.remotes.map((r) => r.id === args!.selection!.spaceId
                  ? { ...r, pending: r.pending.map((op) => op.id === args?.id ? { ...op, sent: true as const } : op) } : r),
              };
              saveState();
              return meta.generation;
            }
            case "server_request": {
              if (!simulateServer) throw new Error("Servidor indisponível na prévia");
              const answer = await (window as { testServer?: (request: unknown) => Promise<unknown> }).testServer?.(args);
              if (answer) return answer;
              if (args?.path === "/api/health/live") return { status: 200, body: { status: "ok", version: initial?.serverVersion ?? appVersion, protocol: initial?.serverProtocol ?? { oldest: 1, current: 1 } } };
              const remote = meta?.remotes.find((r) => r.id === meta!.currentServerId) ?? meta?.remotes[0];
              const fresh = initial?.newAccount;
              if (!remote && fresh) {
                if (args?.path === "/api/v1/auth/login") return { status: 200, body: { user: fresh.user, mustChangePassword: false } };
                return { status: 200, body: { user: fresh.user, cursor: 0, workspace: fresh.workspace } };
              }
              if (!remote) throw new Error("Servidor não configurado");
              if (args?.path === "/api/v1/storage") {
                return { status: 200, body: {
                  bytes: 0, count: 0, taskCount: 0,
                  open: 0, completed: 0, archived: 0, measuring: 0,
                  largest: [], retentionDays: null, limitBytes: null, allowed: true,
                } satisfies AttachmentStorage };
              }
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
              if (args?.path === "/api/v1/auth/login") return { status: 200, body: { user: { ...remote.user, email: args.body?.email }, mustChangePassword: false } };
              return { status: 200, body: { user: { ...remote.user, email: args?.body?.email ?? remote.user.email }, cursor: 0, workspace: layers.get(remote.id)?.confirmed } };
            }
            case "start_product_events": return ++callbackId;
            case "stop_product_events": return;
            // A prévia não tem releases: o app está sempre na versão mais nova.
            case "check_app_update": return null;
            case "download_app_update":
            case "cancel_app_update":
            case "install_app_update": return;
            case "update_focus_tray":
              document.documentElement.dataset.testFocusTray = JSON.stringify(args?.presentation ?? null);
              return;
            case "list_local_attachments":
              return [...attachments.entries()]
                .filter(([key, attachment]) => key.startsWith(`${args?.spaceId}:`) && attachment.taskId === args?.taskId)
                .map(([, attachment]) => attachment);
            case "save_local_attachment": {
              const spaceId = decodeURIComponent(options!.headers!["x-space-id"]);
              const attachment = JSON.parse(decodeURIComponent(options!.headers!["x-attachment"])) as StoredAttachment;
              attachments.set(`${spaceId}:${attachment.id}`, attachment);
              countAttachment(spaceId, attachment.taskId, 1);
              attachmentBytes.set(`${spaceId}:${attachment.id}`, (args as unknown as Uint8Array).slice().buffer);
              return "stored";
            }
            case "read_local_attachment": return attachmentBytes.get(`${args?.spaceId}:${args?.id}`) ?? null;
            case "delete_local_attachment": {
              const removed = attachments.get(`${args?.spaceId}:${args?.id}`);
              if (removed) countAttachment(args!.spaceId!, removed.taskId, -1);
              attachments.delete(`${args?.spaceId}:${args?.id}`);
              attachmentBytes.delete(`${args?.spaceId}:${args?.id}`);
              return;
            }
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
              codex: !codex ? { state: "disconnected" } : codex.kind === "app" ? { state: "app" } : { state: "server", origin: codex.origin },
            };
            case "set_mcp_client":
              if (args?.client === "codex") {
                if (codex?.kind === "server") mcpKeys = mcpKeys.filter(({ name }) => name !== "Codex");
                codex = args.connection ?? null;
                return;
              }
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
            case "plugin:event|listen": {
              const id = ++callbackId;
              if (args?.event === "focus-tray-action") {
                const listener = (event: Event) => callbacks.get(args.handler!)?.({
                  id, event: args.event, payload: (event as CustomEvent).detail,
                });
                window.addEventListener("test:focus-tray-action", listener);
                focusTrayListeners.set(id, listener);
              }
              return id;
            }
            case "plugin:event|unlisten": {
              const listener = focusTrayListeners.get(args?.eventId ?? -1);
              if (listener) window.removeEventListener("test:focus-tray-action", listener);
              focusTrayListeners.delete(args?.eventId ?? -1);
              return;
            }
            default: throw new Error(`Comando inesperado: ${command}`);
          }
        },
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
    });
  }, { initial, simulateServer, lostKey, persist, appVersion });
}

/** Existing interaction scenarios explicitly exercise the Portuguese interface. */
export function newPortugueseWorkspace() {
  const workspace = newWorkspace();
  workspace.preferences.locale = "pt-BR";
  return workspace;
}

/** Abre uma seção dos Ajustes: aba em telas largas, linha da lista no celular. */
/** Páginas que saíram dos Ajustes e abrem pelo menu do nome. */
const ACCOUNT_PAGES = new Set(["Conta", "Perfil", "Projetos arquivados", "Espaços de trabalho"]);

/** Abre Perfil, Projetos arquivados, Conta ou Espaços de trabalho pelo menu do nome: na barra lateral ou, no celular, na aba Navegar. */
export async function openAccountPage(page: Page, name: string) {
  const button = page.locator(".account-btn");
  if (await button.isVisible()) await button.click();
  else {
    await page.locator('.tabbar a[href$="/browse"]').click();
    await page.locator(".account-card").click();
  }
  await page.getByRole("menuitem", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole("heading", { name, level: 1, exact: true })).toBeVisible();
}

export async function openSettingsSection(page: Page, name: string) {
  if (ACCOUNT_PAGES.has(name)) return openAccountPage(page, name);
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
