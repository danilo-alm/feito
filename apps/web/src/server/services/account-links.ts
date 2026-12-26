import "server-only";
import { createHash, randomInt } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import type { AccountLinkInfo, AdminLink } from "@feito/core/admin";
import { withLoginAttempt } from "@/server/auth/login-limit";
import { hashPassword } from "@/server/auth/password";
import type { Transaction } from "@/server/db/client";
import { accountLink, adminEvent, limitGroup, user } from "@/server/db/schema";
import { ApiError, notFound, weakPassword } from "@/server/errors";
import { validNewPassword } from "@/validation/account";
import { emailTaken, insertAccount, lockAccountById, lockAdministration } from "./admin";
import { byAccount, recordEvent, recordExpiredLinks, type Actor } from "./admin-events";
import { replacePassword, type IdentityStore } from "./identity";

const PASSWORD_LINK_HOURS = 24;
const DAY_MS = 24 * 60 * 60_000;
// Without characters that look alike, since a person may have to type it.
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz";
const GROUPS = 6;

/** 24 characters from 56, about 139 random bits, so a plain hash is enough to store and look it up. */
function newToken() {
  return Array.from({ length: GROUPS }, () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("")).join("-");
}
const hash = (token: string) => createHash("sha256").update(token).digest();

const expiredLink = () => new ApiError(410, "LINK_EXPIRED", "Este link já foi usado ou passou do prazo.");

export async function createInvite(
  tx: Transaction, input: { email: string | null; groupId: string; days: number }, actor: Actor & { email: string },
): Promise<AdminLink> {
  if (input.email) {
    const [taken] = await tx.select({ id: user.id }).from(user).where(eq(user.email, input.email));
    if (taken) throw emailTaken();
    const [invited] = await tx.select({ id: accountLink.id }).from(accountLink).where(eq(accountLink.email, input.email));
    if (invited) throw new ApiError(409, "INVITE_EXISTS", "Já existe um convite para este e-mail. Gere um novo link na lista de convites.");
  }
  const [group] = await tx.select({ id: limitGroup.id }).from(limitGroup).where(eq(limitGroup.id, input.groupId));
  if (!group) throw notFound();
  const token = newToken();
  const expiresAt = new Date(Date.now() + input.days * DAY_MS);
  const [{ id }] = await tx.insert(accountLink).values({
    kind: "invite", tokenHash: hash(token), email: input.email, groupId: input.groupId, createdBy: actor.email, expiresAt,
  }).returning({ id: accountLink.id });
  await recordEvent(tx, { actor, action: "invite.created", target: { email: input.email }, linkId: id });
  return { id, token, email: input.email, expiresAt: expiresAt.toISOString() };
}

const invite = (id: string) => and(eq(accountLink.id, id), eq(accountLink.kind, "invite"));

/** A new token with the same duration. The previous one stops working. */
export async function renewInvite(tx: Transaction, id: string, actor: Actor & { email: string }): Promise<AdminLink> {
  await recordExpiredLinks(tx);
  const [current] = await tx.select().from(accountLink).where(invite(id)).for("update");
  if (!current) throw notFound();
  const token = newToken();
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + current.expiresAt.getTime() - current.createdAt.getTime());
  await tx.update(accountLink).set({ tokenHash: hash(token), createdAt, expiresAt, createdBy: actor.email, expiryRecorded: false })
    .where(eq(accountLink.id, id));
  await recordEvent(tx, { actor, action: "invite.renewed", target: { email: current.email }, linkId: id });
  return { id, token, email: current.email, expiresAt: expiresAt.toISOString() };
}

export async function cancelInvite(tx: Transaction, id: string, actor: Actor) {
  await recordExpiredLinks(tx);
  const [removed] = await tx.delete(accountLink).where(invite(id)).returning({ email: accountLink.email });
  if (!removed) throw notFound();
  await recordEvent(tx, { actor, action: "invite.cancelled", target: { email: removed.email }, linkId: id });
}

