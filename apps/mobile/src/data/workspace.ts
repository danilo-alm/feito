import { getLocales } from "expo-localization";
import * as SecureStore from "expo-secure-store";
import { openDatabaseSync } from "expo-sqlite";
import { AppState } from "react-native";
import type { ProfileStore } from "@feito/core/sqlite/profile";
import { createSqliteProfile } from "@feito/core/sqlite/profile-store";
import { migrateSqlite } from "@feito/core/sqlite/storage";
import { downloadReplica } from "@feito/core/product/replica";
import { newWorkspace } from "@feito/core/product/local-workspace";
import { localOffer, sendLocalSpace, type LocalOffer } from "@feito/core/portability/bring";
import type { Session } from "@feito/core/types";
import { api, configureApi } from "@feito/ui/client/api";
import { DEFAULT_LOCALE, matchLocale, setLocale } from "@feito/ui/client/locale";
import { clearCache, invalidate } from "@feito/ui/client/store";
import { clearTaskMutationQueues } from "@feito/ui/client/task-mutations";
import { configureDrafts, flushDrafts, type DraftStore } from "@feito/ui/client/task-drafts";
import { createProfileWorkspace } from "@feito/ui/client/workspace";
import { sqliteMigrations, sqliteQueries } from "../sql";
import { expoDatabase } from "./expo-database";
import { checkServer, getServerSession, probeServer, serverOrigin, serverRequest, sessionCookie, setServerSession, workspaceNetwork } from "./server";

const DATABASE = "feito.sqlite3";
const KEY_ITEM = "feito.database-key";

/** The SQLCipher key lives in the system keychain; the database file alone does not open. */
function databaseKey() {
  const stored = SecureStore.getItem(KEY_ITEM);
  if (stored) return stored;
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const key = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  SecureStore.setItem(KEY_ITEM, key, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  return key;
}

function versionNumber(version: string) {
  const [major = 0, minor = 0, patch = 0] = version.split(".").map(Number);
  return major * 1_000_000 + minor * 1_000 + patch;
}

function openProfile() {
  const native = openDatabaseSync(DATABASE);
  try {
    native.execSync(`PRAGMA key = "x'${databaseKey()}'"; PRAGMA synchronous = FULL;`);
    const db = expoDatabase(native);
    const version = String(db.selectValue("SELECT sqlite_version()"));
    migrateSqlite(db, versionNumber(version), sqliteMigrations);
    // Account spaces arrive with server sign-in; until then the profile only holds the local space.
    const profile = createSqliteProfile(db, sqliteQueries, () => getServerSession()?.origin ?? "");
    if (!profile.summary()) profile.initialize();
    return profile;
  } catch (error) {
    native.closeSync();
    throw error;
  }
}

function present<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Missing SQLite workspace selection");
  return value;
}

/** The profile store with the asynchronous surface the shared workspace expects. */
function profileStore(profile: ReturnType<typeof openProfile>): ProfileStore {
  return {
    read: async () => present(profile.read()),
    summary: async () => present(profile.summary()),
    product: (request) => profile.product(request),
    queue: async () => profile.queue(),
    claim: async (epoch, done) => present(profile.claim(epoch, done)),
    reconcile: (epoch, update) => profile.reconcile(epoch, update),
    commit: async (generation, update) => profile.commit(generation, update),
    draft: async (request) => profile.draft(request),
  };
}

/** Unsaved titles and descriptions stay in the same encrypted database, per space, as on the web and desktop. */
function draftStore(storage: ProfileStore): DraftStore {
  // Same space identifiers as the storage (packages/core/src/sqlite/profile-storage.ts).
  const open = () => {
    const { epoch, space } = workspace.getStatus();
    const spaceId = space.kind === "account" ? "account:" + space.user.id : space.kind === "local" ? "local" : null;
    return spaceId ? { spaceId, epoch } : null;
  };
  return {
    read: async (context) => {
      const selection = open();
      return selection ? await storage.draft!({ kind: "read", ...selection, context }) : null;
    },
    write: async (context, draft) => {
      const selection = open();
      if (selection) await storage.draft!({ kind: "write", ...selection, context, draft });
    },
    remove: async (context) => {
      const selection = open();
      if (selection) await storage.draft!({ kind: "remove", ...selection, context });
    },
  };
}

