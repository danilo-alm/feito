import "server-only";
import { and, eq, gt, ne, sql } from "drizzle-orm";
import { APIError as BetterAuthError } from "better-auth/api";
import type { AuthConfig } from "@/server/crypto/config";
import { credentials, digest, issue, lifetime, renewal, successor, clearSession } from "@/server/auth/session-tokens";
import { createAuth } from "@/server/auth/better-auth";
import { withLoginAttempt } from "@/server/auth/login-limit";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import type { Database, Transaction } from "@/server/db/client";
import { account, mcpKey, session, user } from "@/server/db/schema";
import { ApiError, invalidCredentials, unauthenticated, weakPassword } from "@/server/errors";
import type { Session } from "@feito/core/types";
import { validNewPassword } from "@/validation/account";
import { recordActivity } from "./activity";
import { accountLimits } from "./limits";

type IdentityUser = Pick<typeof user.$inferSelect, "id" | "email" | "tenantId" | "mustChangePassword" | "isAdmin">;
export type IdentitySession = IdentityUser & { sessionId: string };
export type IdentityStore = {
  db: Database; config: AuthConfig;
  /** This server has the credential of the administration. */
  administration?: boolean;
  /** Largest file of the server configuration. */
  maxFileBytes?: number;
};

export function publicIdentity(identity: Pick<IdentityUser, "id" | "email" | "mustChangePassword">) {
  return {
    user: { id: identity.id, email: identity.email },
    mustChangePassword: identity.mustChangePassword,
  };
}

/** The identity with what the interface shows around it: administration, limits and a pending notice. */
export async function sessionState(tx: Transaction, store: IdentityStore, identity: IdentityUser): Promise<Session> {
  const [current] = await tx.select({ notice: user.passwordNotice }).from(user).where(eq(user.id, identity.id));
  return {
    ...publicIdentity(identity),
    admin: identity.isAdmin && !!store.administration,
    limits: await accountLimits(tx, identity.id, store.maxFileBytes),
    passwordNotice: current?.notice ?? null,
  };
}

export async function login(store: IdentityStore, input: { email: string; password: string }, headers: Headers) {
  const { db, config } = store;
  return withLoginAttempt(db, config, input.email, headers, () => db.transaction(async (tx) => {
    const [snapshot] = await tx.select({ id: user.id, revision: user.credentialRevision })
      .from(user).where(eq(user.email, input.email));
    let authorized: typeof user.$inferSelect | undefined;
    const auth = createAuth(tx, config, {
      authorizeSessionCreation: async (userId) => {
        const [current] = await tx.select().from(user).where(and(
          eq(user.id, userId), eq(user.credentialRevision, snapshot?.revision ?? 0),
        )).for("update");
        if (!current?.enabled || snapshot?.id !== userId) return false;
        authorized = current;
        return true;
      },
    });

    try {
      const result = await auth.api.signInEmail({
        body: input, headers: new Headers({ origin: config.origin }), returnHeaders: true,
      });
      if (!authorized) throw invalidCredentials();
      const [created] = await tx.select({ id: session.id }).from(session)
        .where(and(eq(session.token, result.response.token), eq(session.userId, authorized.id)));
      if (!created) throw invalidCredentials();
      const tokens = issue(config.secret, created.id, authorized.id);
      await tx.update(session).set({ token: tokens.hash }).where(eq(session.id, created.id));
      return { identity: await sessionState(tx, store, authorized), cookies: [tokens.cookie] };
    } catch (error) {
      if (error instanceof BetterAuthError && error.statusCode === 401) throw invalidCredentials();
      throw error;
    }
  }));
}

/** The account under the lock shared by credential changes and revocations, or nothing when disabled. */
export async function lockedIdentity(tx: Transaction, userId: string, lock: "share" | "update") {
  const [current] = await tx.select().from(user).where(eq(user.id, userId)).for(lock);
  return current?.enabled ? current : undefined;
}

// A second tab may already have rotated this credential while this request was in flight.
async function alreadyRotated(tx: Transaction, id: string, nextHash: string) {
  const [rotated] = await tx.select({ id: session.id }).from(session)
    .where(and(eq(session.id, id), eq(session.token, nextHash)));
  return !!rotated;
}

