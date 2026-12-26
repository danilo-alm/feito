import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { unauthenticated } from "@/server/errors";

export const lifetime = 14 * 86400;
const accessSeconds = 900;
const name = "__Secure-feito.session_token";
const attributes = "; Path=/; Secure; HttpOnly; SameSite=Lax";
const jwtHeader = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url");

// Keep the existing single secure vault entry on native clients.
export const renewal = new AsyncLocalStorage<{ cookie?: string }>();
export const clearSession = name + "=; Max-Age=0" + attributes;

function mac(secret: string, value: string) {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function digest(token: string) {
  return createHash("sha256").update(token).digest("base64url");
}

export function issue(secret: string, sid: string, sub: string, refresh = randomBytes(32).toString("base64url")) {
  const iat = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({ sid, sub, iat, exp: iat + accessSeconds })).toString("base64url");
  const input = jwtHeader + "." + payload;
  const jwt = input + "." + mac(secret, input);
  return { hash: digest(refresh), cookie: name + "=" + jwt + "~" + sid + "." + refresh + "; Max-Age=" + lifetime + attributes };
}

export function credentials(headers: Headers, secret: string) {
  const value = headers.get("cookie")?.match(/(?:^|;\s*)__Secure-feito\.session_token=([^;]+)/)?.[1];
  const parts = value?.match(/^([\w-]+)\.([\w-]+)\.([\w-]{43})~([a-f0-9-]{36})\.([\w-]{43})$/);
  if (!parts || parts[1] !== jwtHeader) throw unauthenticated();
  const signature = mac(secret, parts[1] + "." + parts[2]);
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(parts[3]))) throw unauthenticated();
  const { sid, sub, exp } = JSON.parse(Buffer.from(parts[2], "base64url").toString());
  if (sid !== parts[4]) throw unauthenticated();
  return { sid: String(sid), sub: String(sub), expired: exp <= Date.now() / 1000, refresh: parts[5] };
}

// Concurrent requests with the previous token must all receive the same successor.
export function successor(secret: string, refresh: string) {
  return mac(secret, "feito-refresh:" + refresh);
}
