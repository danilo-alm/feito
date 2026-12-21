import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, count, desc, eq, sql } from "drizzle-orm";
import type { CreatedMcpKey, McpKey } from "@feito/core/types";
import type { Transaction } from "@/server/db/client";
import { mcpKey } from "@/server/db/schema";
import { ApiError, notFound } from "@/server/errors";
import { recordActivity } from "./activity";
import { lockedIdentity, type IdentityStore } from "./identity";
import { accountLimits } from "./limits";

const PREFIX = "feito_mcp_";
const MAX_KEYS = 20;

// The secret has 256 random bits, so a plain hash is enough to store and look it up.
const hash = (secret: string) => createHash("sha256").update(secret).digest();

const columns = { id: mcpKey.id, name: mcpKey.name, createdAt: mcpKey.createdAt, lastUsedAt: mcpKey.lastUsedAt };

function publicKey(row: { id: string; name: string; createdAt: Date; lastUsedAt: Date | null }): McpKey {
  return { ...row, createdAt: row.createdAt.toISOString(), lastUsedAt: row.lastUsedAt?.toISOString() ?? null };
}

export async function listMcpKeys(tx: Transaction, userId: string) {
  const rows = await tx.select(columns).from(mcpKey).where(eq(mcpKey.userId, userId))
    .orderBy(desc(mcpKey.createdAt), mcpKey.id);
  return { keys: rows.map(publicKey) };
}

/** Needs the account locked for update, which also orders concurrent creations for the limit. */
export async function createMcpKey(tx: Transaction, userId: string, name: string): Promise<CreatedMcpKey> {
  if (!(await accountLimits(tx, userId)).mcp) throw mcpDisabled();
  const [{ total }] = await tx.select({ total: count() }).from(mcpKey).where(eq(mcpKey.userId, userId));
  if (total >= MAX_KEYS) {
    throw new ApiError(409, "MCP_KEY_LIMIT", "Revogue uma chave antes de criar outra.");
  }
  const secret = PREFIX + randomBytes(32).toString("base64url");
  const [row] = await tx.insert(mcpKey).values({ userId, name, secretHash: hash(secret) }).returning(columns);
  return { ...publicKey(row), secret };
}

export async function revokeMcpKey(tx: Transaction, userId: string, id: string) {
  const removed = await tx.delete(mcpKey).where(and(eq(mcpKey.id, id), eq(mcpKey.userId, userId))).returning({ id: mcpKey.id });
  if (!removed.length) throw notFound();
}

const mcpDisabled = () =>
  new ApiError(403, "MCP_DISABLED", "Quem administra esta instalação desligou o acesso por MCP nesta conta.");

const invalidKey = () => new ApiError(401, "INVALID_MCP_KEY", "A chave de acesso não é válida ou foi revogada.", undefined, {
  "WWW-Authenticate": "Bearer",
});

function presentedHash(headers: Headers) {
  const secret = /^Bearer (feito_mcp_[\w-]{43})$/i.exec(headers.get("authorization") ?? "")?.[1];
  if (!secret) throw invalidKey();
  return hash(secret);
}

/** Runs while holding the same account lock as a session, so a revocation waits for the call and blocks the next one. */
export async function withMcpKey<T>(
  { db }: IdentityStore, headers: Headers, run: (identity: { tenantId: string; userId: string; keyId: string }) => Promise<T>,
) {
  const secretHash = presentedHash(headers);
  const { userId, result } = await db.transaction(async (tx) => {
    const find = () => tx.select({ id: mcpKey.id, userId: mcpKey.userId }).from(mcpKey).where(eq(mcpKey.secretHash, secretHash));
    const [found] = await find();
    const current = found && await lockedIdentity(tx, found.userId, "share");
    // A revocation may have finished while this call waited for the account.
    const [key] = current ? await find() : [];
    if (!current || !key || current.mustChangePassword) throw invalidKey();
    // The key stays and works again if the administration allows it back.
    if (!(await accountLimits(tx, current.id)).mcp) throw mcpDisabled();
    return { userId: current.id, result: await run({ tenantId: current.tenantId, userId: current.id, keyId: key.id }) };
  });
  await recordActivity(db, userId);
  return result;
}

export async function revokeCurrentMcpKey({ db }: IdentityStore, headers: Headers) {
  const removed = await db.delete(mcpKey).where(eq(mcpKey.secretHash, presentedHash(headers))).returning({ id: mcpKey.id });
  if (!removed.length) throw invalidKey();
}

/** Kept out of the call's transaction, so parallel calls do not wait for each other. */
export async function touchMcpKey({ db }: IdentityStore, id: string) {
  await db.update(mcpKey).set({ lastUsedAt: sql`now()` })
    .where(and(eq(mcpKey.id, id), sql`(${mcpKey.lastUsedAt} IS NULL OR ${mcpKey.lastUsedAt} < now() - interval '5 minutes')`));
}