export const deviceLocale = () =>
  matchLocale(getLocales().map((locale) => locale.languageTag)) ?? DEFAULT_LOCALE;

const profile = openProfile();
const storage = profileStore(profile);

/** The server accounts kept on this iPhone, the open one included. */
export const storedAccounts = () => profile.accounts();

export const workspace = createProfileWorkspace({
  storage,
  network: workspaceNetwork,
  checkServer: async () => {
    const session = getServerSession();
    return session && checkServer(session.origin);
  },
  onData: () => { void invalidate(undefined, { retainInactive: true }); },
  onSwitch: () => {
    clearCache();
    clearTaskMutationQueues();
  },
});

let changingSpace = false;

async function changeSpace(run: () => Promise<void>) {
  if (changingSpace) return;
  changingSpace = true;
  try {
    await flushDrafts();
    await run();
  } finally {
    changingSpace = false;
  }
}

/**
 * Signs in to a server and opens its account. An account this iPhone already keeps opens with its copy and
 * its queue, at the new address if the server moved; another account is downloaded. `sameAccount` is the
 * account whose address is being changed: signing in with any other is refused, so tasks never mix.
 */
export async function connectServer(address: string, email: string, password: string, sameAccount?: string) {
  let offer: LocalOffer | undefined;
  await changeSpace(async () => {
    const origin = serverOrigin(address);
    await workspace.reconnect();
    const read = await storage.read();
    let { selection } = read;
    let previous = getServerSession();
    if (selection.revokeSession) {
      // A removed account whose server did not take the logout, gone or moved: `reconnect` just tried again.
      // Connecting never waits on it; this iPhone forgets that session, which the server lets expire.
      if (previous) setServerSession(undefined);
      previous = undefined;
      if (!await storage.commit(read.generation, { selection: { ...selection, revokeSession: undefined } })) {
        throw new Error("O espaço de trabalho mudou durante a ação.");
      }
      ({ selection } = await storage.read());
    }

    // The server may have changed since the address was checked: the password only goes to a compatible one.
    await probeServer(origin);
    const reply = await serverRequest(origin, "/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.trim(), password }),
    });
    const body = await reply.json().catch(() => null) as (Session & { error?: { message?: string } }) | null;
    if (!reply.ok || !body?.user?.id) throw new Error(body?.error?.message ?? "Não foi possível entrar no servidor.");
    const cookie = sessionCookie(reply.headers.get("set-cookie"));
    if (!cookie) throw new Error("Não foi possível entrar no servidor.");

    try {
      if (body.mustChangePassword) throw new Error("Troque a senha provisória no site e depois entre aqui.");
      if (sameAccount && sameAccount !== body.user.id) throw new Error("Use a mesma conta que já está vinculada a este endereço.");

      const kept = storedAccounts().find((account) => account.user.id === body.user.id);
      const data = kept ? undefined : await downloadReplica(async (method, path, payload) => {
        const response = await serverRequest(origin, path, {
          method, headers: {
            "X-Feito-Account": body.user.id,
            ...(payload === undefined ? {} : { "Content-Type": "application/json" }),
          },
          body: payload === undefined ? undefined : JSON.stringify(payload),
        }, cookie);
        return { status: response.status, body: await response.json().catch(() => null) };
      }, body.user.id);

      const latest = await storage.read();
      if (latest.selection.epoch !== selection.epoch) throw new Error("O espaço de trabalho mudou durante a ação.");
      // The account's row takes the address of the session in force, so the session changes first.
      setServerSession({ origin, cookie });
      // The account already open only changes address: it keeps its epoch, so the screens stay where they are.
      const open = latest.selection.space.kind === "account" && latest.selection.space.user.id === body.user.id;
      const committed = await storage.commit(latest.generation, {
        selection: {
          epoch: open ? latest.selection.epoch : crypto.randomUUID(),
          space: { kind: "account", user: body.user }, discoverSession: false,
        },
        data,
      });
      if (!committed) {
        setServerSession(previous);
        throw new Error("O espaço de trabalho mudou durante a ação.");
      }
      // A new account on an iPhone whose local space has tasks of its own: offer to bring them along.
      const local = data && profile.localWorkspace();
      offer = local && data ? localOffer(local, data.confirmed) : undefined;
    } catch (error) {
      await serverRequest(origin, "/api/v1/auth/logout", { method: "POST" }, cookie).catch(() => undefined);
      throw error;
    }

    // The session at the old address is no longer used. The server may be gone, so this never waits.
    if (previous && previous.cookie !== getServerSession()?.cookie) {
      void serverRequest(previous.origin, "/api/v1/auth/logout", { method: "POST" }, previous.cookie).catch(() => undefined);
    }
    await workspace.refresh();
    void workspace.sync({ force: true });
  });
  return offer;
}

