import { getLocales } from "expo-localization";
import * as SecureStore from "expo-secure-store";
import { openDatabaseSync } from "expo-sqlite";
import { AppState } from "react-native";
import type { ProfileStore } from "@feito/core/sqlite/profile";
import { createSqliteProfile } from "@feito/core/sqlite/profile-store";
import { migrateSqlite } from "@feito/core/sqlite/storage";
import { downloadReplica } from "@feito/core/product/replica";
import type { Session } from "@feito/core/types";
import { starterIdCount } from "@feito/core/product/starter";
import { api, configureApi } from "@feito/ui/client/api";
import { DEFAULT_LOCALE, matchLocale, setLocale } from "@feito/ui/client/locale";
import { clearCache, invalidate } from "@feito/ui/client/store";
import { clearTaskMutationQueues } from "@feito/ui/client/task-mutations";
import { configureDrafts, flushDrafts, type DraftStore } from "@feito/ui/client/task-drafts";
import { createProfileWorkspace } from "@feito/ui/client/workspace";
import { sqliteMigrations, sqliteQueries } from "../sql";
import { expoDatabase } from "./expo-database";
import { getServerSession, serverOrigin, serverRequest, sessionCookie, setServerSession, workspaceNetwork } from "./server";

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

const storage = profileStore(openProfile());

export const workspace = createProfileWorkspace({
  storage,
  network: workspaceNetwork,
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

export function connectServer(address: string, email: string, password: string) {
  return changeSpace(async () => {
    const origin = serverOrigin(address);
    await workspace.reconnect();
    const { selection } = await storage.read();
    const previous = getServerSession();
    const existing = selection.space.kind === "account" ? selection.space.user : undefined;
    if (existing && previous?.origin !== origin) throw new Error("Saia da conta antes de conectar a outro servidor.");
    if (selection.revokeSession) throw new Error("Não foi possível encerrar a sessão anterior. Tente de novo.");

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
      if (existing && existing.id !== body.user.id) throw new Error("Use a mesma conta que já está vinculada a este endereço.");

      if (existing) {
        setServerSession({ origin, cookie });
        await workspace.sync({ force: true });
        return;
      }

      const data = await downloadReplica(async (method, path, payload) => {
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
      setServerSession({ origin, cookie });
      const committed = await storage.commit(latest.generation, {
        selection: { epoch: crypto.randomUUID(), space: { kind: "account", user: body.user }, discoverSession: false },
        data,
      });
      if (!committed) {
        setServerSession(previous);
        throw new Error("O espaço de trabalho mudou durante a ação.");
      }
    } catch (error) {
      await serverRequest(origin, "/api/v1/auth/logout", { method: "POST" }, cookie).catch(() => undefined);
      throw error;
    }

    await workspace.refresh();
    void workspace.sync();
  });
}

export function disconnectServer() {
  return changeSpace(async () => {
    const { epoch } = workspace.getStatus();
    const { pending } = await workspace.logout(false, epoch);
    if (pending) throw new Error("Sincronize as alterações pendentes antes de sair da conta.");
    await workspace.openLocal(deviceLocale());
  });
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
  if (workspace.getStatus().space.kind === "none") {
    const locale = deviceLocale();
    await workspace.openLocal(locale);
    // A new space starts with the same sample tasks the web onboarding adds.
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    await api.starter({ locale, timezone, ids: Array.from({ length: starterIdCount }, () => crypto.randomUUID()) });
  }
  // The screens speak the space's language from the first frame.
  await setLocale((await api.me()).preferences.locale ?? DEFAULT_LOCALE);
  followAppState(AppState.currentState ?? "active");
}
