import { isLocalPortability, localPortability, type Preview } from "@feito/core/portability/local-request";
import { ApiError, notFound } from "@feito/core/product/errors";
import { handleLocal } from "@feito/core/product/local-executor";
import { newWorkspace } from "@feito/core/product/local-workspace";
import { queueEntries } from "@feito/core/product/queue-entries";
import {
  canSync, claimOperation, downloadReplica, executeQueued, reconcileReplica, ReplicaSyncError, synchronizeReplica,
  type Operation, type ReplicaUpdate,
} from "@feito/core/product/replica";
import { incompatibleServer, type ServerVersion } from "@feito/core/domain/protocol";
import type { Locale, Session } from "@feito/core/types";
import { ApiFailure, type ApiInit } from "./api";
import { accountReplica, localSpace, type ProfileRecord, type ProfileSummary, type ProfileStore, type ProfileUpdate } from "@feito/core/sqlite/profile";

const apiPrefix = "/api/v1";
const loginPath = apiPrefix + "/auth/login";
const logoutPath = apiPrefix + "/auth/logout";
const sessionPath = apiPrefix + "/auth/session";
const passwordPath = apiPrefix + "/auth/password";
const attachmentRoute = /^(?:\/tasks\/([^/]+)\/attachments|\/attachments\/[^/]+(?:\/(?:content|thumbnail))?)$/;
const remoteProduct = new RegExp(`^(?:/import/|/mcp-keys(?:/|$)|/storage(?:/|$)|/admin/|/auth/password-notice$|/projects/[^/]+/share$)|${attachmentRoute.source}`);
// Cobre o prazo do servidor para receber um arquivo.
const FILE_TIMEOUT = 300_000;

type Sync = "local" | "syncing" | "current" | "offline" | "login" | "error";
export type WorkspaceStatus = {
  ready: boolean;
  epoch: string;
  space: ProfileRecord["selection"]["space"];
  loaded: boolean;
  sync: Sync;
  pending: number;
  provisional: boolean;
  discovering?: boolean;
  error?: string;
  storageError?: boolean;
  blocked?: string;
  /** Operações enviadas nesta rodada e ainda não confirmadas. */
  sending?: readonly string[];
  notice?: string;
  /** Última verificação de versão do servidor da conta, nos apps que a fazem. */
  server?: ServerVersion;
};
/** O que a aba que sincroniza conta às outras, que só leem a fila. */
export type SyncReport = Pick<WorkspaceStatus, "epoch" | "sync" | "error" | "blocked" | "sending">;

type Options = {
  storage: ProfileStore;
  network?: (url: string, init: ApiInit) => Promise<Response>;
  /**
   * Confere a versão do servidor antes de cada sincronização; sem sessão, não há o que conferir.
   * O site não precisa: ele vem do próprio servidor.
   */
  checkServer?: () => Promise<ServerVersion | undefined>;
  exclusive?: <T>(name: string, run: () => Promise<T>) => Promise<T>;
  changed?: () => void;
  report?: (report: SyncReport) => void;
  onData?: () => void;
  onSwitch?: () => void;
  /** A conta saiu deste navegador: apaga o que o aparelho guardou só para ela. */
  onForget?: (userId: string) => void;
};

export const initialStatus: WorkspaceStatus = {
  ready: false, epoch: "", space: { kind: "none" }, loaded: false, sync: "local", pending: 0, provisional: false,
};

const storageMessage = "Não foi possível abrir ou gravar os dados do Feito neste navegador. Verifique o espaço disponível e tente de novo.";
const unavailable = "Esta ação requer uma conta conectada à instalação.";
const signedOut = () => new ApiFailure(409, "WORKSPACE_CHANGED", "O espaço de trabalho mudou durante a ação.");
const noWorkspace = () => new ApiFailure(409, "WORKSPACE_REQUIRED", "Abra um espaço para continuar.");
const unavailableAction = () => new ApiFailure(422, "BROWSER_UNAVAILABLE", unavailable);
const responseError = (error: ApiFailure) => Response.json({
  error: { code: error.code, message: error.message, details: error.details },
}, { status: error.status });

function matches(record: ProfileRecord, epoch: string) {
  if (record.selection.epoch !== epoch) throw signedOut();
  return record;
}