/** Replaces an earlier link of the account. The current password works until the new one is chosen. */
export async function createPasswordLink(tx: Transaction, accountId: string, actor: Actor & { email: string }): Promise<AdminLink> {
  await recordExpiredLinks(tx);
  const target = await lockAccountById(tx, accountId);
  if (!target.enabled) throw new ApiError(409, "ACCOUNT_DISABLED", "Reative a conta antes.");
  await tx.delete(accountLink).where(eq(accountLink.userId, accountId));
  const token = newToken();
  const expiresAt = new Date(Date.now() + PASSWORD_LINK_HOURS * 60 * 60_000);
  const [{ id }] = await tx.insert(accountLink).values({
    kind: "password", tokenHash: hash(token), userId: accountId, createdBy: actor.email, expiresAt,
  }).returning({ id: accountLink.id });
  await recordEvent(tx, { actor, action: "password_link.created", target, linkId: id });
  return { id, token, email: target.email, expiresAt: expiresAt.toISOString() };
}

// ---------- Whoever has the link, without a session ----------

const valid = (token: string) => and(eq(accountLink.tokenHash, hash(token)), gt(accountLink.expiresAt, sql`now()`));

export async function readLink({ db }: IdentityStore, token: string): Promise<AccountLinkInfo> {
  const [found] = await db.select({ kind: accountLink.kind, invited: accountLink.email, account: user.email, createdBy: accountLink.createdBy })
    .from(accountLink).leftJoin(user, eq(user.id, accountLink.userId)).where(valid(token));
  if (!found) throw expiredLink();
  return { kind: found.kind, email: found.kind === "invite" ? found.invited : found.account, createdBy: found.createdBy };
}

/** Uses the link once: creates the account or changes its password. The person then signs in as usual. */
export function acceptLink(store: IdentityStore, input: { token: string; email?: string; password: string }, headers: Headers) {
  if (!validNewPassword.safeParse(input.password).success) throw weakPassword();
  const { db, config } = store;
  // Hashing a password is expensive, so the link shares the limits of a sign-in.
  return withLoginAttempt(db, config, `link:${hash(input.token).toString("hex")}`, headers, () => db.transaction(async (tx) => {
    await lockAdministration(tx);
    const [link] = await tx.select().from(accountLink).where(valid(input.token)).for("update");
    if (!link) throw expiredLink();

    if (link.kind === "password") {
      const target = await lockAccountById(tx, link.userId!);
      if (!target.enabled) throw expiredLink();
      await replacePassword(tx, target.id, await hashPassword(input.password), false);
      await tx.update(user).set({ passwordNotice: { by: link.createdBy, at: new Date().toISOString() } }).where(eq(user.id, target.id));
      await tx.delete(accountLink).where(eq(accountLink.id, link.id));
      await recordEvent(tx, { actor: byAccount(target.email), action: "password_link.used", target, linkId: link.id });
      return { email: target.email };
    }

    const email = link.email ?? input.email;
    if (!email) throw new ApiError(422, "VALIDATION_FAILED", "Revise os campos enviados.", { fieldErrors: { email: "Valor inválido." } });
    const [taken] = await tx.select({ id: user.id }).from(user).where(eq(user.email, email));
    if (taken) throw emailTaken();
    const id = await insertAccount(tx, config, { email, password: input.password, groupId: link.groupId, createdBy: link.createdBy });
    // The person has just chosen this password.
    await tx.update(user).set({ mustChangePassword: false }).where(eq(user.id, id));
    await tx.delete(accountLink).where(eq(accountLink.id, link.id));
    // Whoever invited sees the invitation in the history of the account it became.
    await tx.update(adminEvent).set({ targetId: id, target: email }).where(eq(adminEvent.linkId, link.id));
    await recordEvent(tx, { actor: byAccount(email), action: "account.joined", target: { id, email }, linkId: link.id });
    return { email };
  }));
}
