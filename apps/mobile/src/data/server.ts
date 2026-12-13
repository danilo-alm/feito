import { fetch as nativeFetch } from "expo/fetch";
import * as SecureStore from "expo-secure-store";
import type { ApiInit } from "@feito/ui/client/api";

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
