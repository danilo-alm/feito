import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { credentials, digest, issue, successor } from "@/server/auth/session-tokens";

const secret = randomUUID();
const sid = randomUUID();
const sub = randomUUID();

afterEach(() => vi.useRealTimers());

it("expires access after fifteen minutes and rotates to one successor across tabs", () => {
  vi.useFakeTimers();
  const first = issue(secret, sid, sub);
  expect(first.cookie).toContain("Max-Age=1209600");
  const headers = new Headers({ cookie: first.cookie.split(";")[0] });
  const active = credentials(headers, secret);
  expect(active).toMatchObject({ sid, sub, expired: false });
  expect(first.hash).toBe(digest(active.refresh));
  vi.advanceTimersByTime(900_000);
  const expired = credentials(headers, secret);
  expect(expired.expired).toBe(true);
  const next = issue(secret, sid, sub, successor(secret, expired.refresh));
  expect(next.hash).not.toBe(first.hash);
  expect(next.hash).toBe(digest(successor(secret, active.refresh)));
  expect(credentials(new Headers({ cookie: next.cookie.split(";")[0] }), secret).expired).toBe(false);
});

it("rejects a wrong signing key and mismatched session identifiers", () => {
  const cookie = issue(secret, sid, sub).cookie.split(";")[0];
  expect(() => credentials(new Headers({ cookie }), randomUUID())).toThrow();
  expect(() => credentials(new Headers({ cookie: cookie.replace(sid, randomUUID()) }), secret)).toThrow();
});
