import {
  snapshotPayloadForWorkspace, touchedFromSnapshotChanges, touchedRecords, type LocalChanges, type TouchedRecords,
} from "@feito/core/product/changeset";
import { handleScopedLocal, type LocalStore, type RevisionCollection } from "@feito/core/product/local-executor";
import {
  buildScopedProduct, buildSqliteHistory, buildSqliteSummary, buildSqliteTaskView, summaryDateWindow, taskViewSpec,
  type SqliteHistoryPayload, type SqliteScopePayload, type SqliteSearchPayload, type SqliteSearchSpec,
  type SqliteSummaryPayload, type SqliteTaskViewPayload, type SqliteTaskViewSpec,
} from "@feito/core/product/local-workspace";
import { handleLocal, newWorkspace, type Workspace } from "./local";
import type { SQLiteChangesCommit, SQLiteSelection } from "@feito/core/product/sqlite-batches";
import { defaultLocale } from "@feito/core/domain/preferences";
import type { ImportPreview, Locale, RestoreOptions, Session, TaskAttachment, TaskAttachments, User } from "@feito/core/types";
import { entityId } from "@feito/core/validation/product";
import {
  isLocalPortability, localPortability, maxImportBytes, type ImportReceipts, type Preview,
} from "@feito/core/portability/local-request";
import { exportLocalWorkspace } from "@feito/core/portability/local";
import { localOffer, sendLocalSpace, type LocalOffer } from "@feito/core/portability/bring";
import { openBackup, type Backup } from "@feito/core/portability/backup";
import { restoreOptions } from "@feito/core/portability/restore-options";
import { ApiError, notFound } from "@feito/core/product/errors";
import { attachmentKind, maxAttachmentsPerTask } from "@feito/core/domain/attachments";
import { createThumbnail } from "@feito/ui/client/thumbnail";
import type { StoredDraft } from "@feito/core/types";
import type { DraftStore } from "@feito/ui/client/task-drafts";
import { withCopy, type AttachmentCopies } from "./attachment-copies";
import {
  attachmentDto, attachmentLimit, localAttachments, maxBytes as maxFileBytes, newAttachment, thumbnailInput,
  type AttachmentFiles, type StoredAttachment,
} from "./attachments";
import { queueEntries } from "@feito/core/product/queue-entries";
import { versionCompatibility, type VersionCompatibility } from "@feito/core/domain/version";
import { version as appVersion } from "../../package.json";
import {
  amendedRecord, canSync, claimOperation, downloadReplica, planQueueUpdate, ReplicaSyncError, synchronizeReplica,
  type Operation, type ReplicaUpdate, type SyncReply,
} from "@feito/core/product/replica";

type Space = "local" | "server";

export type RemoteSpaceMeta = {
  id: string;
  origin: string;
  user: User;
  cursor: number;
  notice: string | null;
  syncPaused: boolean;
  pending: Operation[];
};

/** Metadata kept in the webview: selection, spaces, sync state and queues — never full workspace documents. */
export type SpaceMeta = {
  generation: number;
  epoch: string;
  spaceId: string | null;
  currentServerId: string | null;
  discoverSession: boolean;
  revokeSession: string | null;
  localId: string | null;
  remotes: RemoteSpaceMeta[];
};

export type SpaceWrite =
  | { kind: "init"; localId: string | null; snapshot: unknown | null }
  | { kind: "createLocal"; localId: string; snapshot: unknown }
  | { kind: "deleteLocal" }
  | { kind: "replaceLocal"; snapshot: unknown }
  | { kind: "switchSpace"; spaceId: string; serverId?: string | null }
  | {
    kind: "connectServer";
    id: string;
    origin: string;
    userId: string;
    email: string;
    cursor: number;
    snapshot: unknown | null;
  }
  | { kind: "removeServer"; origin: string }
  | { kind: "setSyncPaused"; origin: string; paused: boolean }
  | { kind: "discardPending"; spaceId: string; operationId: string };

const openFailures = ["key-missing", "vault-unavailable", "unreadable", "newer-version", "storage"] as const;
/** Motivo pelo qual os dados locais não abriram; o código vem do armazenamento nativo. */
export type OpenFailure = (typeof openFailures)[number];

const failureCode = (error: unknown) => (error as { code?: unknown } | null | undefined)?.code;

export function openFailure(error: unknown): OpenFailure {
  const code = failureCode(error);
  return openFailures.find((failure) => failure === code) ?? "storage";
}

/** Motivo pelo qual a chave de recuperação não abriu os dados. */
export function recoveryFailure(error: unknown): OpenFailure | "wrong-code" | "damaged" {
  const code = failureCode(error);
  return code === "wrong-code" || code === "damaged" ? code : openFailure(error);
}

/** Código que abre os dados deste computador quando o cofre do sistema perde a chave. */
export type RecoveryKey = {
  exists(): Promise<boolean>;
  /** Devolve o código, que não fica guardado. O anterior deixa de funcionar. */
  create(): Promise<string>;
  /** Confere o código com os dados e devolve a chave ao cofre. Um código errado não muda nada. */
  open(code: string): Promise<void>;
};

type SyncState = "local" | "login" | "offline" | "syncing" | "current" | "error";

type ServerStatus = { origin: string; email: string; pending: number; syncPaused: boolean; notice?: string };

function serverStatus(server: RemoteSpaceMeta): ServerStatus {
  return {
    origin: server.origin, email: server.user.email, pending: server.pending.length,
    syncPaused: server.syncPaused === true, notice: server.notice ?? undefined,
  };
}

/** Versões do app e do servidor aberto. `server` é nulo quando o servidor não informa a dele. */
export type ServerVersion = { app: string; server: string | null; compatibility: VersionCompatibility };

export type DesktopStatus = {
  ready: boolean;
  active: Space | "none";
  hasLocal: boolean;
  server?: ServerStatus;
  servers: ServerStatus[];
  sync: SyncState;
  /** Última verificação de versão do servidor aberto. */
  version?: ServerVersion;
  error?: string;
  blocked?: string;
  /** Operações enviadas nesta rodada e ainda não confirmadas. */
  sending?: readonly string[];
};

export type DesktopScopeRequest = {
  selection: SQLiteSelection;
  layer?: "working" | "confirmed";
  query:
    | { kind: "scope"; scope: unknown }
    | { kind: "summary"; dates: [string, string, string] }
    | { kind: "taskView"; spec: SqliteTaskViewSpec }
    | { kind: "history"; taskId: string | null }
    | { kind: "search"; spec: SqliteSearchSpec }
    | { kind: "revision"; collection: RevisionCollection; id: string }
    | { kind: "me" }
    | { kind: "preferences" }
    | { kind: "taskComments"; taskId: string }
    | { kind: "commentContext"; taskId: string | null; commentId: string | null }
    | { kind: "focusSessions" };
};

export type DesktopReconcileRequest = {
  selection: SQLiteSelection;
  snapshot?: unknown;
  touched?: TouchedRecords;
  removed: string[];
  cursor: number;
  notice?: string | null;
  email?: string;
};

export type DesktopReplayCommit = {
  selection: SQLiteSelection;
  operationId: string;
  changes?: LocalChanges;
  touched: TouchedRecords;
};

/** Rascunho de tarefa do espaço aberto; só neste computador. `clear` esquece os de um espaço. */
export type DesktopDraftRequest =
  | ({ spaceId: string; epoch: string; context: string } & ({ kind: "read" } | { kind: "remove" } | ({ kind: "write" } & DraftWrite)))
  | { kind: "clear"; spaceId: string };
type DraftWrite = { title: string | null; description: string | null; savedAt: string };

