import "server-only";
import { and, eq, gt, sql } from "drizzle-orm";
import { entityId } from "@feito/core/validation/product";
import { withLoginAttempt } from "@/server/auth/login-limit";
import { verifyPassword } from "@/server/auth/password";
import type { Transaction } from "@/server/db/client";
import { account, session } from "@/server/db/schema";
import { ApiError, notFound } from "@/server/errors";
import { getRuntime } from "@/server/runtime";
import { lockAdministration } from "@/server/services/admin";
import { byAccount, recordEvent } from "@/server/services/admin-events";
import { withSession, type IdentitySession } from "@/server/services/identity";
import { requireOrigin, route } from "./route";

const UNLOCK_MINUTES = 15;

const adminRequired = () => new ApiError(403, "ADMIN_REQUIRED", "Esta conta não administra a instalação.");

/** Accounts with the credential that manages them. Without it, the server has no administration to offer. */
export function administration() {
  const { admin } = getRuntime();
  if (!admin) throw new ApiError(503, "ADMIN_UNAVAILABLE", "A administração não está configurada neste servidor.");
  return admin;
}

export type AdminContext = { admin: IdentitySession; actor: { kind: "account"; email: string }; tx: Transaction };

/**
 * Runs with the session of an administrator who confirmed the password a short time ago. The checks and
 * the change share a transaction, so losing the role or the session in the meantime waits for it.
 */
export function withAdmin<T>(request: Request, run: (context: AdminContext) => Promise<T>) {
  const store = administration();
  const writes = request.method !== "GET" && request.method !== "HEAD";
  if (writes) requireOrigin(request, store.config.origin);
  return withSession(store, request.headers, { allowProvisional: false, begin: writes ? lockAdministration : undefined }, async (admin, tx) => {
    if (!admin.isAdmin) throw adminRequired();
    const [open] = await tx.select({ id: session.id }).from(session)
      .where(and(eq(session.id, admin.sessionId), gt(session.adminUntil, sql`now()`)));
    if (!open) throw new ApiError(403, "ADMIN_LOCKED", "Confirme sua senha para abrir a administração.");
    return run({ admin, actor: byAccount(admin.email) as AdminContext["actor"], tx });
  });
}

export function adminRoute(path: string, operation: string, handle: (request: Request, context: AdminContext) => Promise<Response>) {
  return route(path, operation, (request) => withAdmin(request, (context) => handle(request, context)));
}

export async function readId(context: { params: Promise<{ id: string }> }) {
  const parsed = entityId.safeParse((await context.params).id);
  if (!parsed.success) throw notFound();
  return parsed.data;
}

export function adminIdRoute(
  path: string, operation: string, handle: (request: Request, context: AdminContext, id: string) => Promise<Response>,
) {
  return route(path, operation, async (request, params: { params: Promise<{ id: string }> }) => {
    const id = await readId(params);
    return withAdmin(request, (context) => handle(request, context, id));
  });
}

/** Opens the administration in this session only, for a fixed time. */
export async function unlockAdministration(request: Request, password: string) {
  const store = administration();
  const options = { allowProvisional: false };
  const { email } = await withSession(store, request.headers, options, async (admin) => {
    if (!admin.isAdmin) throw adminRequired();
    return admin;
  });
  return withLoginAttempt(store.db, store.config, email, request.headers, () =>
    withSession(store, request.headers, options, async (admin, tx) => {
      if (!admin.isAdmin) throw adminRequired();
      const [credential] = await tx.select({ password: account.password }).from(account)
        .where(and(eq(account.userId, admin.id), eq(account.providerId, "credential")));
      if (!credential?.password || !await verifyPassword(credential.password, password)) {
        // Not a 401: the clients take that one as the end of the session.
        throw new ApiError(403, "INVALID_CREDENTIALS", "Senha incorreta.");
      }
      const until = new Date(Date.now() + UNLOCK_MINUTES * 60_000);
      await tx.update(session).set({ adminUntil: until }).where(eq(session.id, admin.sessionId));
      await recordEvent(tx, { actor: byAccount(admin.email), action: "admin.opened" });
      return { until: until.toISOString() };
    }));
}