export function createProfileWorkspace({
  storage, network = (url, init) => globalThis.fetch(url, init), checkServer,
  exclusive = (_name, run) => run(), changed = () => {}, report = () => {}, onData = () => {}, onSwitch = () => {}, onForget = () => {},
}: Options) {
  let status = initialStatus;
  let seenGeneration = -1;
  let activeRequests = new AbortController();
  let syncRequest: { epoch: string; promise: Promise<void> } | undefined;
  let connect: Promise<void> | undefined;
  let lastSync = 0;
  let running = false;
  const listeners = new Set<() => void>();
  const previews = new Map<string, Preview>();

  function publish(next: WorkspaceStatus) {
    status = next;
    listeners.forEach((listener) => listener());
  }

  function publishSync(next: Pick<SyncReport, "sync" | "error" | "blocked" | "sending">) {
    const { sync, error, blocked, sending } = next;
    publish({ ...status, sync, error, blocked, sending });
    report({ epoch: status.epoch, sync, error, blocked, sending });
  }

  /** Estado informado pela aba que tem o lock de sincronização. */
  function adopt({ epoch, sync, error, blocked, sending }: SyncReport) {
    if (running || status.epoch !== epoch || status.space.kind !== "account" || status.provisional) return;
    publish({ ...status, sync, error, blocked, sending });
  }

  function observe(record: ProfileRecord | ProfileSummary, refresh = false) {
    if (record.generation < seenGeneration) return;
    const { space, epoch } = record.selection;
    const generationChanged = seenGeneration !== record.generation;
    const switched = status.epoch !== epoch;
    seenGeneration = record.generation;
    if (switched) {
      activeRequests.abort();
      activeRequests = new AbortController();
      lastSync = 0;
      previews.clear();
      onSwitch();
    }
    const projection = "loaded" in record ? record : {
      loaded: !!record.data, pending: accountReplica(record)?.pending.length ?? 0, notice: accountReplica(record)?.notice,
    };
    if (!generationChanged && status.ready && !status.storageError) return;
    publish({
      ...(switched ? initialStatus : status),
      ready: true, epoch, space, loaded: projection.loaded,
      discovering: record.selection.discoverSession && space.kind === "none" && (status.discovering ?? true),
      sync: space.kind !== "account" ? "local" : switched ? "syncing" : status.sync,
      pending: projection.pending, notice: projection.notice, storageError: false,
    });
    if (refresh && !switched && generationChanged && projection.loaded) onData();
  }

  async function refresh() {
    try {
      observe(await (storage.summary?.() ?? storage.read()), true);
    } catch {
      publish({ ...status, storageError: true, error: storageMessage });
    }
  }

  async function transact<T>(run: (record: ProfileRecord) => Promise<{ value: T; update?: ProfileUpdate }> | { value: T; update?: ProfileUpdate }) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const record = await storage.read();
      observe(record, true);
      const { value, update } = await run(record);
      if (!update) return value;
      if (await storage.commit(record.generation, update)) {
        try {
          observe(await storage.read());
        } finally {
          changed();
        }
        return value;
      }
    }
    throw new ApiFailure(409, "REVISION_CONFLICT", "Os dados mudaram em outra aba. Tente de novo.");
  }

  async function request(path: string, init: ApiInit = {}, limit = 30_000) {
    try {
      const timeout = AbortSignal.timeout?.(limit);
      const signal = init.signal && timeout && AbortSignal.any
        ? AbortSignal.any([init.signal, timeout]) : init.signal ?? timeout;
      return await network(path, {
        ...init, credentials: "same-origin", cache: "no-store", redirect: "error", signal,
      });
    } catch {
      throw new ApiFailure(503, "NETWORK_ERROR", "Sem conexão com o servidor. Tente de novo.");
    }
  }

  async function readBound(epoch: string) {
    const record = await storage.read();
    observe(record, true);
    return matches(record, epoch);
  }

  async function accountRequest(epoch: string, path: string, init: ApiInit = {}, limit?: number) {
    const record = await readBound(epoch);
    const space = record.selection.space;
    if (space.kind !== "account") throw signedOut();
    const headers = new Headers(init.headers);
    headers.set("X-Feito-Account", space.user.id);
    const signal = init.signal && AbortSignal.any ? AbortSignal.any([init.signal, activeRequests.signal]) : activeRequests.signal;
    const reply = await request(path, { ...init, headers, signal }, limit);
    await readBound(epoch);
    return reply;
  }

  function syncTransport(epoch: string) {
    return async (method: string, path: string, body?: unknown) => {
      const reply = await accountRequest(epoch, path, {
        method,
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: reply.status, body: await reply.json().catch(() => null) };
    };
  }

  async function reconcile(epoch: string, update: ReplicaUpdate) {
    let applied = false;
    if (storage.reconcile) {
      const outcome = await storage.reconcile(epoch, {
        ...update,
        removed: update.removed ? [...update.removed] : undefined,
      });
      if ("conflict" in outcome) throw signedOut();
      if ("syncError" in outcome) {
        throw new ReplicaSyncError(outcome.syncError.state, outcome.syncError.message, {
          blocked: outcome.syncError.blocked,
          identityChanged: outcome.syncError.identityChanged,
        });
      }
      applied = outcome.applied;
      observe(outcome.summary, false);
    } else {
      await transact(async (record) => {
        matches(record, epoch);
        const replica = accountReplica(record);
        if (!replica) throw noWorkspace();
        const data = await reconcileReplica(replica, update);
        applied = data !== replica;
        return { value: undefined, update: applied ? { data } : undefined };
      });
    }
    if (applied && status.epoch === epoch) onData();
  }

  /** Marca a próxima operação como enviada antes de ela sair. Uma mudança posterior não entra mais nela. */
  async function claim(epoch: string, done: ReadonlySet<string>) {
    let operation: Operation | undefined;
    if (storage.claim) {
      const claimed = await storage.claim(epoch, [...done]);
      operation = claimed.operation;
      // Marcar o envio não muda os dados da tela, mas outra aba pode ter gravado antes.
      observe(claimed.summary, claimed.summary.generation - Number(claimed.advanced) !== seenGeneration);
    } else {
      operation = await transact((record) => {
        const replica = accountReplica(matches(record, epoch));
        const claimed = replica && claimOperation(replica, done);
        return { value: claimed?.operation, update: claimed && claimed.replica !== replica ? { data: claimed.replica } : undefined };
      });
    }
    if (operation && status.epoch === epoch) publishSync({ sync: "syncing", sending: [...done, operation.id] });
    return operation;
  }

  async function runSync(epoch: string, force: boolean, revision?: number) {
    await exclusive("sync", async () => {
      running = true;
      try {
        await synchronize(epoch, force, revision);
      } finally {
        running = false;
      }
    });
  }

  async function synchronize(epoch: string, force: boolean, revision?: number) {
    const current = await readBound(epoch);
    const space = current.selection.space;
    if (space.kind !== "account" || status.provisional || (status.sync === "login" && !force)) return;
    const replica = accountReplica(current);
    if (replica && !replica.pending.length && !force &&
      (revision === undefined ? Date.now() - lastSync < 5_000 : revision <= replica.cursor)) {
      // A conexão voltou e outra aba pode ter esvaziado a fila. O estado anterior não vale mais.
      if (status.sync !== "current") publishSync({ sync: "current" });
      return;
    }
    publishSync({ sync: "syncing" });
    const transport = syncTransport(epoch);
    try {
      if (checkServer) {
        const server = await checkServer().catch(() => {
          throw new ReplicaSyncError("offline", "Não foi possível alcançar o servidor.");
        });
        if (status.epoch !== epoch) return;
        publish({ ...status, server });
        const incompatible = server && incompatibleServer(server);
        if (incompatible) throw new ReplicaSyncError("error", incompatible);
      }
      if (replica) {
        await synchronizeReplica(replica, {
          request: transport,
          reconcile: (update) => reconcile(epoch, update),
          claim: (done) => claim(epoch, done),
        });
      } else {
        const data = await downloadReplica(transport, space.user.id);
        await transact((record) => {
          matches(record, epoch);
          return { value: undefined, update: record.data ? undefined : { data } };
        });
      }
      if (status.epoch !== epoch) return;
      lastSync = Date.now();
      publishSync({ sync: "current" });
    } catch (failure) {
      if (status.epoch !== epoch) return;
      lastSync = 0;
      if (failure instanceof ApiFailure && failure.code === "WORKSPACE_CHANGED") return;
      const sync = failure instanceof ReplicaSyncError ? failure.state
        : failure instanceof ApiFailure && failure.code === "NETWORK_ERROR" ? "offline" : "error";
      const error = failure instanceof Error ? failure.message : storageMessage;
      const blocked = failure instanceof ReplicaSyncError ? failure.blocked : undefined;
      if (sync === "login" && !status.loaded) {
        const response = await accountRequest(epoch, sessionPath).catch(() => null);
        const session = response?.ok ? await response.json() as Session : undefined;
        if (status.epoch !== epoch) return;
        if (session?.user?.id === space.user.id && session.mustChangePassword) {
          publish({ ...status, sync, provisional: true });
          return;
        }
      }
      publishSync({ sync, error, blocked });
    }
  }

  function sync({ force = false, revision }: { force?: boolean; revision?: number } = {}): Promise<void> {
    const { epoch, space } = status;
    if (space.kind !== "account") return Promise.resolve();
    if (syncRequest?.epoch === epoch) {
      if (revision !== undefined || force) return syncRequest.promise.then(() => {
        if (status.epoch === epoch) return sync({ force, revision });
      });
      return syncRequest.promise;
    }
    const promise = runSync(epoch, force, revision).catch((error: unknown) => {
      if (status.epoch === epoch && !(error instanceof ApiFailure && error.code === "WORKSPACE_CHANGED")) {
        publish({ ...status, sync: "error", error: storageMessage });
      }
    }).finally(() => {
      if (syncRequest?.promise === promise) syncRequest = undefined;
      if (status.epoch === epoch && status.sync === "current" && status.pending) void sync();
    });
    syncRequest = { epoch, promise };
    return promise;
  }

  async function markRevoked(token: string) {
    await transact(({ selection }) => ({
      value: undefined,
      update: selection.revokeSession === token ? { selection: { ...selection, revokeSession: undefined } } : undefined,
    }));
  }

  // Chamado com o lock de autenticação antes de qualquer login que substitua o cookie.
  async function revokeRemote() {
    const { selection } = await storage.read();
    if (!selection.revokeSession) return;
    const reply = await request(logoutPath, { method: "POST" });
    if (!reply.ok && reply.status !== 401) {
      throw new ApiFailure(503, "LOGOUT_PENDING", "Não foi possível encerrar a sessão anterior. Tente de novo.");
    }
    await markRevoked(selection.revokeSession);
  }

  async function activate(session: Session, epoch: string) {
    await transact((record) => {
      matches(record, epoch);
      return { value: undefined, update: {
        selection: {
          epoch: crypto.randomUUID(), space: { kind: "account", user: session.user }, discoverSession: false,
        },
      } };
    });
    if (status.space.kind !== "account" || status.space.user.id !== session.user.id) return;
    if (session.mustChangePassword) publish({ ...status, provisional: true, sync: "login" });
    else void sync();
  }

  function reconnect() {
    if (connect) return connect;
    connect = (async () => {
      await refresh();
      if (!status.ready || status.storageError) return;
      const current = await storage.read();
      if (current.selection.revokeSession || (current.selection.discoverSession && current.selection.space.kind === "none")) {
        await exclusive("auth", async () => {
          const { selection } = await storage.read();
          if (selection.revokeSession) {
            await revokeRemote();
            return;
          }
          if (!selection.discoverSession || selection.space.kind !== "none") return;
          const reply = await request(sessionPath);
          if (reply.ok) await activate(await reply.json() as Session, selection.epoch);
        });
      } else if (status.space.kind === "account") {
        await sync();
      }
    })().catch(() => undefined).finally(() => {
      connect = undefined;
      if (status.discovering) publish({ ...status, discovering: false });
    });
    return connect;
  }

  async function openLocal(locale: Locale) {
    await transact((record) => {
      if (record.selection.space.kind === "local" && record.data) return { value: undefined };
      return { value: undefined, update: {
        selection: {
          ...record.selection, epoch: crypto.randomUUID(), space: { kind: "local" }, discoverSession: false,
        },
        localIfMissing: { workspace: newWorkspace(locale) },
      } };
    });
  }

  async function logout(confirmedPending: boolean, epoch: string) {
    let userId: string | undefined;
    const completed = await transact((record) => {
      matches(record, epoch);
      const space = record.selection.space;
      if (space.kind !== "account") throw noWorkspace();
      const count = accountReplica(record)?.pending.length ?? 0;
      if (count && !confirmedPending) return { value: { pending: count } };
      userId = space.user.id;
      return {
        value: { pending: 0 },
        update: {
          selection: {
            epoch: crypto.randomUUID(), space: { kind: "none" }, discoverSession: false, revokeSession: crypto.randomUUID(),
          },
          deleteAccount: space.user.id,
        },
      };
    });
    if (!completed.pending) {
      if (userId) onForget(userId);
      void exclusive("auth", revokeRemote).catch(() => undefined);
    }
    return completed;
  }

  async function login(init: RequestInit, epoch: string) {
    return exclusive("auth", async () => {
      await readBound(epoch);
      await revokeRemote();
      const reply = await request(loginPath, init);
      if (reply.ok) await activate(await reply.clone().json() as Session, epoch);
      return reply;
    });
  }

  async function discardRejected(id: string) {
    const { epoch } = status;
    if (status.blocked !== id) return;
    await exclusive("sync", () => reconcile(epoch, {
      removed: new Set([id]), notice: "Uma alteração rejeitada foi descartada neste navegador.",
    }));
    if (status.epoch === epoch) void sync({ force: true });
  }

  /** A fila da conta aberta. Um espaço sem conta não tem fila. */
  async function queue() {
    if (storage.queue) return storage.queue();
    const replica = accountReplica(await storage.read());
    return replica ? queueEntries(replica) : [];
  }

  /** Um anexo só pode ser enviado depois que a tarefa dele chegou ao servidor. */
  async function syncTask(epoch: string, taskId: string) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const replica = accountReplica(await readBound(epoch));
      if (!replica || replica.confirmed.tasks.some(({ id }) => id === taskId)) return;
      // A sincronização em andamento pode ter começado antes da criação da tarefa.
      await sync({ force: true });
      if (status.sync === "offline") throw new ApiFailure(503, "NETWORK_ERROR", "Sem conexão com o servidor. Tente de novo.");
    }
    throw new ApiFailure(409, "SYNC_PENDING", "Sincronize a tarefa com o servidor para anexar arquivos.");
  }

  async function fetch(input: string, init: ApiInit) {
    const { epoch } = status;
    try {
      // Página pública e links de convite ou de senha valem sem conta aberta, ou com outra.
      if (input.startsWith(apiPrefix + "/public/") || input.startsWith(apiPrefix + "/auth/link/")) return await request(input, init);
      if (input === loginPath) return await login(init, epoch);
      if (input === sessionPath) return await accountRequest(epoch, input, init);
      if (input === passwordPath) {
        const reply = await exclusive("auth", () => accountRequest(epoch, input, init));
        if (reply.ok && status.epoch === epoch) {
          publish({ ...status, provisional: false, sync: "syncing", error: undefined });
          void sync({ force: true });
        }
        return reply;
      }

      const method = init.method ?? "GET";
      const path = input.slice(apiPrefix.length);
      const [pathname] = path.split("?");
      if (storage.product && !remoteProduct.test(pathname) && !isLocalPortability(pathname, false)) {
        const read = method === "GET" || (method === "POST" && path === "/search");
        const reply = await storage.product({
          epoch, method, path, read, id: read ? undefined : crypto.randomUUID(), authoredAt: new Date().toISOString(),
          body: typeof init.body === "string" ? JSON.parse(init.body) as unknown : undefined,
          taskChanges: new Headers(init.headers).get("X-Feito-Task-Changes") === "1",
        });
        if (reply.committed) changed();
        const latest = await (storage.summary?.() ?? Promise.resolve(reply.summary));
        observe(latest, !reply.committed || latest.generation !== reply.summary.generation);
        if (latest.selection.epoch !== epoch || status.epoch !== epoch) throw signedOut();
        if (reply.committed && reply.summary.selection.space.kind === "account") void sync();
        return reply.status === 204 ? new Response(null, { status: 204 }) : Response.json(reply.body, { status: reply.status });
      }
      const record = await readBound(epoch);
      const account = accountReplica(record);
      const local = localSpace(record);
      if (!account && !local) throw noWorkspace();
      if (remoteProduct.test(pathname) && !isLocalPortability(pathname, !!local)) {
        if (!account) throw unavailableAction();
        const attachment = attachmentRoute.exec(pathname);
        if (status.sync === "login" || (status.sync === "offline" && !attachment)) throw unavailableAction();
        if (pathname.startsWith("/import/") && account.pending.length) {
          throw new ApiFailure(409, "SYNC_PENDING", "Sincronize as alterações pendentes antes de importar.");
        }
        if (attachment?.[1] && method === "POST") await syncTask(epoch, attachment[1]);
        const reply = await accountRequest(epoch, input, init, attachment ? FILE_TIMEOUT : undefined);
        if (reply.status === 401 || reply.status === 403 || reply.status === 409) {
          const error = await reply.clone().json().catch(() => undefined);
          if (["UNAUTHENTICATED", "PASSWORD_CHANGE_REQUIRED", "DESKTOP_ACCOUNT_CHANGED"].includes(error?.error?.code)) {
            publish({ ...status, sync: "login", error: "Entre novamente para continuar a sincronização." });
          }
        }
        // A removal of attachments changes counts that the replica only learns by syncing.
        if (reply.ok && (pathname.endsWith("/confirm") || (pathname === "/storage/removal" && method === "POST"))) {
          await sync({ force: true });
        }
        return reply;
      }

      if (isLocalPortability(pathname, !!local)) {
        return await localPortability({
          method, path, init, previews,
          workspace: local?.workspace ?? account!.working,
          imports: local && (local.imports ?? {}),
          check: () => readBound(epoch),
          commit: (run) => transact(async (current) => {
            const destination = localSpace(matches(current, epoch));
            if (!destination) throw notFound();
            const { value, next } = await run({ ...destination, revision: current.generation + 1 });
            return { value, update: next && { data: { workspace: next.workspace, imports: next.imports } } };
          }),
        });
      }

      const read = method === "GET" || (method === "POST" && path === "/search");
      const body = typeof init.body === "string" ? JSON.parse(init.body) as unknown : undefined;
      const authoredAt = new Date().toISOString();
      const id = read ? undefined : crypto.randomUUID();
      const taskChanges = new Headers(init.headers).get("X-Feito-Task-Changes") === "1";
      const execute = async (current: ProfileRecord) => {
        matches(current, epoch);
        const local = localSpace(current);
        const replica = accountReplica(current);
        const workspace = replica?.working ?? local?.workspace;
        if (!workspace) throw noWorkspace();
        if (replica && !read && !canSync(method, path)) throw unavailableAction();
        const operation = { id, method, path, body, authoredAt };
        const input = {
          ...operation, taskChanges, revision: current.generation,
          session: current.selection.space.kind === "account" ? { user: current.selection.space.user, mustChangePassword: false } : undefined,
        };
        const queued = replica && !read ? await executeQueued(replica, input) : undefined;
        const result = queued?.result ?? await handleLocal(workspace, input);
        const value = result.status === 204 ? new Response(null, { status: 204 }) : Response.json(result.body, { status: result.status });
        if (read || result.status >= 400) return { value };
        const data = queued?.replica ?? { ...local, workspace: result.workspace };
        return { value, update: { data } };
      };
      const reply = read ? (await execute(record)).value : await transact(execute);
      await readBound(epoch);
      if (!read && reply.ok && account) void sync();
      return reply;
    } catch (error) {
      return responseError(error instanceof ApiFailure ? error : error instanceof ApiError
        ? new ApiFailure(error.status, error.code, error.message, error.details)
        : new ApiFailure(503, "BROWSER_STORAGE", storageMessage));
    }
  }

  return {
    fetch, sync, reconnect, refresh, openLocal, logout, discardRejected, queue, adopt,
    getStatus: () => status,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