export type Bridge = {
  readMeta(): Promise<SpaceMeta | null>;
  writeSpace(generation: number | null, update: SpaceWrite): Promise<SpaceMeta>;
  readLayer(selection: SQLiteSelection, layer?: "working" | "confirmed"): Promise<Workspace | null>;
  /** O espaço local, qualquer que seja o espaço aberto. */
  readLocalLayer(): Promise<Workspace | null>;
  reset?(): Promise<void>;
  recoveryKey?: RecoveryKey;
  readContext?(selection: SQLiteSelection, kind: "task" | "project", id: string): Promise<Workspace | null>;
  readScope(request: DesktopScopeRequest): Promise<unknown>;
  commitChanges(commit: SQLiteChangesCommit): Promise<number>;
  reconcileReplica(request: DesktopReconcileRequest): Promise<number>;
  applyReplay(commit: DesktopReplayCommit): Promise<number>;
  /** Marca a operação como enviada e devolve a nova geração. */
  markSent(selection: SQLiteSelection, id: string): Promise<number>;
  /** Numa importação, `body` é o texto do arquivo, enviado sem alterações. */
  request(origin: string, method: string, path: string, body?: unknown, upload?: ImportUpload): Promise<SyncReply>;
  uploadAttachment?(origin: string, taskId: string, file: Blob, upload: AttachmentUpload): Promise<SyncReply>;
  readAttachment?(origin: string, id: string): Promise<ServerReply>;
  /** Arquivos guardados neste computador. */
  files?: AttachmentFiles;
  /** Cópias dos anexos dos servidores. */
  copies?: AttachmentCopies;
  /** Grava o documento em Downloads, com os anexos das tarefas dele, e devolve o nome usado. */
  saveBackup?(backup: LocalBackup): Promise<string>;
  /** Rascunhos de tarefas (veja @feito/ui/client/task-drafts). */
  drafts?(request: DesktopDraftRequest): Promise<StoredDraft | null>;
};

/** Corpo em JSON, ou os bytes de um anexo. */
type ServerReply = SyncReply | { status: number; body: ArrayBuffer };
export type AttachmentUpload = { id: string; name: string; contentType: string; durationMs: string | null };

export type LocalBackup = {
  spaceId: string;
  /** Sem extensão. */
  name: string;
  document: string;
  /** A referência usada no documento para cada tarefa. */
  tasks: { [id: string]: string };
};

export type ImportUpload = { operationId: string; previewToken: string | null; restore?: RestoreOptions };

type ErrorBody = { error?: { code?: string; message?: string } } | null;
/** Um proxy pode responder sem o corpo da API. */
const errorOf = async (reply: Response) => (await reply.clone().json().catch(() => null) as ErrorBody)?.error;

/** O limite padrão de uma instalação, usado sem conexão até ela informar o seu. */
const defaultMaxBytes = 50 * 1024 * 1024;
const remoteSpaceId = (origin: string, userId: string) => `remote:${origin}:${userId}`;

const healthPath = "/api/health/live";
const apiPrefix = "/api/v1";
const loginPath = apiPrefix + "/auth/login";
const logoutPath = apiPrefix + "/auth/logout";
const sessionPath = apiPrefix + "/auth/session";
const shareRoute = /^\/projects\/([^/]+)\/share$/;
const attachmentRoute = /^\/(tasks|attachments)\/([^/?]+)(?:\/(attachments|content|thumbnail))?(?:\?download=1)?$/;
const mcpKeysRoute = /^\/mcp-keys(?:\/([^/?]+))?$/;
const storageRoute = /^\/storage(?:\/(?:removal|retention))?(?:\?olderThanDays=\d+)?$/;
const importRoute = /^\/import\/(?:preview|confirm|operations\/[^/?]+|sources\/[^/?]+\/(?:preview|confirm))$/;
const backupRoute = /^\/import\/(preview|confirm)$/;

function desktopOrigin(input: string) {
  const url = new URL(input.trim());
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
    throw new Error("Informe o endereço HTTPS da instalação, sem caminho nem parâmetros.");
  }
  return url.origin;
}

function apiError(status: number, message: string, code = "DESKTOP_ERROR") {
  return Response.json({ error: { code, message } }, { status });
}

function response(reply: ServerReply) {
  if (reply.body instanceof ArrayBuffer) return new Response(reply.body, { status: reply.status });
  return reply.status === 204 ? new Response(null, { status: 204 }) : Response.json(reply.body, { status: reply.status });
}

function errorMessage(reply: SyncReply, fallback: string) {
  const error = (reply.body as { error?: { message?: unknown } } | null)?.error?.message;
  return typeof error === "string" ? error : fallback;
}

/** Motivo para não sincronizar com esta versão do servidor. */
function versionBlock({ app, server, compatibility }: ServerVersion) {
  if (compatibility.status !== "incompatible") return undefined;
  const updateServer = compatibility.update === "server";
  if (server === null) {
    return updateServer
      ? "O servidor usa uma versão do Feito incompatível com este app. Atualize o Feito no servidor para sincronizar."
      : "O servidor usa uma versão do Feito incompatível com este app. Atualize este app para sincronizar.";
  }
  return updateServer
    ? `O servidor usa o Feito ${server}, incompatível com a versão ${app} deste app. Atualize o Feito no servidor para sincronizar.`
    : `O servidor usa o Feito ${server}, incompatível com a versão ${app} deste app. Atualize este app para sincronizar.`;
}

function activeKind(meta: SpaceMeta | undefined): Space | "none" {
  if (!meta?.spaceId) return "none";
  if (meta.spaceId === meta.localId) return "local";
  return meta.remotes.some((r) => r.id === meta.spaceId) ? "server" : "none";
}

function currentServer(meta: SpaceMeta | undefined): RemoteSpaceMeta | undefined {
  if (!meta?.currentServerId) return undefined;
  return meta.remotes.find((r) => r.id === meta.currentServerId);
}

function activeIdentity(meta: SpaceMeta | undefined) {
  const kind = activeKind(meta);
  if (kind === "server") return currentServer(meta)?.origin;
  if (kind === "local") return meta?.localId ?? undefined;
  return undefined;
}