/**
 * Brings the local space into the open account, as `connectServer` offered. The local space then starts over
 * empty, so nothing stays twice on this iPhone.
 */
export function bringLocal(accountEmpty: boolean) {
  return changeSpace(async () => {
    const session = getServerSession();
    const local = profile.localWorkspace();
    if (!session || !local) throw new Error("O espaço de trabalho mudou durante a ação.");
    await sendLocalSpace(local, accountEmpty, (step, body, headers) => serverRequest(session.origin, `/api/v1/import/${step}`, {
      method: "POST", headers: { "Content-Type": "application/json", ...headers }, body,
    }, session.cookie));
    const { generation } = await storage.read();
    await storage.commit(generation, { replaceLocal: { workspace: newWorkspace(deviceLocale()), imports: {} } });
    await workspace.sync({ force: true });
  });
}

/** Opens the space on this iPhone. The account keeps its copy and its queue, waiting for its turn. */
export function openLocalSpace() {
  return changeSpace(() => workspace.openLocal(deviceLocale()));
}

/**
 * Opens an account kept on this iPhone. It needs the session of its server; without one it answers false and
 * the screen asks to sign in again.
 */
export async function openAccount(user: { id: string; email: string }, origin: string) {
  if (getServerSession()?.origin !== origin) return false;
  await changeSpace(async () => {
    const { generation } = await storage.read();
    const committed = await storage.commit(generation, {
      selection: { epoch: crypto.randomUUID(), space: { kind: "account", user }, discoverSession: false },
    });
    if (!committed) throw new Error("O espaço de trabalho mudou durante a ação.");
    await workspace.refresh();
    void workspace.sync({ force: true });
  });
  return true;
}

/**
 * Signs out and removes the account's copy from this iPhone. With changes in the queue it answers how many,
 * and only `discardPending` signs out anyway.
 */
export async function disconnectServer(discardPending = false) {
  let pending = 0;
  await changeSpace(async () => {
    const { epoch } = workspace.getStatus();
    pending = (await workspace.logout(discardPending, epoch)).pending;
    if (!pending) await workspace.openLocal(deviceLocale());
  });
  return pending;
}

let foregroundSync: ReturnType<typeof setInterval> | undefined;
function followAppState(state: string) {
  clearInterval(foregroundSync);
  if (state === "active") {
    void workspace.reconnect();
    foregroundSync = setInterval(() => { void workspace.sync(); }, 20_000);
  } else void flushDrafts();
}
AppState.addEventListener("change", followAppState);

/** Opens the workspace on this device: the local space when no other was chosen. */
export async function startWorkspace() {
  configureApi({ fetch: workspace.fetch });
  configureDrafts(draftStore(storage));
  await workspace.refresh();
  // A new space gets its sample tasks at the end of the introduction, as on the web.
  if (workspace.getStatus().space.kind === "none") await workspace.openLocal(deviceLocale());
  // The screens speak the space's language from the first frame.
  await setLocale((await api.me()).preferences.locale ?? DEFAULT_LOCALE);
  followAppState(AppState.currentState ?? "active");
}
