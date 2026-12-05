import { starterWorkspace } from "@feito/core/product/starter";
import {
  applyChangeset, snapshotPayloadForWorkspace, touchedFromSnapshotChanges, touchedRecords, type LocalChanges, type TouchedRecords,
} from "@feito/core/product/changeset";
import { handleScopedLocal, type LocalStore, type RevisionCollection } from "@feito/core/product/local-executor";
import { buildScopedProduct, type SqliteScopePayload } from "@feito/core/product/local-workspace";
import { handleLocal, type Workspace } from "./local";
import type { SQLiteChangesCommit, SQLiteSelection, SQLiteTitleEdit } from "@feito/core/product/sqlite-batches";
import { defaultLocale } from "@feito/core/domain/preferences";
import type { ImportPreview, Locale, Session, TaskAttachment, TaskAttachments } from "@feito/core/types";
import { entityId } from "@feito/core/validation/product";
import {
  isLocalPortability, localPortability, maxImportBytes, type ImportReceipts, type Preview,
} from "@feito/core/portability/local-request";
import { localDestinationIsEmpty } from "@feito/core/portability/local";
import { openBackup, type Backup } from "@feito/core/portability/backup";
import { exportLocalWorkspace } from "@feito/core/portability/local";
import { ApiError, notFound } from "@feito/core/product/errors";
import { attachmentKind, maxAttachmentsPerTask } from "@feito/core/domain/attachments";
import { createThumbnail } from "@feito/ui/client/thumbnail";
import { withCopy, type AttachmentCopies } from "./attachment-copies";
import {
  attachmentDto, attachmentLimit, localAttachments, maxBytes as maxFileBytes, newAttachment, thumbnailInput,
  type AttachmentFiles, type StoredAttachment,
} from "./attachments";

import { queueEntries } from "@feito/core/product/queue-entries";
import {
  amendedRecord, canSync, claimOperation, downloadReplica, planQueueUpdate, queuedOperation, queueOperation, reconcileReplica,
  ReplicaSyncError, synchronizeReplica, type Replica, type ReplicaUpdate, type SyncReply,
} from "@feito/core/product/replica";

type Connected = Replica & { origin: string; syncPaused?: boolean };

type Space = "local" | "server";
type Document = {
  version: 1;
  active: Space | "none";
  local?: Workspace;
  server?: Connected;
  previousServers?: Connected[];
};
function workspaceIdentity(value: Document) {
  if (value.active === "server") return value.server?.origin;
  if (value.active === "local") return value.local?.projects.find((project) => project.isInbox)?.id;
}
type Record = { generation: number; value: Document };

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

function serverStatus(server: Connected): ServerStatus {
  return {
    origin: server.origin, email: server.user.email, pending: server.pending.length,
    syncPaused: server.syncPaused === true, notice: server.notice,
  };
}