export function createDesktop(
  bridge: Bridge, onRemoteChange: () => void, onWorkspaceSwitch = () => {},
  /** Idioma em que o primeiro espaço local nasce. O primeiro acesso pergunta o idioma logo em seguida. */
  firstLocale: () => Locale = () => defaultLocale,
) {
  let saved: SpaceMeta | undefined;
  let serial: Promise<unknown> = Promise.resolve();
  let syncing: Promise<void> | undefined;
  let signingIn = false;
  let uploading: Promise<void> | undefined;
  // Uma lista de anexos foi mostrada sem o servidor e precisa ser lida de novo quando ele voltar.
  let offlineShown = false;
  const serverLimits = new Map<string, number>();
  let serverVersion: (ServerVersion & { origin: string }) | undefined;
  const remoteRequests = new Set<Promise<Response>>();
  // Prévias e recibos da importação local valem enquanto o app está aberto, como a tela que os usa.
  let localImports: { space?: string; previews: Map<string, Preview>; receipts: ImportReceipts } = { previews: new Map(), receipts: {} };
  let authentication: "unknown" | "valid" | "required" = "unknown";
  const needsAuthentication = () => authentication === "required";
  let status: DesktopStatus = { ready: false, active: "none", hasLocal: false, servers: [], sync: "local" };
  const listeners = new Set<() => void>();

  function publish(sync = status.sync, error?: string, blocked?: string, sending?: readonly string[]) {
    const active = activeKind(saved);
    const current = currentServer(saved);
    const server = current && serverStatus(current);
    const others = (saved?.remotes ?? []).filter((r) => r.id !== current?.id).map(serverStatus);
    status = {
      ready: !!saved,
      active,
      hasLocal: !!saved?.localId,
      server,
      servers: server ? [server, ...others] : others,
      sync: active === "server" ? sync : "local",
      version: active === "server" && serverVersion?.origin === current?.origin ? serverVersion : undefined,
      error,
      blocked,
      sending,
    };
    for (const listener of listeners) listener();
  }

  function locked<T>(run: () => Promise<T>): Promise<T> {
    const next = serial.then(run, run);
    serial = next.catch(() => undefined);
    return next;
  }

  async function init(): Promise<SpaceMeta> {
    if (saved) return saved;
    const existing = await bridge.readMeta();
    if (existing) {
      saved = existing;
    } else {
      const ws = newWorkspace(firstLocale());
      const localId = ws.projects.find((p) => p.isInbox)!.id;
      saved = await bridge.writeSpace(null, { kind: "init", localId, snapshot: snapshotPayloadForWorkspace(ws) });
    }
    publish(activeKind(saved) === "server" ? "syncing" : "local");
    return saved;
  }

  /** Separa dados que não abrem mais e cria um espaço novo. O nativo recusa os que ainda podem abrir. */
  function startOver(): Promise<void> {
    return locked(async () => {
      if (!saved) await bridge.reset?.();
      await init();
    });
  }

  async function writeSpace(update: SpaceWrite): Promise<SpaceMeta> {
    if (!saved) throw new Error("O armazenamento do Feito ainda não foi aberto.");
    saved = await bridge.writeSpace(saved.generation, update);
    return saved;
  }

  function createScopedStore(selection: SQLiteSelection, layer: "working" | "confirmed" = "working"): LocalStore {
    const read = (query: DesktopScopeRequest["query"]) => bridge.readScope({ selection, layer, query });
    return {
      async loadScope(scope, now) {
        const payload = await read({ kind: "scope", scope }) as SqliteScopePayload;
        return buildScopedProduct(payload, scope, now);
      },
      async readSummary(now) {
        const dates = summaryDateWindow(now);
        const payload = await read({ kind: "summary", dates }) as SqliteSummaryPayload;
        return buildSqliteSummary(payload, dates, now);
      },
      async readTaskView(scope, now) {
        const spec = taskViewSpec(scope, now);
        const payload = await read({ kind: "taskView", spec }) as SqliteTaskViewPayload;
        return buildSqliteTaskView(payload, scope, now);
      },
      async readHistory(taskId, now) {
        const payload = await read({ kind: "history", taskId: taskId ?? null }) as SqliteHistoryPayload;
        return buildSqliteHistory(payload, now);
      },
      async readSearch(spec) {
        return await read({ kind: "search", spec }) as SqliteSearchPayload;
      },
      async revisionOf(collection, id) {
        const rev = await read({ kind: "revision", collection, id }) as number | null;
        return typeof rev === "number" ? rev : undefined;
      },
      async me() {
        return await read({ kind: "me" }) as { preferences: Workspace["preferences"]; inboxProjectId: string };
      },
      async preferences() {
        return await read({ kind: "preferences" }) as Workspace["preferences"];
      },
      async readComments(taskId) {
        const parsed = await read({ kind: "taskComments", taskId }) as { exists: number; comments: Workspace["comments"] };
        if (!parsed.exists) throw notFound();
        return parsed.comments;
      },
      async loadCommentContext(target, now) {
        const parsed = await read({
          kind: "commentContext",
          taskId: "taskId" in target ? target.taskId : null,
          commentId: "commentId" in target ? target.commentId : null,
        }) as { task: Workspace["tasks"][number]; project: Workspace["projects"][number]; comment: Workspace["comments"][number] | null; count: number } | null;
        if (!parsed || ("commentId" in target && !parsed.comment)) return undefined;
        return { task: parsed.task, project: parsed.project, comment: parsed.comment ?? undefined, count: parsed.count, now };
      },
      async readFocusSessions() {
        return await read({ kind: "focusSessions" }) as Workspace["focusSessions"];
      },
      async loadFocusContext(sessionId, now) {
        const sessions = await read({ kind: "focusSessions" }) as Workspace["focusSessions"];
        const session = sessionId === null ? undefined : sessions.find(({ id }) => id === sessionId);
        if (sessionId !== null && !session) return undefined;
        const active = sessions.filter((item) => item.data.endedAt === null && item.id !== sessionId);
        return { session, active, now };
      },
      async workspace() {
        throw new Error("Scoped desktop mutations must not load the whole workspace");
      },
    };
  }

  async function hasRecord(
    spaceId: string, layer: "working" | "confirmed", collection: "tasks" | "projects", id: string,
  ): Promise<boolean> {
    if (!saved || saved.spaceId !== spaceId) return false;
    try {
      const rev = await bridge.readScope({
        selection: { spaceId, epoch: saved.epoch, generation: saved.generation },
        layer, query: { kind: "revision", collection, id },
      }) as number | null;
      return typeof rev === "number";
    } catch {
      return false;
    }
  }

  async function replayPendingOps(spaceId: string, pending: readonly Operation[]) {
    for (const operation of pending) {
      if (!saved) break;
      const selection = { spaceId, epoch: saved.epoch, generation: saved.generation };
      const replay = await handleScopedLocal(createScopedStore(selection), {
        ...operation, replay: true, revision: saved.generation,
      });
      const nextGen = await bridge.applyReplay({
        selection,
        operationId: operation.id,
        changes: replay.status < 400 ? replay.changes : undefined,
        touched: replay.status < 400 ? touchedRecords(replay.changes) : {},
      });
      saved = { ...saved, generation: nextGen };
    }
  }

  async function reconcile(update: ReplicaUpdate) {
    let visibleChanged = false;
    await locked(async () => {
      const meta = await init();
      const server = currentServer(meta);
      if (!server) return;
      const { remote, fromCursor, removed, notice } = update;
      if (remote && remote.user.id !== server.user.id) {
        throw new ReplicaSyncError("login", "Entre com a conta vinculada a este espaço.", { identityChanged: true });
      }
      const cursor = remote?.cursor ?? server.cursor;
      let changes = remote?.changes;
      if (remote && fromCursor !== undefined && fromCursor !== server.cursor && (changes || cursor < server.cursor)) {
        if (cursor !== server.cursor) {
          throw new ReplicaSyncError("error", "A cópia local avançou durante a sincronização. Tente novamente.");
        }
        changes = undefined;
      }
      if (cursor === server.cursor && !remote?.workspace && !changes && !removed?.size
        && (!remote || remote.user.email === server.user.email)) return;
      if (!remote?.workspace && !changes && cursor !== server.cursor) {
        throw new Error("O servidor retornou uma cópia incompleta.");
      }

      const snapshot = remote?.workspace ? snapshotPayloadForWorkspace(remote.workspace) : changes;
      const touched = changes ? touchedFromSnapshotChanges(changes) : undefined;
      const removedIds = removed ? [...removed] : [];
      const gen = await bridge.reconcileReplica({
        selection: { spaceId: server.id, epoch: meta.epoch, generation: meta.generation },
        snapshot,
        touched,
        removed: removedIds,
        cursor,
        notice: notice ?? null,
        email: remote && remote.user.email !== server.user.email ? remote.user.email : undefined,
      });
      const drop = new Set(removedIds);
      const remaining = server.pending.filter((op) => !drop.has(op.id));
      saved = {
        ...meta,
        generation: gen,
        remotes: meta.remotes.map((r) => r.id === server.id ? {
          ...r,
          cursor,
          user: remote?.user ?? r.user,
          notice: notice ?? r.notice,
          pending: remaining,
        } : r),
      };
      await replayPendingOps(server.id, remaining);
      visibleChanged = activeKind(saved) === "server";
      publish(status.sync, undefined, undefined, status.sending);
    });
    if (visibleChanged) onRemoteChange();
  }

  /** Marca a próxima operação como enviada antes de ela sair. Uma mudança posterior não entra mais nela. */
  function claim(done: ReadonlySet<string>) {
    return locked(async () => {
      if (!saved || activeKind(saved) !== "server" || signingIn) return undefined;
      const server = currentServer(saved);
      const claimed = server && !server.syncPaused ? claimOperation(server, done) : undefined;
      if (!claimed || !server) return undefined;
      if (claimed.replica !== server) {
        const selection = { spaceId: server.id, epoch: saved.epoch, generation: saved.generation };
        const nextGen = await bridge.markSent(selection, claimed.operation.id);
        saved = {
          ...saved,
          generation: nextGen,
          remotes: saved.remotes.map((r) => r.id === server.id ? claimed.replica : r),
        };
      }
      publish(status.sync, status.error, status.blocked, [...done, claimed.operation.id]);
      return claimed.operation;
    });
  }

  async function checkVersion(origin: string) {
    const reply = await bridge.request(origin, "GET", healthPath);
    if (reply.status !== 200 && reply.status !== 404) {
      throw new Error(errorMessage(reply, "Não foi possível alcançar o servidor."));
    }
    const reported = (reply.body as { version?: unknown } | null)?.version;
    const server = reply.status === 200 && typeof reported === "string" ? reported : null;
    return { origin, app: appVersion, server, compatibility: versionCompatibility(appVersion, server) };
  }

  /** Checks that a Feito answers at the address before the password is asked for. */
  async function probe(origin: string) {
    const reply = await bridge.request(origin, "GET", healthPath).catch(() => {
      throw new Error("Não encontramos um Feito neste endereço. Confira o endereço e a conexão.");
    });
    const body = reply.body as { status?: unknown; version?: unknown } | null;
    if (reply.status !== 200 || body?.status !== "ok") throw new Error("Este endereço responde, mas não parece ser um Feito.");
    return { origin, version: typeof body.version === "string" ? body.version : undefined };
  }

  async function runSync() {
    const meta = await locked(init);
    const server = currentServer(meta);
    if (activeKind(meta) !== "server" || !server || server.syncPaused || signingIn || needsAuthentication()) return;

    publish("syncing");
    try {
      const checked = await checkVersion(server.origin).catch((error: unknown) => {
        if (isOpen(server) && !signingIn) serverVersion = undefined;
        throw new ReplicaSyncError("offline", error instanceof Error ? error.message : "Não foi possível alcançar o servidor.");
      });
      if (!isOpen(server) || currentServer(saved)?.syncPaused || signingIn) return;
      serverVersion = checked;
      const incompatible = versionBlock(checked);
      if (incompatible) throw new ReplicaSyncError("error", incompatible);
      await synchronizeReplica(server, {
        request: (method, path, body) => bridge.request(server.origin, method, path, body),
        reconcile: async (update) => {
          authentication = "valid";
          await reconcile(update);
        },
        claim,
      });
      publish("current");
    } catch (error) {
      if (!(error instanceof ReplicaSyncError)) throw error;
      if (!isOpen(server)) return;
      if (error.state === "login") authentication = "required";
      if (error.identityChanged) await bridge.request(server.origin, "POST", logoutPath).catch(() => undefined);
      publish(error.state, error.message, error.blocked);
    }
  }

  function sync() {
    if (syncing) return syncing;
    if (signingIn || (status.active === "server" && status.server?.syncPaused)) return Promise.resolve();
    syncing = runSync().catch(() => {
      publish("error", "Não foi possível carregar os dados para sincronizar.");
    }).finally(() => {
      syncing = undefined;
      if (authentication !== "valid" || signingIn || status.sync !== "current") return;
      if (status.server?.pending) void sync();
      else void sendPendingUploads();
      if (offlineShown) {
        offlineShown = false;
        onRemoteChange();
      }
    });
    return syncing;
  }

  async function syncForRevision(origin: string, revision: number) {
    // A pull already in flight may have read the previous revision.
    await syncing;
    const server = currentServer(saved);
    if (activeKind(saved) === "server" && server?.origin === origin && server.cursor !== revision) {
      await sync();
    }
  }

  async function setSyncPaused(origin: string, syncPaused: boolean) {
    const resume = await locked(async () => {
      const meta = await init();
      const server = meta.remotes.find((space) => space.origin === origin);
      if (!server || server.syncPaused === syncPaused) return false;
      await writeSpace({ kind: "setSyncPaused", origin, paused: syncPaused });
      publish(status.sync, status.error, status.blocked, status.sending);
      return !syncPaused && activeKind(saved) === "server" && currentServer(saved)?.origin === origin;
    });
    if (resume) {
      void (syncing ?? Promise.resolve()).then(() => {
        if (status.active === "server" && status.server?.origin === origin) void sync();
      });
    }
  }

  async function connect(input: string, email: string, password: string, editingOrigin?: string) {
    let origin: string;
    try {
      origin = desktopOrigin(input);
    } catch {
      throw new Error("Informe o endereço HTTPS da instalação, sem caminho nem parâmetros.");
    }
    if (signingIn) throw new Error("Já há uma conexão em andamento.");
    signingIn = true;
    let offer: LocalOffer | undefined;
    try {
      await syncing;
      await Promise.all(remoteRequests);
      const meta = await locked(init);
      const editing = editingOrigin ? meta.remotes.find((server) => server.origin === editingOrigin) : undefined;
      if (editingOrigin && !editing) throw new Error("Esta conexão não está mais disponível.");
      if (editing && origin !== editing.origin) {
        if (meta.remotes.some((server) => server.origin === origin)) {
          throw new Error("Este endereço já tem uma conexão. Edite a conexão existente.");
        }
      }
      const wasCurrentOrigin = currentServer(meta)?.origin === origin;
      const checked = await checkVersion(origin);
      const incompatible = versionBlock(checked);
      if (incompatible) {
        if (wasCurrentOrigin) {
          serverVersion = checked;
          publish("error", incompatible);
        }
        throw new Error(incompatible);
      }
      const login = await bridge.request(origin, "POST", loginPath, { email: email.trim(), password });
      if (login.status !== 200) throw new Error(errorMessage(login, "Não foi possível entrar no servidor."));

      let workspaceSwitched = false;
      try {
        const identity = login.body as Session | null;
        if (identity?.mustChangePassword) {
          throw new Error("Troque a senha provisória no site e depois entre aqui.");
        }
        const previous = meta.remotes.find((space) => space.origin === origin);
        const pausedSameAccount = previous?.syncPaused && previous.user.id === identity?.user?.id;
        const downloaded = pausedSameAccount
          ? undefined
          : await downloadReplica((method, path, body) => bridge.request(origin, method, path, body));
        const linkedUser = pausedSameAccount ? identity!.user : downloaded!.user;
        const linkedCursor = pausedSameAccount ? previous!.cursor : downloaded!.cursor;

        await locked(async () => {
          const latest = await init();
          const latestEditing = editingOrigin ? latest.remotes.find((space) => space.origin === editingOrigin) : undefined;
          if (editingOrigin && !latestEditing) throw new Error("Esta conexão não está mais disponível.");
          const left = latestEditing && await unsent(latestEditing);
          // The same account at a new address keeps its space, copy and queue: the queue goes to the new address.
          const moved = latestEditing && origin !== latestEditing.origin && latestEditing.user.id === linkedUser.id
            ? latestEditing : undefined;
          const latestPrevious = latest.remotes.find((space) => space.origin === origin);
          const accountChanged = latestPrevious && latestPrevious.user.id !== linkedUser.id;
          if (accountChanged && (!editing || latestPrevious.pending.length || left?.uploads)) {
            if (editing) throw new Error("Sincronize as alterações pendentes antes de trocar a conta.");
            throw new Error("Use a mesma conta que já está vinculada a este endereço.");
          }

          const spaceId = moved?.id ?? remoteSpaceId(origin, linkedUser.id);
          // A new account on a computer whose local space has tasks of its own: offer to bring them along.
          const local = !editing && downloaded && latest.localId ? await bridge.readLocalLayer() : null;
          offer = local && downloaded ? localOffer(local, downloaded.confirmed) : undefined;
          const nextMeta = await writeSpace({
            kind: "connectServer",
            id: spaceId,
            origin,
            userId: linkedUser.id,
            email: linkedUser.email,
            cursor: linkedCursor,
            snapshot: downloaded ? snapshotPayloadForWorkspace(downloaded.confirmed) : null,
          });
          // Replay any pending operations that were kept on the same account.
          const connected = nextMeta.remotes.find((r) => r.id === spaceId);
          if (downloaded && connected?.pending.length) {
            await replayPendingOps(spaceId, connected.pending);
          }
          workspaceSwitched = activeKind(latest) !== "server" || currentServer(latest)?.id !== spaceId || !!accountChanged;
          if (workspaceSwitched) onWorkspaceSwitch();
          authentication = "valid";
          serverVersion = checked;
          publish("syncing");
        });
      } catch (error) {
        await bridge.request(origin, "POST", logoutPath).catch(() => undefined);
        if (wasCurrentOrigin) {
          authentication = "required";
          publish("login");
        }
        throw error;
      }
      if (editingOrigin && editingOrigin !== origin) {
        await bridge.request(editingOrigin, "POST", logoutPath).catch(() => undefined);
      }
      if (!workspaceSwitched) onRemoteChange();
    } finally {
      signingIn = false;
    }
    void sync();
    return offer;
  }

  async function updateConnection(previousOrigin: string, origin: string, email: string, password: string) {
    await connect(origin, email, password, previousOrigin);
  }

  /**
   * Leva o espaço local para a conta aberta, com os anexos. Depois que tudo chega, o espaço local sai deste
   * computador; se um anexo falhar, ele fica, e as tarefas já estão na conta.
   */
  async function bringLocal(accountEmpty: boolean) {
    const meta = await locked(init);
    const server = currentServer(meta);
    if (activeKind(meta) !== "server" || !server || !meta.localId) throw new Error("O espaço de trabalho mudou durante a ação.");
    const localId = meta.localId;
    const local = await bridge.readLocalLayer();
    if (!local) throw new Error("O espaço de trabalho mudou durante a ação.");
    const ids = await sendLocalSpace(local, accountEmpty, (step, body, headers) => requestImport(
      server, "POST", `${apiPrefix}/import/${step}`, { headers, body: new Blob([body], { type: "application/json" }) },
    ));
    for (const [taskId] of local.attachmentCounts) {
      const target = ids.get(taskId);
      if (!target || !bridge.files) continue;
      for (const attachment of await bridge.files.list(localId, taskId)) {
        const contents = await bridge.files.read(localId, attachment.id);
        const reply = contents && await uploadToServer(server, { ...attachment, taskId: target }, new Blob([contents], { type: attachment.contentType }));
        if (!reply?.ok) throw new Error("As tarefas chegaram à conta, mas nem todos os anexos. O espaço local continua neste computador.");
      }
    }
    await deleteLocal();
  }

  async function discardRejected(id: string) {
    await syncing;
    if (status.blocked !== id) return;
    const meta = await locked(init);
    const server = currentServer(meta);
    if (activeKind(meta) !== "server" || !server?.pending.some((operation) => operation.id === id)) return;
    await reconcile({ removed: new Set([id]), notice: "Uma alteração rejeitada foi descartada neste dispositivo." });
    publish(authentication === "required" ? "login" : "syncing");
    void sync();
  }

  async function signOut() {
    if (signingIn) return;
    signingIn = true;
    try {
      await syncing;
      await Promise.all(remoteRequests);
      authentication = "required";
      const meta = await locked(init);
      const server = currentServer(meta);
      // Sair da conta esquece o texto não salvo dela neste computador.
      if (server) await bridge.drafts?.({ kind: "clear", spaceId: server.id }).catch(() => undefined);
      if (server) {
        try {
          await bridge.request(server.origin, "POST", logoutPath);
        } finally {
          publish("login");
        }
      }
    } finally {
      signingIn = false;
    }
  }

  async function openServer(origin: string) {
    if (signingIn) throw new Error("Já há uma conexão em andamento.");
    signingIn = true;
    try {
      await syncing;
      await Promise.all(remoteRequests);
      await locked(async () => {
        const meta = await init();
        const current = currentServer(meta);
        if (activeKind(meta) === "server" && current?.origin === origin) return;
        const target = meta.remotes.find((space) => space.origin === origin);
        if (!target) return;
        await writeSpace({ kind: "switchSpace", spaceId: target.id, serverId: target.id });
        if (current?.origin !== origin) authentication = "unknown";
        onWorkspaceSwitch();
        publish(needsAuthentication() ? "login" : "syncing");
      });
    } finally {
      signingIn = false;
    }
    void sync();
  }

  async function switchSpace(active: Space) {
    if (active === "server") {
      const meta = await locked(init);
      const server = currentServer(meta);
      if (server) await openServer(server.origin);
      return;
    }
    await locked(async () => {
      const meta = await init();
      if (activeKind(meta) === "local" || !meta.localId) return;
      await writeSpace({ kind: "switchSpace", spaceId: meta.localId });
      onWorkspaceSwitch();
      publish();
    });
  }

  async function createLocal(locale: Locale) {
    await locked(async () => {
      const meta = await init();
      if (meta.localId) return;
      const ws = newWorkspace(locale);
      const localId = ws.projects.find((p) => p.isInbox)!.id;
      await writeSpace({ kind: "createLocal", localId, snapshot: snapshotPayloadForWorkspace(ws) });
      onWorkspaceSwitch();
      publish();
    });
  }

  async function deleteLocal() {
    await locked(async () => {
      const meta = await init();
      if (!meta.localId) return;
      const wasActive = activeKind(meta) === "local";
      await writeSpace({ kind: "deleteLocal" });
      if (wasActive) {
        onWorkspaceSwitch();
        publish();
      } else {
        publish(status.sync, status.error, status.blocked, status.sending);
      }
    });
  }

  /** Ação que depende do servidor e não entra na fila. Confere a conta da sessão antes de enviar. */
  async function requestRemote(server: RemoteSpaceMeta, loginMessage: string, send: () => Promise<ServerReply>) {
    const spaceChanged = () => activeKind(saved) !== "server" || currentServer(saved)?.origin !== server.origin;
    const changed = () => apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");
    const loginRequired = () => {
      authentication = "required";
      publish("login", loginMessage);
      return apiError(401, loginMessage);
    };
    if (signingIn) return apiError(409, "Aguarde a conexão com o servidor.");
    if (needsAuthentication()) return loginRequired();
    try {
      const session = await bridge.request(server.origin, "GET", sessionPath);
      if (spaceChanged()) return changed();
      if (session.status === 401) return loginRequired();
      if (session.status !== 200) return response(session);
      const identity = session.body as Session | null;
      if (identity?.user?.id !== server.user.id || identity.mustChangePassword) return loginRequired();
      if (signingIn || needsAuthentication()) return apiError(409, "A conexão com o servidor mudou. Tente de novo.");
      const reply = await send();
      if (spaceChanged()) return changed();
      if (reply.status === 401 || (reply.body as { error?: { code?: string } } | null)?.error?.code === "PASSWORD_CHANGE_REQUIRED") {
        return loginRequired();
      }
      return response(reply);
    } catch {
      return apiError(503, "Sem conexão com o servidor. Tente de novo.", "NETWORK_ERROR");
    }
  }

  async function trackRemote(request: Promise<Response>) {
    remoteRequests.add(request);
    try {
      return await request;
    } finally {
      remoteRequests.delete(request);
    }
  }

  async function requestImport(server: RemoteSpaceMeta, method: string, input: string, init: RequestInit) {
    if (server.syncPaused) return apiError(409, "Retome a sincronização para importar nesta conta.", "SYNC_PAUSED");
    if (server.pending.length) return apiError(409, "Sincronize as alterações pendentes antes de importar.", "SYNC_PENDING");
    let send = () => bridge.request(server.origin, method, input);
    if (method === "POST") {
      const headers = new Headers(init.headers);
      const operationId = entityId.safeParse(headers.get("X-Operation-Id"));
      if (!operationId.success || !(init.body instanceof Blob) || init.body.size > maxImportBytes) {
        return apiError(422, "Escolha um arquivo de até 32 MB para importar.");
      }
      const text = await init.body.text();
      const upload: ImportUpload = {
        operationId: operationId.data, previewToken: headers.get("X-Preview-Token"),
        restore: input.endsWith("/import/confirm") ? restoreOptions(headers) : undefined,
      };
      send = () => bridge.request(server.origin, method, input, text, upload);
    }
    const reply = await trackRemote(requestRemote(server, "Entre novamente no servidor para importar nesta conta.", send));
    if (reply.ok && !input.endsWith("/preview")) {
      await syncing;
      await sync();
    }
    return reply;
  }

  const attachmentLogin = "Entre novamente no servidor para usar os anexos desta conta.";
  const unreachable = async (reply: Response) => reply.status === 401
    || (reply.status === 503 && (await errorOf(reply))?.code === "NETWORK_ERROR");
  const isOpen = (server: RemoteSpaceMeta) => activeKind(saved) === "server" && currentServer(saved)?.origin === server.origin;
  const workspaceChanged = () => apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");

  function uploadToServer(server: RemoteSpaceMeta, { id, taskId, name, contentType, durationMs }: StoredAttachment, file: Blob) {
    return requestRemote(server, attachmentLogin, async () => {
      if (!bridge.uploadAttachment) throw new Error("Anexos indisponíveis.");
      return bridge.uploadAttachment(server.origin, taskId, file, {
        id, name: encodeURIComponent(name), contentType, durationMs: durationMs === null ? null : String(durationMs),
      });
    });
  }

  async function listAttachments(server: RemoteSpaceMeta, taskId: string, path: string) {
    const { copies } = bridge;
    const spaceId = server.id;
    const reply = await requestRemote(server, attachmentLogin, () => bridge.request(server.origin, "GET", path));
    if (!copies) return reply;
    if (reply.ok) {
      const page = await reply.json() as TaskAttachments;
      serverLimits.set(server.origin, page.maxBytes);
      const known = await copies.run("reconcile", { spaceId, taskId, attachments: page.attachments });
      return Response.json({ ...page, attachments: known.map(withCopy) });
    }
    const offline = await unreachable(reply);
    // A tarefa criada aqui pode ter anexos antes de chegar ao servidor.
    const unsent = (await errorOf(reply))?.code === "NOT_FOUND"
      && await hasRecord(spaceId, "working", "tasks", taskId);
    if (!offline && !unsent) return reply;
    const known = await copies.run("list", { spaceId, taskId });
    if (!isOpen(server)) return workspaceChanged();
    if (offline) offlineShown = true;
    return Response.json({
      attachments: known.map(withCopy), maxBytes: serverLimits.get(server.origin) ?? defaultMaxBytes, maxPerTask: maxAttachmentsPerTask,
      ...(offline && { offline }),
    } satisfies TaskAttachments);
  }

  async function readServerAttachment(server: RemoteSpaceMeta, id: string) {
    const { copies } = bridge;
    const spaceId = server.id;
    const copy = await copies?.read(spaceId, id).catch(() => null);
    if (copy) return isOpen(server) ? new Response(copy) : workspaceChanged();
    const reply = await requestRemote(server, attachmentLogin, async () => {
      if (!bridge.readAttachment) throw new Error("Anexos indisponíveis.");
      return bridge.readAttachment(server.origin, id);
    });
    if (!reply.ok || !copies) return reply;
    const bytes = await reply.arrayBuffer();
    void keepCopy(spaceId, id, bytes);
    return new Response(bytes);
  }

  /** Guarda o que acabou de ser baixado. Sem espaço no disco, o anexo abre do mesmo jeito. */
  async function keepCopy(spaceId: string, id: string, bytes: ArrayBuffer) {
    try {
      const { copies } = bridge;
      const listed = await copies?.run("find", { spaceId, id });
      if (listed) await copies?.save(spaceId, listed.attachment, new Blob([bytes]), false);
    } catch {
      // A próxima abertura baixa de novo.
    }
  }

  async function addServerAttachment(server: RemoteSpaceMeta, taskId: string, init: RequestInit) {
    const { copies } = bridge;
    const spaceId = server.id;
    const { attachment, file } = newAttachment(taskId, init, serverLimits.get(server.origin) ?? maxFileBytes);
    const confirmed = async () => !isOpen(server) || await hasRecord(spaceId, "confirmed", "tasks", taskId);
    for (let attempt = 0; attempt < 2 && !(await confirmed()); attempt++) {
      await syncing;
      if (!(await confirmed())) await sync();
    }
    if (await confirmed()) {
      const reply = await uploadToServer(server, attachment, file);
      if (reply.ok && copies) {
        const created = await reply.clone().json() as TaskAttachment;
        void copies.save(spaceId, created, file, false).catch(() => undefined);
      }
      if (!copies || !await unreachable(reply)) return reply;
    } else if (!copies) {
      return apiError(409, "Sincronize a tarefa com o servidor para anexar arquivos.", "SYNC_PENDING");
    }
    if (!isOpen(server)) return workspaceChanged();
    if (!(await hasRecord(spaceId, "working", "tasks", taskId))) throw notFound();
    const limit = serverLimits.get(server.origin) ?? defaultMaxBytes;
    if (file.size > limit) throw new ApiError(413, "ATTACHMENT_TOO_LARGE", "O arquivo excede o tamanho permitido.", { maxBytes: limit });
    const known = await copies.run("list", { spaceId, taskId });
    if (known.length >= maxAttachmentsPerTask && !known.some((copy) => copy.attachment.id === attachment.id)) throw attachmentLimit();
    const waiting = attachmentDto(attachment);
    if (!await copies.save(spaceId, waiting, file, true)) throw notFound();
    return Response.json(withCopy({ attachment: waiting, stored: true, pending: true, error: null }), { status: 201 });
  }

  const sendThumbnail = (server: RemoteSpaceMeta, id: string, thumbnail: string) => requestRemote(server, attachmentLogin, () =>
    bridge.request(server.origin, "PUT", `${apiPrefix}/attachments/${id}/thumbnail`, { thumbnail }));

  async function setServerThumbnail(server: RemoteSpaceMeta, id: string, init: RequestInit) {
    const { copies } = bridge;
    const spaceId = server.id;
    const { thumbnail } = thumbnailInput(init);
    const keep = () => copies?.run("setThumbnail", { spaceId, id, thumbnail });
    if ((await copies?.run("find", { spaceId, id }))?.pending) {
      const copy = await keep();
      if (copy) return Response.json(withCopy(copy));
    }
    const reply = await sendThumbnail(server, id, thumbnail);
    if (reply.ok) await keep();
    return reply;
  }

  async function removeServerAttachment(server: RemoteSpaceMeta, id: string, path: string) {
    const { copies } = bridge;
    const spaceId = server.id;
    if (await copies?.run("discardPending", { spaceId, id })) return new Response(null, { status: 204 });
    const reply = await requestRemote(server, attachmentLogin, () => bridge.request(server.origin, "DELETE", path));
    if (reply.ok || reply.status === 404) await copies?.run("remove", { spaceId, id });
    return reply;
  }

  async function requestAttachment(server: RemoteSpaceMeta, method: string, kind: string, id: string, action: string | undefined, init: RequestInit) {
    const path = `${apiPrefix}/${kind}/${id}${action ? `/${action}` : ""}`;
    if (method === "GET") return action === "content" ? readServerAttachment(server, id) : listAttachments(server, id, path);
    if (method === "POST" && kind === "tasks") return addServerAttachment(server, id, init);
    if (method === "PUT" && action === "thumbnail") return setServerThumbnail(server, id, init);
    if (method === "DELETE" && kind === "attachments") return removeServerAttachment(server, id, path);
    throw notFound();
  }

  async function runPendingUploads() {
    const server = currentServer(saved);
    const { copies } = bridge;
    if (!copies || !server || !isOpen(server)) return;
    const spaceId = server.id;
    const ready = () => isOpen(server) && !currentServer(saved)?.syncPaused && !signingIn && !needsAuthentication()
      && serverVersion?.origin === server.origin && serverVersion.compatibility.status !== "incompatible";
    let changed = false;
    for (const { attachment, error } of await copies.run("pending", { spaceId })) {
      if (!ready()) break;
      if (error !== null || !(await hasRecord(spaceId, "confirmed", "tasks", attachment.taskId))) continue;
      const bytes = await copies.read(spaceId, attachment.id);
      if (!bytes || !ready()) continue;
      const reply = await uploadToServer(server, attachment, new Blob([bytes], { type: attachment.contentType }));
      if (reply.status === 401 || reply.status === 408 || reply.status === 429 || reply.status >= 500 || !isOpen(server)) break;
      const failure = reply.ok ? undefined : await errorOf(reply);
      if (failure?.code && ["DESKTOP_ERROR", "WORKSPACE_CHANGED", "UPLOAD_INTERRUPTED"].includes(failure.code)) break;
      const kept = await copies.run("settle", {
        spaceId, id: attachment.id, error: reply.ok ? null : failure?.message ?? "O servidor recusou o anexo.",
      });
      if (reply.ok && kept) {
        const thumbnail = (await copies.run("find", { spaceId, id: attachment.id }))?.attachment.thumbnail;
        if (thumbnail) await sendThumbnail(server, attachment.id, thumbnail);
      }
      if (reply.ok && !kept) {
        await requestRemote(server, attachmentLogin, () =>
          bridge.request(server.origin, "DELETE", `${apiPrefix}/attachments/${attachment.id}`));
      }
      changed = true;
    }
    if (changed && isOpen(server)) onRemoteChange();
  }

  function sendPendingUploads() {
    uploading ??= runPendingUploads().catch(() => undefined).finally(() => { uploading = undefined; });
    return uploading;
  }

  async function unsent(server: RemoteSpaceMeta) {
    const uploads = await bridge.copies?.run("pending", { spaceId: server.id }) ?? [];
    return { changes: server.pending.length, uploads: uploads.length };
  }

  /** A fila de uma conta deste computador, aberta ou não. */
  async function queue(origin: string) {
    return locked(async () => {
      const meta = await init();
      const server = meta.remotes.find((space) => space.origin === origin);
      if (!server || !server.pending.length) return [];
      const sel = { spaceId: server.id, epoch: meta.epoch, generation: meta.generation };
      // Temporarily read confirmed/working layers if this space is active; otherwise return basic entries.
      if (meta.spaceId === server.id) {
        const [confirmed, working] = await Promise.all([
          bridge.readLayer(sel, "confirmed"), bridge.readLayer(sel, "working"),
        ]);
        if (confirmed && working) return queueEntries({ ...server, notice: server.notice ?? undefined, confirmed, working });
      }
      const empty = {
        preferences: { timezone: "UTC", theme: "system" as const },
        projects: [], sections: [], tasks: [], labels: [], taskLabels: [], occurrences: [], comments: [], focusSessions: [],
        attachmentCounts: [],
      };
      return queueEntries({ ...server, notice: server.notice ?? undefined, confirmed: empty, working: empty });
    });
  }

  async function unsentItems(origin: string) {
    const meta = await locked(init);
    const server = meta.remotes.find((space) => space.origin === origin);
    return server ? unsent(server) : { changes: 0, uploads: 0 };
  }

  async function sendUnsent(origin: string) {
    await openServer(origin);
    await setSyncPaused(origin, false);
    let left = await unsentItems(origin);
    for (let attempt = 0; attempt < 5 && (left.changes || left.uploads); attempt++) {
      await syncing;
      await sync();
      await sendPendingUploads();
      const next = await unsentItems(origin);
      if (next.changes >= left.changes && next.uploads >= left.uploads && attempt) return next;
      left = next;
    }
    return left;
  }

  async function removeServer(origin: string) {
    if (signingIn) throw new Error("Já há uma conexão em andamento.");
    signingIn = true;
    try {
      await syncing;
      await uploading;
      await Promise.all(remoteRequests);
      await locked(async () => {
        const meta = await init();
        if (!meta.remotes.some((space) => space.origin === origin)) return;
        const current = currentServer(meta)?.origin === origin;
        const wasOpen = current && activeKind(meta) === "server";
        await writeSpace({ kind: "removeServer", origin });
        if (current) authentication = "unknown";
        if (wasOpen) {
          onWorkspaceSwitch();
          publish();
        } else {
          publish(status.sync, status.error, status.blocked, status.sending);
        }
      });
      await bridge.request(origin, "POST", logoutPath).catch(() => undefined);
    } finally {
      signingIn = false;
    }
  }

  async function attachmentUsage() {
    const meta = await locked(init);
    const usage = await bridge.copies?.run("usage", {});
    return usage && {
      limit: usage.limit, free: usage.free, local: usage.local,
      servers: new Map(meta.remotes.map((server) => {
        const space = usage.spaces.find(({ spaceId }) => spaceId === server.id);
        return [server.origin, { bytes: space?.bytes ?? 0, pending: space?.pending ?? 0, keep: space?.keep ?? true }] as const;
      })),
    };
  }

  async function withServerCopies(origin: string, run: (copies: AttachmentCopies, spaceId: string) => Promise<unknown>) {
    const meta = await locked(init);
    const server = meta.remotes.find((space) => space.origin === origin);
    if (server && bridge.copies) await run(bridge.copies, server.id);
  }

  const attachments = {
    usage: attachmentUsage,
    setLimit: async (bytes: number) => { await bridge.copies?.run("setLimit", { bytes }); },
    setKeep: (origin: string, keep: boolean) => withServerCopies(origin, (copies, spaceId) => copies.run("setKeep", { spaceId, keep })),
    clear: (origin: string) => withServerCopies(origin, (copies, spaceId) => copies.run("clear", { spaceId })),
  };

  async function saveBackup() {
    const meta = await locked(init);
    if (!bridge.saveBackup || !meta.localId) return undefined;
    const local = await bridge.readLayer({ spaceId: meta.localId, epoch: meta.epoch, generation: meta.generation }, "working");
    if (!local) return undefined;
    const { document, referenceDate, taskIds } = exportLocalWorkspace(local);
    return bridge.saveBackup({
      spaceId: meta.localId, name: `feito-dados-${referenceDate}`, document: JSON.stringify(document), tasks: Object.fromEntries(taskIds),
    });
  }

  async function restoreAttachments({ attachments }: Backup, spaceId: string, ids: Map<string, string>) {
    for (const { file, taskId, ...attachment } of attachments) {
      const id = crypto.randomUUID();
      const contents = await file();
      const result = await bridge.files?.save(spaceId, { ...attachment, id, taskId: ids.get(taskId)!, thumbnail: null }, contents);
      if (result !== "stored") throw new Error("O anexo não foi guardado.");
      const thumbnail = attachmentKind(attachment.contentType) === "image" ? await createThumbnail(contents) : null;
      if (thumbnail) await bridge.files?.setThumbnail(spaceId, id, thumbnail);
    }
  }

  /** Arquivos das tarefas que uma restauração substituiu. Uma falha deixa só arquivos sem tarefa. */
  async function removeAttachments(spaceId: string, previous: Workspace) {
    const files = bridge.files;
    if (!files) return;
    for (const [taskId] of previous.attachmentCounts) {
      try {
        for (const attachment of await files.list(spaceId, taskId)) await files.remove(spaceId, attachment.id);
      } catch {
        // As tarefas já saíram do espaço; os arquivos restantes não aparecem em lugar nenhum.
      }
    }
  }

  async function fetch(input: string, initRequest: RequestInit) {
    const method = initRequest.method ?? "GET";
    if (!input.startsWith(apiPrefix + "/")) return apiError(404, "Rota do Feito indisponível.");
    const path = input.slice(apiPrefix.length);
    const share = shareRoute.exec(path);
    const taskChanges = new Headers(initRequest.headers).get("X-Feito-Task-Changes") === "1";
    const startedIn = activeIdentity(saved);
    let body: unknown;
    try {
      body = typeof initRequest.body === "string" ? JSON.parse(initRequest.body) : initRequest.body;
    } catch {
      return apiError(400, "Envie um corpo JSON válido.");
    }
    const read = method === "GET" || (method === "POST" && path === "/search");
    try {
      if (share) {
        const projectId = entityId.safeParse(share[1]);
        if (!projectId.success || body !== undefined || !["GET", "PUT", "DELETE"].includes(method)) {
          return apiError(400, "Requisição de compartilhamento inválida.");
        }
        const meta = await locked(init);
        if (startedIn !== undefined && startedIn !== activeIdentity(meta)) {
          return apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");
        }
        const server = activeKind(meta) === "server" ? currentServer(meta) : undefined;
        if (!server) return apiError(422, "Conecte-se a um servidor para compartilhar este projeto.");
        if (!(await hasRecord(server.id, "confirmed", "projects", projectId.data))) {
          return apiError(409, "Sincronize o projeto com o servidor para compartilhar.");
        }
        return await trackRemote(requestRemote(server, "Entre novamente no servidor para compartilhar este projeto.",
          () => bridge.request(server.origin, method, input)));
      }
      const attachment = attachmentRoute.exec(path);
      const isAttachment = attachment && (attachment[1] === "tasks" ? attachment[3] === "attachments" : attachment[3] !== "attachments");
      if (isAttachment) {
        const id = entityId.safeParse(attachment[2]);
        if (!id.success) return apiError(404, "Recurso não encontrado.", "NOT_FOUND");
        const meta = await locked(init);
        if (startedIn !== undefined && startedIn !== activeIdentity(meta)) {
          return apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");
        }
        const server = activeKind(meta) === "server" ? currentServer(meta) : undefined;
        if (server) {
          return await requestAttachment(server, method, attachment[1], id.data, attachment[3], initRequest);
        }
        if (activeKind(meta) !== "local" || !meta.localId) {
          return apiError(404, "Abra ou crie um espaço de trabalho.", "WORKSPACE_REQUIRED");
        }
        if (!bridge.files) return apiError(503, "O armazenamento de anexos está indisponível.", "ATTACHMENTS_UNAVAILABLE");
        const local = await bridge.readLayer({ spaceId: meta.localId, epoch: meta.epoch, generation: meta.generation }, "working");
        if (!local) return apiError(404, "Abra ou crie um espaço de trabalho.", "WORKSPACE_REQUIRED");
        const space = meta.localId;
        const reply = await localAttachments(bridge.files, space, local, {
          method, kind: attachment[1], id: id.data, action: attachment[3], init: initRequest,
        });
        return activeIdentity(saved) === space ? reply
          : apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");
      }
      const mcpKeys = mcpKeysRoute.exec(path);
      if (mcpKeys) {
        if (mcpKeys[1] && !entityId.safeParse(mcpKeys[1]).success) return apiError(404, "Recurso não encontrado.", "NOT_FOUND");
        const meta = await locked(init);
        if (startedIn !== undefined && startedIn !== activeIdentity(meta)) {
          return apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");
        }
        const server = activeKind(meta) === "server" ? currentServer(meta) : undefined;
        if (!server) return apiError(422, "Conecte-se a um servidor para usar esta opção.");
        return await trackRemote(requestRemote(server, "Entre novamente no servidor para usar esta opção.",
          () => bridge.request(server.origin, method, input, body)));
      }
      if (storageRoute.test(path)) {
        const meta = await locked(init);
        if (startedIn !== undefined && startedIn !== activeIdentity(meta)) {
          return apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");
        }
        const server = activeKind(meta) === "server" ? currentServer(meta) : undefined;
        if (!server) return apiError(422, "Conecte-se a um servidor para usar esta opção.");
        const reply = await trackRemote(requestRemote(server, "Entre novamente no servidor para usar esta opção.",
          () => bridge.request(server.origin, method, input, body)));
        // The removal changes attachment counts, which arrive with the next pull.
        if (reply.ok && method === "POST") void sync();
        return reply;
      }
      if (importRoute.test(path)) {
        const meta = await locked(init);
        if (startedIn !== undefined && startedIn !== activeIdentity(meta)) {
          return apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");
        }
        const server = activeKind(meta) === "server" ? currentServer(meta) : undefined;
        if (server) return await requestImport(server, method, input, initRequest);
      }
      return await locked(async () => {
        const meta = await init();
        if (startedIn !== undefined && startedIn !== activeIdentity(meta)) {
          return apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");
        }
        const kind = activeKind(meta);
        if (kind === "none" || !meta.spaceId) {
          return apiError(404, "Abra ou crie um espaço de trabalho.", "WORKSPACE_REQUIRED");
        }
        const server = kind === "server" ? currentServer(meta) : undefined;
        const selection: SQLiteSelection = { spaceId: meta.spaceId, epoch: meta.epoch, generation: meta.generation };

        if (isLocalPortability(path.split("?")[0], !server)) {
          const workspace = await bridge.readLayer(selection, "working");
          if (!workspace) return apiError(404, "Abra ou crie um espaço de trabalho.", "WORKSPACE_REQUIRED");
          const space = activeIdentity(meta);
          if (localImports.space !== space) localImports = { space, previews: new Map(), receipts: {} };
          const backup = !server && backupRoute.test(path) && initRequest.body instanceof Blob
            ? await openBackup(initRequest.body, maxFileBytes) : null;
          const reply = await localPortability({
            method, path, init: backup ? { ...initRequest, body: backup.document } : initRequest, workspace,
            imports: server ? undefined : localImports.receipts,
            previews: localImports.previews,
            commit: async (run) => {
              const { value: result, next } = await run({ workspace, imports: localImports.receipts, revision: meta.generation + 1 });
              if (next) {
                await writeSpace({ kind: "replaceLocal", snapshot: snapshotPayloadForWorkspace(next.workspace) });
                if (backup?.attachments.length && next.restored) {
                  try {
                    await restoreAttachments(backup, space!, next.restored.taskIds);
                  } catch (error) {
                    await writeSpace({ kind: "replaceLocal", snapshot: snapshotPayloadForWorkspace(workspace) });
                    if (error instanceof ApiError) throw error;
                    throw new ApiError(507, "ATTACHMENTS_NOT_RESTORED", "Não foi possível guardar os anexos do backup. Nada foi restaurado. Confira o espaço livre no disco e tente de novo.");
                  }
                }
                if (next.restored?.replaced) await removeAttachments(space!, workspace);
                localImports.receipts = next.imports ?? {};
                publish(status.sync, status.error, status.blocked, status.sending);
              }
              return result;
            },
          });
          if (!backup?.attachments.length || !path.endsWith("/preview")) return reply;
          return Response.json({
            ...await reply.json() as ImportPreview,
            attachments: { count: backup.attachments.length, size: backup.attachments.reduce((total, { size }) => total + size, 0) },
          } satisfies ImportPreview);
        }

        if (server && !read && !canSync(method, path)) {
          return apiError(422, "Esta ação ainda não está disponível no espaço sincronizado.");
        }

        if (!read) {
          const authoredAt = new Date().toISOString();
          const req = { id: crypto.randomUUID(), method, path, body };
          const amends = server ? amendedRecord(server.pending, { ...req, authoredAt }) : undefined;
          const scopedResult = await handleScopedLocal(createScopedStore(selection), {
            method, path, body, taskChanges, authoredAt, revision: meta.generation, amends,
          });
          if (scopedResult.status < 400) {
            const queueUpdate = server ? planQueueUpdate(server.pending, { ...req, authoredAt }, scopedResult) : undefined;
            const touched = server ? touchedRecords(scopedResult.changes) : undefined;
            const persisted = await bridge.commitChanges({ selection, changes: scopedResult.changes, queue: queueUpdate, touched });
            if (server && queueUpdate) {
              let pending = server.pending;
              if (queueUpdate.kind === "append") pending = [...pending, queueUpdate.operation];
              else if (queueUpdate.kind === "amend") pending = pending.map((op) => op.id === queueUpdate.operation.id ? queueUpdate.operation : op);
              else pending = pending.filter((op) => op.id !== queueUpdate.operationId);
              saved = {
                ...meta,
                generation: persisted,
                remotes: meta.remotes.map((r) => r.id === server.id ? { ...r, pending } : r),
              };
            } else {
              saved = { ...meta, generation: persisted };
            }
            publish(status.sync, status.error, status.blocked, status.sending);
            if (server && authentication !== "required") void sync();
          }
          return response(scopedResult);
        }

        // Scoped reads for task detail and project page (dedicated context SQL).
        if (bridge.readContext && method === "GET") {
          const scope = /^\/(tasks|projects)\/([^/?]+)(?:\?|$)/.exec(path);
          const id = scope && entityId.safeParse(scope[2]).data;
          if (scope && id) {
            const context = await bridge.readContext(selection, scope[1] === "tasks" ? "task" : "project", id);
            return context ? response(await handleLocal(context, { method, path }))
              : apiError(404, "Recurso não encontrado.", "NOT_FOUND");
          }
        }

        // All other reads (navigation, projects, labels, agenda, history, focus, comments, search, /me)
        // execute directly by scope against SQLite without loading the whole workspace.
        const result = await handleScopedLocal(createScopedStore(selection), {
          method, path, body, revision: meta.generation,
          session: server ? { user: server.user, mustChangePassword: false } : undefined,
        });
        return response(result);
      });
    } catch (error) {
      if (error instanceof ApiError) {
        return Response.json({ error: { code: error.code, message: error.message, details: error.details } }, { status: error.status });
      }
      return apiError(503, "Não foi possível abrir ou gravar os dados neste computador.");
    }
  }

  /** Rascunhos presos ao espaço aberto: uma troca no meio do caminho não grava no espaço seguinte. */
  const drafts: DraftStore = {
    read: async (context) => {
      const meta = saved;
      return meta?.spaceId && bridge.drafts
        ? await bridge.drafts({ kind: "read", spaceId: meta.spaceId, epoch: meta.epoch, context }) : null;
    },
    write: async (context, draft) => {
      const meta = saved;
      if (!meta?.spaceId || !bridge.drafts) return;
      await bridge.drafts({
        kind: "write", spaceId: meta.spaceId, epoch: meta.epoch, context,
        title: draft.title ?? null, description: draft.description ?? null, savedAt: draft.savedAt,
      });
    },
    remove: async (context) => {
      const meta = saved;
      if (meta?.spaceId && bridge.drafts) await bridge.drafts({ kind: "remove", spaceId: meta.spaceId, epoch: meta.epoch, context });
    },
  };

  return {
    drafts,
    fetch, sync, syncForRevision, setSyncPaused, probe, connect, updateConnection, signOut, removeServer, unsentItems, sendUnsent,
    attachments, saveBackup, switchSpace, openServer, createLocal, deleteLocal, bringLocal, discardRejected, queue,
    initialize: () => locked(init).then(() => undefined),
    startOver,
    recoveryKey: bridge.recoveryKey,
    getStatus: () => status,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