export async function withSession<T>(
  { db, config }: IdentityStore,
  headers: Headers,
  options: {
    allowProvisional: boolean; lock?: "share" | "update";
    /** Runs before any account is locked. */
    begin?: (tx: Transaction) => Promise<unknown>;
  },
  run: (identity: IdentitySession, tx: Transaction) => Promise<T>,
) {
  const active = credentials(headers, config.secret);
  const outgoing = renewal.getStore();
  let replacement: string | undefined;
  const result = await db.transaction(async (tx) => {
    await options.begin?.(tx);
    const current = await lockedIdentity(tx, active.sub, options.lock ?? "share");
    if (!current) throw unauthenticated();
    // Recheck the already authenticated session under the same lock used
    // by credential changes, administrative revocation and logout.
    const [valid] = await tx.select({ id: session.id, token: session.token }).from(session).where(and(
      eq(session.id, active.sid), eq(session.userId, current.id), gt(session.expiresAt, sql`now()`),
    ));
    if (!valid) throw unauthenticated();
    const expectedAccount = headers.get("X-Feito-Account");
    if (expectedAccount !== null && expectedAccount !== current.id) {
      throw new ApiError(409, "DESKTOP_ACCOUNT_CHANGED", "A solicitação pertence a outra conta.");
    }
    if (current.mustChangePassword && !options.allowProvisional) {
      throw new ApiError(403, "PASSWORD_CHANGE_REQUIRED", "Altere a senha para continuar.");
    }
    const previous = digest(active.refresh);
    const next = successor(config.secret, active.refresh);
    // The reply with the renewed cookie may never have arrived (event stream, sleep, lost connection), so the
    // previous secret keeps recovering its successor, with no deadline, until that successor is itself renewed.
    const superseded = valid.token === digest(next);
    // A copied JWT alone cannot be paired with an arbitrary renewal secret.
    if (valid.token !== previous && !superseded) throw unauthenticated();
    if (active.expired || superseded) {
      const tokens = issue(config.secret, valid.id, current.id, next);
      if (!superseded) {
        const rotated = await tx.update(session).set({
          token: tokens.hash, updatedAt: sql`now()`, expiresAt: sql`now() + ${lifetime} * interval '1 second'`,
        }).where(and(eq(session.id, valid.id), eq(session.token, previous))).returning({ id: session.id });
        if (!rotated.length && !await alreadyRotated(tx, valid.id, tokens.hash)) throw unauthenticated();
      }
      replacement = tokens.cookie;
    }
    const { id, email, tenantId, mustChangePassword, isAdmin } = current;
    return run({ id, email, tenantId, mustChangePassword, isAdmin, sessionId: valid.id }, tx);
  });
  if (outgoing && replacement) outgoing.cookie = replacement;
  await recordActivity(db, active.sub);
  return result;
}

export function logout(store: IdentityStore, headers: Headers) {
  return withSession(store, headers, { allowProvisional: true, lock: "update" }, async (identity, tx) => {
    await tx.delete(session).where(eq(session.id, identity.sessionId));
    return [clearSession];
  });
}

export async function replacePassword(
  tx: Transaction, userId: string, digest: string, provisional: boolean, keepSessionId?: string,
) {
  const now = new Date();
  const updated = await tx.update(account).set({ password: digest, updatedAt: now }).where(and(
    eq(account.userId, userId), eq(account.providerId, "credential"),
  )).returning({ id: account.id });
  if (updated.length !== 1) throw new Error("Credencial indisponível.");
  await tx.update(user).set({
    mustChangePassword: provisional,
    // The person has just chosen a password, or an operator has: an older notice says nothing now.
    passwordNotice: null,
    credentialRevision: sql`${user.credentialRevision} + 1`,
    updatedAt: now,
  }).where(eq(user.id, userId));
  await tx.delete(session).where(and(eq(session.userId, userId),
    keepSessionId ? ne(session.id, keepSessionId) : undefined));
  await tx.delete(mcpKey).where(eq(mcpKey.userId, userId));
}

export async function changePassword(
  tx: Transaction, identity: IdentitySession, input: { currentPassword: string; newPassword: string },
) {
  if (!validNewPassword.safeParse(input.newPassword).success) throw weakPassword();
  const [credential] = await tx.select({ password: account.password }).from(account).where(and(
    eq(account.userId, identity.id), eq(account.providerId, "credential"),
  ));
  if (!credential?.password || !await verifyPassword(credential.password, input.currentPassword)) {
    throw invalidCredentials();
  }
  if (input.currentPassword === input.newPassword) {
    throw new ApiError(422, "VALIDATION_FAILED", "Escolha uma senha diferente da atual.", {
      fieldErrors: { newPassword: "Use uma senha diferente da atual." },
    });
  }
  const digest = await hashPassword(input.newPassword);
  await replacePassword(tx, identity.id, digest, false, identity.sessionId);
}
