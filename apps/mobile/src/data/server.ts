import { fetch as nativeFetch } from "expo/fetch";
import * as SecureStore from "expo-secure-store";
import { incompatibleServer, readServerVersion, type ServerVersion } from "@feito/core/domain/protocol";
import type { ApiInit } from "@feito/ui/client/api";
import { version } from "../../package.json";

const SESSION = "feito.server-session";

export type ServerSession = { origin: string; cookie: string };

export function serverOrigin(input: string): string {
  const message = "Informe o endereço HTTPS da instalação, sem caminho nem parâmetros.";
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error(message);
  }
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
    throw new Error(message);
  }
  return url.origin;
}

export function sessionCookie(header: string | null) {
  // URLSession can put multiple Set-Cookie values in a single header. Only the session cookie travels back.
  return header?.match(/(?:^|,\s*)(__Secure-feito\.session_token=[^;,\s]+)/)?.[1];
}

function readSession(): ServerSession | undefined {
  try {
    const saved = JSON.parse(SecureStore.getItem(SESSION) ?? "null") as ServerSession | null;
    if (saved && serverOrigin(saved.origin) === saved.origin && sessionCookie(saved.cookie) === saved.cookie) return saved;
  } catch {
    // An unreadable session requires signing in again.
  }
  return undefined;
}

let current = readSession();
export const getServerSession = () => current;

export function setServerSession(next: ServerSession | undefined) {
  SecureStore.setItem(SESSION, JSON.stringify(next ?? null), { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  current = next;
}

export async function serverRequest(origin: string, path: string, init: ApiInit = {}, cookie?: string): Promise<Response> {
  const url = new URL(path, origin);
  if (!path.startsWith("/api/") || url.origin !== origin) throw new Error("URL inválida");
  const headers = new Headers(init.headers);
  headers.set("Origin", origin);
  headers.delete("Cookie");
  if (cookie) headers.set("Cookie", cookie);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), path.includes("/attachments") ? 300_000 : 30_000);
  const signal = init.signal;
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  try {
    return await nativeFetch(url.href, { ...init, headers, credentials: "omit", redirect: "error", signal: controller.signal });
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

/** Reads the server's version and sync protocol. Throws when the server cannot be reached. */
export async function checkServer(origin: string): Promise<ServerVersion> {
  const reply = await serverRequest(origin, "/api/health/live");
  if (!reply.ok && reply.status !== 404) throw new Error("Não foi possível alcançar o servidor.");
  return readServerVersion(version, reply.ok ? await reply.json().catch(() => null) : null);
}

/**
 * Checks that a compatible Feito answers at the address before asking for the password, with the route the
 * desktop reads the server's version from. Gives the origin and the version it reports.
 */
export async function probeServer(address: string): Promise<{ origin: string; version?: string }> {
  const origin = serverOrigin(address);
  let reply: Response;
  try {
    reply = await serverRequest(origin, "/api/health/live");
  } catch {
    throw new Error("Não encontramos um Feito neste endereço. Confira o endereço e a conexão.");
  }
  const body = await reply.json().catch(() => null) as { status?: unknown } | null;
  if (!reply.ok || body?.status !== "ok") throw new Error("Este endereço responde, mas não parece ser um Feito.");
  const server = readServerVersion(version, body);
  const incompatible = incompatibleServer(server);
  if (incompatible) throw new Error(incompatible);
  return { origin, version: server.server ?? undefined };
}

export async function workspaceNetwork(path: string, init: ApiInit) {
  const session = getServerSession();
  if (!session) return Response.json(null, { status: 401 });

  const reply = await serverRequest(session.origin, path, init, session.cookie);
  if (getServerSession() === session) {
    if (path === "/api/v1/auth/logout" && (reply.ok || reply.status === 401)) {
      setServerSession(undefined);
    } else {
      const cookie = sessionCookie(reply.headers.get("set-cookie"));
      if (cookie && cookie !== session.cookie) setServerSession({ ...session, cookie });
    }
  }
  return reply;
}