export type DesktopStatus = {
  ready: boolean;
  active: Space | "none";
  hasLocal: boolean;
  server?: ServerStatus;
  servers: ServerStatus[];
  sync: SyncState;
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

export type Bridge = {
  read(): Promise<Record | null>;
  write(generation: number | null, value: Document): Promise<Record>;
  reset?(): Promise<void>;
  recoveryKey?: RecoveryKey;
  readContext?(selection: SQLiteSelection, kind: "task" | "project", id: string): Promise<Workspace | null>;
  readScope?(request: DesktopScopeRequest): Promise<unknown>;
  commitChanges?(commit: SQLiteChangesCommit): Promise<number>;
  reconcileReplica?(request: DesktopReconcileRequest): Promise<number>;
  applyReplay?(commit: DesktopReplayCommit): Promise<number>;
  writeTitle?(edit: SQLiteTitleEdit): Promise<number>;
  /** Marca a operação como enviada e devolve a nova geração. */
  markSent?(selection: SQLiteSelection, id: string): Promise<number>;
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

export type ImportUpload = { operationId: string; previewToken: string | null };

type ErrorBody = { error?: { code?: string; message?: string } } | null;
/** Um proxy pode responder sem o corpo da API. */
const errorOf = async (reply: Response) => (await reply.clone().json().catch(() => null) as ErrorBody)?.error;

/** O limite padrão de uma instalação, usado sem conexão até ela informar o seu. */
const defaultMaxBytes = 50 * 1024 * 1024;
const remoteSpaceId = (server: Connected) => `remote:${server.origin}:${server.user.id}`;

const apiPrefix = "/api/v1";
const loginPath = apiPrefix + "/auth/login";
const logoutPath = apiPrefix + "/auth/logout";
const sessionPath = apiPrefix + "/auth/session";
const shareRoute = /^\/projects\/([^/]+)\/share$/;
const attachmentRoute = /^\/(tasks|attachments)\/([^/?]+)(?:\/(attachments|content|thumbnail))?(?:\?download=1)?$/;
const mcpKeysRoute = /^\/mcp-keys(?:\/([^/?]+))?$/;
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

export function createDesktop(
  bridge: Bridge, onRemoteChange: () => void, onWorkspaceSwitch = () => {},
  /** Idioma do primeiro espaço local. Sem ele, o app abre sem espaço, e a criação pergunta o idioma. */
  firstLocale: () => Locale | undefined = () => defaultLocale,
) {
  let saved: Record | undefined;
  let serial: Promise<unknown> = Promise.resolve();
  let syncing: Promise<void> | undefined;
  let signingIn = false;
  let uploading: Promise<void> | undefined;
  // Uma lista de anexos foi mostrada sem o servidor e precisa ser lida de novo quando ele voltar.
  let offlineShown = false;
  const serverLimits = new Map<string, number>();
  const remoteRequests = new Set<Promise<Response>>();
  // Prévias e recibos da importação local valem enquanto o app está aberto, como a tela que os usa.
  let localImports: { space?: string; previews: Map<string, Preview>; receipts: ImportReceipts } = { previews: new Map(), receipts: {} };
  let authentication: "unknown" | "valid" | "required" = "unknown";
  const needsAuthentication = () => authentication === "required";
  let status: DesktopStatus = { ready: false, active: "none", hasLocal: false, servers: [], sync: "local" };
  const listeners = new Set<() => void>();

  function publish(sync = status.sync, error?: string, blocked?: string, sending?: readonly string[]) {
    const data = saved?.value;
    const active = data?.active ?? "none";
    const server = data?.server && serverStatus(data.server);
    const previous = data?.previousServers?.map(serverStatus) ?? [];
    status = {
      ready: !!data,
      active,
      hasLocal: !!data?.local,
      server,
      servers: server ? [server, ...previous] : previous,
      sync: active === "server" ? sync : "local",
      error,
      blocked,
      sending,
    };
    listeners.forEach((listener) => listener());
  }

  function locked<T>(run: () => Promise<T>): Promise<T> {
    const next = serial.then(run);
    serial = next.catch(() => undefined);
    return next;
  }

  async function init() {
    if (saved) return saved;
    const existing = await bridge.read();
    if (existing && existing.value.version !== 1) {
      throw Object.assign(new Error("Os dados locais foram gravados por outra versão do Feito."), { code: "newer-version" });
    }
    const locale = firstLocale();
    saved = existing ?? await bridge.write(null, locale
      ? { version: 1, active: "local", local: starterWorkspace(locale) } : { version: 1, active: "none" });
    publish(saved.value.active === "server" ? "syncing" : "local");
    return saved;
  }

  /** Separa dados que não abrem mais e cria um espaço novo. O nativo recusa os que ainda podem abrir. */
  function startOver(): Promise<void> {
    return locked(async () => {
      if (!saved) await bridge.reset?.();
      await init();
    });
  }

  async function commit(value: Document) {
    if (!saved) throw new Error("O armazenamento do Feito ainda não foi aberto.");
    saved = await bridge.write(saved.generation, value);
  }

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

  function createScopedStore(selection: SQLiteSelection, layer: "working" | "confirmed" = "working"): LocalStore {
    const read = (query: DesktopScopeRequest["query"]) => bridge.readScope!({ selection, layer, query });
    return {
      async loadScope(scope, now) {
        const payload = await read({ kind: "scope", scope }) as SqliteScopePayload;
        return buildScopedProduct(payload, scope, now);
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

  async function reconcile(update: ReplicaUpdate) {
    let visibleChanged = false;
    await locked(async () => {
      const { value, generation } = await init();
      const server = value.server;
      if (!server) return;
      const next = await reconcileReplica(server, update);
      if (next === server) return;
      if (bridge.reconcileReplica && bridge.readScope && bridge.applyReplay) {
        const spaceId = remoteSpaceId(server);
        const snapshot = update.remote?.workspace
          ? snapshotPayloadForWorkspace(update.remote.workspace)
          : update.remote?.changes;
        const touched = update.remote?.changes ? touchedFromSnapshotChanges(update.remote.changes) : undefined;
        let gen = await bridge.reconcileReplica({
          selection: { spaceId, epoch: "", generation },
          snapshot,
          touched,
          removed: update.removed ? [...update.removed] : [],
          cursor: next.cursor,
          notice: update.notice ?? null,
          email: update.remote && update.remote.user.email !== server.user.email ? update.remote.user.email : undefined,
        });
        for (const operation of next.pending) {
          const selection = { spaceId, epoch: "", generation: gen };
          const replay = await handleScopedLocal(createScopedStore(selection), {
            ...operation, replay: true, revision: gen,
          });
          gen = await bridge.applyReplay({
            selection,
            operationId: operation.id,
            changes: replay.status < 400 ? replay.changes : undefined,
            touched: replay.status < 400 ? touchedRecords(replay.changes) : {},
          });
        }
        saved = { value: { ...value, server: { ...next, origin: server.origin } }, generation: gen };
      } else {
        await commit({ ...value, server: { ...next, origin: server.origin } });
      }
      visibleChanged = value.active === "server";
      publish(status.sync, undefined, undefined, status.sending);
    });
    if (visibleChanged) onRemoteChange();
  }

  /** Marca a próxima operação como enviada antes de ela sair. Uma mudança posterior não entra mais nela. */
  function claim(done: ReadonlySet<string>) {
    return locked(async () => {
      if (!saved || saved.value.active !== "server" || signingIn) return undefined;
      const { value, generation } = saved;
      const { server } = value;
      const claimed = server && !server.syncPaused ? claimOperation(server, done) : undefined;
      if (!claimed) return undefined;
      if (claimed.replica !== server) {
        const next = { ...value, server: claimed.replica };
        if (bridge.markSent) {
          const selection = { spaceId: remoteSpaceId(claimed.replica), epoch: "", generation };
          saved = { value: next, generation: await bridge.markSent(selection, claimed.operation.id) };
        } else await commit(next);
      }
      publish(status.sync, status.error, status.blocked, [...done, claimed.operation.id]);
      return claimed.operation;
    });
  }

  async function runSync() {
    const current = await locked(init);
    const server = current.value.server;
    if (current.value.active !== "server" || !server || server.syncPaused || signingIn || needsAuthentication()) return;

    publish("syncing");
    try {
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
    const value = saved?.value;
    if (value?.active === "server" && value.server?.origin === origin && value.server.cursor !== revision) {
      await sync();
    }
  }

  async function setSyncPaused(origin: string, syncPaused: boolean) {
    const resume = await locked(async () => {
      const { value } = await init();
      const server = [value.server, ...(value.previousServers ?? [])].find((space) => space?.origin === origin);
      if (!server || (server.syncPaused === true) === syncPaused) return false;
      const next = { ...server, syncPaused: syncPaused || undefined };
      await commit(server === value.server
        ? { ...value, server: next }
        : { ...value, previousServers: value.previousServers?.map((space) => space === server ? next : space) });
      publish(status.sync, status.error, status.blocked, status.sending);
      return !syncPaused && value.active === "server" && server === value.server;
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
    try {
      await syncing;
      await Promise.all(remoteRequests);
      const { value } = await locked(init);
      const editing = editingOrigin ? [value.server, ...(value.previousServers ?? [])]
        .find((server) => server?.origin === editingOrigin) : undefined;
      if (editingOrigin && !editing) throw new Error("Esta conexão não está mais disponível.");
      if (editing && origin !== editing.origin) {
        const left = await unsent(editing);
        if (left.changes || left.uploads) throw new Error("Sincronize as alterações pendentes antes de trocar o endereço do servidor.");
        if ([value.server, ...(value.previousServers ?? [])].some((server) => server?.origin === origin)) {
          throw new Error("Este endereço já tem uma conexão. Edite a conexão existente.");
        }
      }
      const wasCurrentOrigin = value.server?.origin === origin;
      const login = await bridge.request(origin, "POST", loginPath, { email: email.trim(), password });
      if (login.status !== 200) throw new Error(errorMessage(login, "Não foi possível entrar no servidor."));

      let workspaceSwitched = false;
      try {
        const identity = login.body as Session | null;
        if (identity?.mustChangePassword) {
          throw new Error("Troque a senha provisória no site e depois entre aqui.");
        }
        const previous = [value.server, ...(value.previousServers ?? [])].find((space) => space?.origin === origin);
        const linked = previous?.syncPaused && previous.user.id === identity?.user?.id
          ? { ...previous, user: identity.user }
          : await downloadReplica((method, path, body) => bridge.request(origin, method, path, body));

        await locked(async () => {
          const { value: latest } = await init();
          const servers = latest.previousServers ?? [];
          const latestEditing = editingOrigin ? [latest.server, ...servers].find((space) => space?.origin === editingOrigin) : undefined;
          if (editingOrigin && !latestEditing) throw new Error("Esta conexão não está mais disponível.");
          const left = latestEditing && await unsent(latestEditing);
          if (left && origin !== editingOrigin && (left.changes || left.uploads)) {
            throw new Error("Sincronize as alterações pendentes antes de trocar o endereço do servidor.");
          }
          const previous = latest.server?.origin === origin
            ? latest.server : servers.find((space) => space.origin === origin);
          const accountChanged = previous && previous.user.id !== linked.user.id;
          if (accountChanged && (!editing || previous.pending.length || left?.uploads)) {
            if (editing) throw new Error("Sincronize as alterações pendentes antes de trocar a conta.");
            throw new Error("Use a mesma conta que já está vinculada a este endereço.");
          }

          const replica = previous && !accountChanged
            ? await reconcileReplica(previous, { remote: { user: linked.user, cursor: linked.cursor, workspace: linked.confirmed } })
            : linked;
          const server = { ...replica, origin };
          const previousServers = servers.filter((space) => space.origin !== origin && space.origin !== editingOrigin);
          if (latest.server && latest.server.origin !== origin && latest.server.origin !== editingOrigin) previousServers.push(latest.server);

          await commit({ ...latest, active: "server", server, previousServers });
          workspaceSwitched = latest.active !== "server" || latest.server?.origin !== origin || !!accountChanged;
          if (workspaceSwitched) onWorkspaceSwitch();
          authentication = "valid";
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
  }

  async function updateConnection(previousOrigin: string, origin: string, email: string, password: string) {
    await connect(origin, email, password, previousOrigin);
  }

  async function discardRejected(id: string) {
    await syncing;
    if (status.blocked !== id) return;
    const current = await locked(init);
    const server = current.value.server;
    if (current.value.active !== "server" || !server?.pending.some((operation) => operation.id === id)) return;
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
      const { value } = await locked(init);
      if (value.server) {
        try {
          await bridge.request(value.server.origin, "POST", logoutPath);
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
        const { value } = await init();
        const current = value.server;
        if (value.active === "server" && current?.origin === origin) return;
        const previous = value.previousServers ?? [];
        const server = current?.origin === origin ? current : previous.find((space) => space.origin === origin);
        if (!server) return;
        const previousServers = previous.filter((space) => space.origin !== origin);
        if (current && current.origin !== origin) previousServers.push(current);
        await commit({ ...value, active: "server", server, previousServers });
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
      const { value } = await locked(init);
      if (value.server) await openServer(value.server.origin);
      return;
    }
    await locked(async () => {
      const { value } = await init();
      if (value.active === "local" || !value.local) return;
      await commit({ ...value, active: "local" });
      onWorkspaceSwitch();
      publish();
    });
  }

  async function createLocal(locale?: Locale) {
    await locked(async () => {
      const { value } = await init();
      if (value.local) return;
      await commit({ ...value, active: "local", local: starterWorkspace(locale) });
      onWorkspaceSwitch();
      publish();
    });
  }

  async function deleteLocal() {
    await locked(async () => {
      const { value } = await init();
      if (!value.local) return;
      const wasActive = value.active === "local";
      await commit({ ...value, active: wasActive ? "none" : value.active, local: undefined });
      if (wasActive) {
        onWorkspaceSwitch();
        publish();
      } else {
        publish(status.sync, status.error, status.blocked, status.sending);
      }
    });
  }

  /** Ação que depende do servidor e não entra na fila. Confere a conta da sessão antes de enviar. */
  async function requestRemote(server: Connected, loginMessage: string, send: () => Promise<ServerReply>) {
    const spaceChanged = () => saved?.value.active !== "server" || saved.value.server?.origin !== server.origin;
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

  async function requestImport(server: Connected, method: string, input: string, init: RequestInit) {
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
      const upload = { operationId: operationId.data, previewToken: headers.get("X-Preview-Token") };
      send = () => bridge.request(server.origin, method, input, text, upload);
    }
    const reply = await trackRemote(requestRemote(server, "Entre novamente no servidor para importar nesta conta.", send));
    if (reply.ok && !input.endsWith("/preview")) {
      // Uma leitura em andamento pode ter começado antes da importação.
      await syncing;
      await sync();
    }
    return reply;
  }

  const attachmentLogin = "Entre novamente no servidor para usar os anexos desta conta.";
  const unreachable = async (reply: Response) => reply.status === 401
    || (reply.status === 503 && (await errorOf(reply))?.code === "NETWORK_ERROR");
  const isOpen = (server: Connected) => saved?.value.active === "server" && saved.value.server?.origin === server.origin;
  const workspaceChanged = () => apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");

  function uploadToServer(server: Connected, { id, taskId, name, contentType, durationMs }: StoredAttachment, file: Blob) {
    return requestRemote(server, attachmentLogin, async () => {
      if (!bridge.uploadAttachment) throw new Error("Anexos indisponíveis.");
      return bridge.uploadAttachment(server.origin, taskId, file, {
        id, name: encodeURIComponent(name), contentType, durationMs: durationMs === null ? null : String(durationMs),
      });
    });
  }

  async function listAttachments(server: Connected, taskId: string, path: string) {
    const { copies } = bridge;
    const spaceId = remoteSpaceId(server);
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
      && !!saved?.value.server?.working.tasks.some((task) => task.id === taskId);
    if (!offline && !unsent) return reply;
    const known = await copies.run("list", { spaceId, taskId });
    if (!isOpen(server)) return workspaceChanged();
    if (offline) offlineShown = true;
    return Response.json({
      attachments: known.map(withCopy), maxBytes: serverLimits.get(server.origin) ?? defaultMaxBytes, maxPerTask: maxAttachmentsPerTask,
      ...(offline && { offline }),
    } satisfies TaskAttachments);
  }

  async function readServerAttachment(server: Connected, id: string) {
    const { copies } = bridge;
    const spaceId = remoteSpaceId(server);
    // Uma cópia que não abre não impede baixar o arquivo.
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

  async function addServerAttachment(server: Connected, taskId: string, init: RequestInit) {
    const { copies } = bridge;
    const spaceId = remoteSpaceId(server);
    const { attachment, file } = newAttachment(taskId, init, serverLimits.get(server.origin) ?? maxFileBytes);
    const confirmed = () => !isOpen(server) || !!saved?.value.server?.confirmed.tasks.some((task) => task.id === taskId);
    for (let attempt = 0; attempt < 2 && !confirmed(); attempt++) {
      // A sincronização em andamento pode ter começado antes da criação da tarefa.
      await syncing;
      if (!confirmed()) await sync();
    }
    if (confirmed()) {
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
    if (!saved?.value.server?.working.tasks.some((task) => task.id === taskId)) throw notFound();
    const limit = serverLimits.get(server.origin) ?? defaultMaxBytes;
    if (file.size > limit) throw new ApiError(413, "ATTACHMENT_TOO_LARGE", "O arquivo excede o tamanho permitido.", { maxBytes: limit });
    const known = await copies.run("list", { spaceId, taskId });
    if (known.length >= maxAttachmentsPerTask && !known.some((copy) => copy.attachment.id === attachment.id)) throw attachmentLimit();
    const waiting = attachmentDto(attachment);
    if (!await copies.save(spaceId, waiting, file, true)) throw notFound();
    return Response.json(withCopy({ attachment: waiting, stored: true, pending: true, error: null }), { status: 201 });
  }

  const sendThumbnail = (server: Connected, id: string, thumbnail: string) => requestRemote(server, attachmentLogin, () =>
    bridge.request(server.origin, "PUT", `${apiPrefix}/attachments/${id}/thumbnail`, { thumbnail }));

  /** O anexo que ainda não foi enviado guarda a miniatura aqui e a envia depois do arquivo. */
  async function setServerThumbnail(server: Connected, id: string, init: RequestInit) {
    const { copies } = bridge;
    const spaceId = remoteSpaceId(server);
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

  async function removeServerAttachment(server: Connected, id: string, path: string) {
    const { copies } = bridge;
    const spaceId = remoteSpaceId(server);
    if (await copies?.run("discardPending", { spaceId, id })) return new Response(null, { status: 204 });
    const reply = await requestRemote(server, attachmentLogin, () => bridge.request(server.origin, "DELETE", path));
    if (reply.ok || reply.status === 404) await copies?.run("remove", { spaceId, id });
    return reply;
  }

  /** Anexos da conta: o servidor tem os originais. A transferência pode ser longa e não impede trocar de espaço. */
  async function requestAttachment(server: Connected, method: string, kind: string, id: string, action: string | undefined, init: RequestInit) {
    const path = `${apiPrefix}/${kind}/${id}${action ? `/${action}` : ""}`;
    if (method === "GET") return action === "content" ? readServerAttachment(server, id) : listAttachments(server, id, path);
    if (method === "POST" && kind === "tasks") return addServerAttachment(server, id, init);
    if (method === "PUT" && action === "thumbnail") return setServerThumbnail(server, id, init);
    if (method === "DELETE" && kind === "attachments") return removeServerAttachment(server, id, path);
    throw notFound();
  }

  /** Envia, um por vez, os anexos guardados enquanto o servidor não respondia. */
  async function runPendingUploads() {
    const server = saved?.value.server;
    const { copies } = bridge;
    if (!copies || !server || !isOpen(server)) return;
    const spaceId = remoteSpaceId(server);
    const ready = () => isOpen(server) && !saved?.value.server?.syncPaused && !signingIn && !needsAuthentication();
    let changed = false;
    for (const { attachment, error } of await copies.run("pending", { spaceId })) {
      if (!ready()) break;
      if (error !== null || !saved?.value.server?.confirmed.tasks.some((task) => task.id === attachment.taskId)) continue;
      const bytes = await copies.read(spaceId, attachment.id);
      if (!bytes) continue;
      const reply = await uploadToServer(server, attachment, new Blob([bytes], { type: attachment.contentType }));
      // O que pode se resolver sozinho continua na fila.
      if (reply.status === 401 || reply.status === 408 || reply.status === 429 || reply.status >= 500 || !isOpen(server)) break;
      const failure = reply.ok ? undefined : await errorOf(reply);
      // A conexão ou o espaço mudou antes do envio, ou o arquivo não chegou inteiro.
      if (failure?.code && ["DESKTOP_ERROR", "WORKSPACE_CHANGED", "UPLOAD_INTERRUPTED"].includes(failure.code)) break;
      const kept = await copies.run("settle", {
        spaceId, id: attachment.id, error: reply.ok ? null : failure?.message ?? "O servidor recusou o anexo.",
      });
      if (reply.ok && kept) {
        // Sem a miniatura no servidor, abrir a foto a envia de novo.
        const thumbnail = (await copies.run("find", { spaceId, id: attachment.id }))?.attachment.thumbnail;
        if (thumbnail) await sendThumbnail(server, attachment.id, thumbnail);
      }
      // Excluído aqui enquanto o envio terminava.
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

  /** O que esta conta ainda não enviou. */
  async function unsent(server: Connected) {
    const uploads = await bridge.copies?.run("pending", { spaceId: remoteSpaceId(server) }) ?? [];
    return { changes: server.pending.length, uploads: uploads.length };
  }

  const findServer = (value: Document, origin: string) =>
    [value.server, ...(value.previousServers ?? [])].find((space) => space?.origin === origin);

  /** A fila de uma conta deste computador, aberta ou não. */
  async function queue(origin: string) {
    const server = findServer((await locked(init)).value, origin);
    return server ? queueEntries(server) : [];
  }

  async function unsentItems(origin: string) {
    const server = findServer((await locked(init)).value, origin);
    return server ? unsent(server) : { changes: 0, uploads: 0 };
  }

  /** Abre a conta e envia as mudanças e os anexos que faltam. Devolve o que não foi enviado. */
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

  /** Apaga deste computador as tarefas, a fila e as cópias da conta. Nada muda no servidor. */
  async function removeServer(origin: string) {
    if (signingIn) throw new Error("Já há uma conexão em andamento.");
    signingIn = true;
    try {
      await syncing;
      await uploading;
      await Promise.all(remoteRequests);
      await locked(async () => {
        const { value } = await init();
        if (!findServer(value, origin)) return;
        const current = value.server?.origin === origin;
        const wasOpen = current && value.active === "server";
        await commit({
          ...value, active: !wasOpen ? value.active : value.local ? "local" : "none",
          server: current ? undefined : value.server,
          previousServers: value.previousServers?.filter((space) => space.origin !== origin),
        });
        if (current) authentication = "unknown";
        if (wasOpen) {
          onWorkspaceSwitch();
          publish();
        } else {
          publish(status.sync, status.error, status.blocked, status.sending);
        }
      });
      // A sessão local é apagada mesmo quando o servidor não responde.
      await bridge.request(origin, "POST", logoutPath).catch(() => undefined);
    } finally {
      signingIn = false;
    }
  }

  async function attachmentUsage() {
    const { value } = await locked(init);
    const usage = await bridge.copies?.run("usage", {});
    return usage && {
      limit: usage.limit, free: usage.free, local: usage.local,
      servers: new Map([value.server, ...(value.previousServers ?? [])].flatMap((server) => {
        if (!server) return [];
        const space = usage.spaces.find(({ spaceId }) => spaceId === remoteSpaceId(server));
        return [[server.origin, { bytes: space?.bytes ?? 0, pending: space?.pending ?? 0, keep: space?.keep ?? true }] as const];
      })),
    };
  }

  async function withServerCopies(origin: string, run: (copies: AttachmentCopies, spaceId: string) => Promise<unknown>) {
    const server = findServer((await locked(init)).value, origin);
    if (server && bridge.copies) await run(bridge.copies, remoteSpaceId(server));
  }

  const attachments = {
    usage: attachmentUsage,
    setLimit: async (bytes: number) => { await bridge.copies?.run("setLimit", { bytes }); },
    setKeep: (origin: string, keep: boolean) => withServerCopies(origin, (copies, spaceId) => copies.run("setKeep", { spaceId, keep })),
    clear: (origin: string) => withServerCopies(origin, (copies, spaceId) => copies.run("clear", { spaceId })),
  };

  async function saveBackup() {
    const { value } = await locked(init);
    const spaceId = value.local?.projects.find((project) => project.isInbox)?.id;
    if (!bridge.saveBackup || !value.local || !spaceId) return undefined;
    const { document, referenceDate, taskIds } = exportLocalWorkspace(value.local);
    return bridge.saveBackup({
      spaceId, name: `feito-dados-${referenceDate}`, document: JSON.stringify(document), tasks: Object.fromEntries(taskIds),
    });
  }

  /** Guarda os anexos nas tarefas recém-restauradas, um por vez. */
  async function restoreAttachments({ tasks, attachments }: Backup, spaceId: string, restored: Workspace) {
    const ids = new Map(tasks.map(({ id }, index) => [id, restored.tasks[index].id]));
    for (const { file, taskId, ...attachment } of attachments) {
      const id = crypto.randomUUID();
      const contents = await file();
      const saved = await bridge.files?.save(spaceId, { ...attachment, id, taskId: ids.get(taskId)!, thumbnail: null }, contents);
      if (saved !== "stored") throw new Error("O anexo não foi guardado.");
      // O backup não leva miniaturas.
      const thumbnail = attachmentKind(attachment.contentType) === "image" ? await createThumbnail(contents) : null;
      if (thumbnail) await bridge.files?.setThumbnail(spaceId, id, thumbnail);
    }
  }

  async function fetch(input: string, initRequest: RequestInit) {
    const method = initRequest.method ?? "GET";
    if (!input.startsWith(apiPrefix + "/")) return apiError(404, "Rota do Feito indisponível.");
    const path = input.slice(apiPrefix.length);
    const share = shareRoute.exec(path);
    const taskChanges = new Headers(initRequest.headers).get("X-Feito-Task-Changes") === "1";
    const startedIn = saved && workspaceIdentity(saved.value);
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
        const initialized = await locked(init);
        const { value } = saved ?? initialized;
        if (startedIn !== undefined && startedIn !== workspaceIdentity(value)) {
          return apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");
        }
        if (value.active !== "server" || !value.server) {
          return apiError(422, "Conecte-se a um servidor para compartilhar este projeto.");
        }
        const { server } = value;
        if (!server.confirmed.projects.some((project) => project.id === projectId.data && !project.isInbox)) {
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
        const initialized = await locked(init);
        const { value } = saved ?? initialized;
        if (startedIn !== undefined && startedIn !== workspaceIdentity(value)) {
          return apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");
        }
        if (value.active === "server" && value.server) {
          return await requestAttachment(value.server, method, attachment[1], id.data, attachment[3], initRequest);
        }
        const space = workspaceIdentity(value);
        if (!value.local || !space) return apiError(404, "Abra ou crie um espaço de trabalho.", "WORKSPACE_REQUIRED");
        if (!bridge.files) return apiError(503, "O armazenamento de anexos está indisponível.", "ATTACHMENTS_UNAVAILABLE");
        // Gravar um arquivo grande pode demorar e não impede mudar as tarefas.
        const reply = await localAttachments(bridge.files, space, value.local, {
          method, kind: attachment[1], id: id.data, action: attachment[3], init: initRequest,
        });
        return saved && workspaceIdentity(saved.value) === space ? reply
          : apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");
      }
      const mcpKeys = mcpKeysRoute.exec(path);
      if (mcpKeys) {
        if (mcpKeys[1] && !entityId.safeParse(mcpKeys[1]).success) return apiError(404, "Recurso não encontrado.", "NOT_FOUND");
        const initialized = await locked(init);
        const { value } = saved ?? initialized;
        if (startedIn !== undefined && startedIn !== workspaceIdentity(value)) {
          return apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");
        }
        const server = value.active === "server" ? value.server : undefined;
        if (!server) return apiError(422, "Conecte-se a um servidor para usar esta opção.");
        return await trackRemote(requestRemote(server, "Entre novamente no servidor para usar esta opção.",
          () => bridge.request(server.origin, method, input, body)));
      }
      if (importRoute.test(path)) {
        const initialized = await locked(init);
        const { value } = saved ?? initialized;
        if (startedIn !== undefined && startedIn !== workspaceIdentity(value)) {
          return apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");
        }
        if (value.active === "server" && value.server) return await requestImport(value.server, method, input, initRequest);
      }
      return await locked(async () => {
        const { value, generation } = await init();
        if (startedIn !== undefined && startedIn !== workspaceIdentity(value)) {
          return apiError(409, "O espaço de trabalho mudou durante a ação.", "WORKSPACE_CHANGED");
        }
        const server = value.active === "server" ? value.server : undefined;
        const workspace = server?.working ?? (value.active === "local" ? value.local : undefined);
        if (!workspace) return apiError(404, "Abra ou crie um espaço de trabalho.", "WORKSPACE_REQUIRED");
        if (isLocalPortability(path.split("?")[0], !server)) {
          const space = workspaceIdentity(value);
          if (localImports.space !== space) localImports = { space, previews: new Map(), receipts: {} };
          const backup = !server && backupRoute.test(path) && initRequest.body instanceof Blob
            ? await openBackup(initRequest.body, maxFileBytes) : null;
          // Um espaço que conta como vazio pode ter só as tarefas iniciais, que são poucas.
          const hasAttachments = !server && backupRoute.test(path) && !!bridge.files && localDestinationIsEmpty(workspace)
            && (await Promise.all(workspace.tasks.map((task) => bridge.files!.list(space!, task.id)))).some((files) => files.length);
          const reply = await localPortability({
            method, path, init: backup ? { ...initRequest, body: backup.document } : initRequest, workspace,
            imports: server ? undefined : localImports.receipts,
            previews: localImports.previews,
            hasAttachments,
            commit: async (run) => {
              const { value: result, next } = await run({ workspace, imports: localImports.receipts, revision: generation + 1 });
              if (next) {
                await commit({ ...value, local: next.workspace });
                if (backup?.attachments.length) {
                  try {
                    await restoreAttachments(backup, space!, next.workspace);
                  } catch (error) {
                    // Sem todos os anexos, o espaço volta a ficar vazio. Os já guardados saem com as tarefas.
                    await commit(value);
                    if (error instanceof ApiError) throw error;
                    throw new ApiError(507, "ATTACHMENTS_NOT_RESTORED", "Não foi possível guardar os anexos do backup. Nada foi restaurado. Confira o espaço livre no disco e tente de novo.");
                  }
                }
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
        const spaceId = server ? remoteSpaceId(server) : workspaceIdentity(value);
        if (bridge.readContext && method === "GET" && spaceId) {
          const scope = /^\/(tasks|projects)\/([^/?]+)(?:\?|$)/.exec(path);
          const id = scope && entityId.safeParse(scope[2]).data;
          if (scope && id) {
            const context = await bridge.readContext(
              { spaceId, epoch: "", generation }, scope[1] === "tasks" ? "task" : "project", id,
            );
            return context ? response(await handleLocal(context, { method, path }))
              : apiError(404, "Recurso não encontrado.", "NOT_FOUND");
          }
        }
        const authoredAt = read ? undefined : new Date().toISOString();
        const request = { id: crypto.randomUUID(), method, path, body };
        const amends = server && authoredAt ? amendedRecord(server.pending, { ...request, authoredAt }) : undefined;
        if (!read && authoredAt && bridge.readScope && bridge.commitChanges && spaceId) {
          const selection = { spaceId, epoch: "", generation };
          const scopedResult = await handleScopedLocal(createScopedStore(selection), {
            method, path, body, taskChanges, authoredAt, revision: generation, amends,
          });
          if (scopedResult.status < 400) {
            const queue = server ? planQueueUpdate(server.pending, { ...request, authoredAt }, scopedResult) : undefined;
            const touched = server ? touchedRecords(scopedResult.changes) : undefined;
            const persisted = await bridge.commitChanges({ selection, changes: scopedResult.changes, queue, touched });
            const nextWorkspace = applyLocalChanges(workspace, scopedResult.changes);
            const next = server
              ? {
                ...value,
                server: {
                  ...queueOperation(server, { ...request, authoredAt }, { ...scopedResult, workspace: nextWorkspace }),
                  origin: server.origin,
                },
              }
              : { ...value, local: nextWorkspace };
            saved = { value: next, generation: persisted };
            publish(status.sync, status.error, status.blocked, status.sending);
            if (server && authentication !== "required") void sync();
          }
          return response(scopedResult);
        }
        const result = await handleLocal(workspace, { method, path, body, taskChanges, authoredAt, revision: generation, amends });
        if (result.status < 400 && !read) {
          const replica = server && authoredAt ? queueOperation(server, { ...request, authoredAt }, result) : undefined;
          const next = replica && server
            ? { ...value, server: { ...replica, origin: server.origin } }
            : { ...value, local: result.workspace };
          const taskSegment = method === "PATCH" && /^\/tasks\/([^/]+)$/.exec(path)?.[1];
          const taskId = taskSegment && entityId.safeParse(taskSegment).data;
          const fields = body && typeof body === "object" ? body as { title?: unknown; revision?: unknown } : undefined;
          if (bridge.writeTitle && taskId && fields && Object.keys(fields).length === 2
            && typeof fields.title === "string" && typeof fields.revision === "number") {
            const task = result.workspace.tasks.find(({ id }) => id === taskId);
            if (!spaceId || !task) throw new Error("Espaço ou tarefa mudou durante a ação.");
            const persisted = await bridge.writeTitle({
              selection: { spaceId, epoch: "", generation }, taskId, revision: fields.revision,
              title: task.data.title, amend: amends ? true : undefined,
              operation: server && authoredAt ? queuedOperation(server.pending, { ...request, authoredAt }, result) : undefined,
            });
            saved = { value: next, generation: persisted };
          } else {
            await commit(next);
          }
          publish(status.sync, status.error, status.blocked, status.sending);
          if (server && authentication !== "required") void sync();
        }
        if (path === "/me" && server && result.status === 200) {
          return response({ status: 200, body: { ...(result.body as object), user: server.user } });
        }
        return response(result);
      });
    } catch (error) {
      if (error instanceof ApiError) {
        return Response.json({ error: { code: error.code, message: error.message, details: error.details } }, { status: error.status });
      }
      return apiError(503, "Não foi possível abrir ou gravar os dados neste computador.");
    }
  }

  return {
    fetch, sync, syncForRevision, setSyncPaused, connect, updateConnection, signOut, removeServer, unsentItems, sendUnsent, attachments, saveBackup, switchSpace, openServer, createLocal, deleteLocal, discardRejected, queue,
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
