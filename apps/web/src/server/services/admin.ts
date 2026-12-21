import "server-only";
import { and, count, eq, ne, sql } from "drizzle-orm";
import {
  LIMIT_NAMES, type AdminAccount, type AdminAccountDetail, type AdminOverview, type LimitChange, type LimitGroup, type LimitOverrides,
} from "@feito/core/admin";
import { createAuth } from "@/server/auth/better-auth";
import { hashPassword } from "@/server/auth/password";
import type { AuthConfig } from "@/server/crypto/config";
import type { Transaction } from "@/server/db/client";
import { accountActivity, accountLink, limitGroup, mcpKey, session, user } from "@/server/db/schema";
import { ApiError, notFound, weakPassword } from "@/server/errors";
import { validNewPassword } from "@/validation/account";
import { accountEvents, recordEvent, recordExpiredLinks, terminal, type Actor, type NewEvent } from "./admin-events";
import { replacePassword, type IdentityStore } from "./identity";

export type AccountAction =
  | "account:reset-password" | "account:revoke-sessions" | "account:disable" | "account:enable"
  | "account:grant-admin" | "account:revoke-admin";
type Account = typeof user.$inferSelect;

const accountNotFound = () => new ApiError(404, "NOT_FOUND", "Conta não encontrada.");
const lastAdmin = () => new ApiError(409, "LAST_ADMIN", "Esta é a única conta que administra. Promova outra antes.");
export const emailTaken = () => new ApiError(409, "EMAIL_TAKEN", "Já existe uma conta com este e-mail.");

/**
 * Orders every change to the accounts, groups and links. Taken before any row, so two administrators
 * changing each other wait here and never lock each other's account.
 */
export const lockAdministration = (tx: Transaction) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('feito.administration'))`);

/** Creates the account inside the caller's transaction, in the given group or the one for new accounts. */
export async function insertAccount(
  tx: Transaction, config: AuthConfig, input: { email: string; password: string; groupId?: string | null; createdBy?: string },
) {
  if (!validNewPassword.safeParse(input.password).success) throw weakPassword();
  const { user: created } = await createAuth(tx, config, { localAdmin: true }).api.signUpEmail({
    body: { name: "Feito", email: input.email, password: input.password },
  });
  await tx.update(user).set({
    groupId: input.groupId ?? sql`(select id from identity.limit_group where is_default)`,
    ...(input.createdBy && { createdBy: input.createdBy }),
  }).where(eq(user.id, created.id));
  return created.id;
}

export async function createAccount({ db, config }: IdentityStore, email: string, password: string) {
  return db.transaction(async (tx) => {
    const id = await insertAccount(tx, config, { email, password });
    await recordEvent(tx, { actor: terminal, action: "account.created", target: { id, email } });
    return id;
  });
}

export function listAccounts({ db }: IdentityStore) {
  return db.select({
    email: user.email, enabled: user.enabled, admin: user.isAdmin, createdAt: user.createdAt,
  }).from(user).orderBy(user.createdAt, user.id);
}

async function lockAccount(tx: Transaction, where: ReturnType<typeof eq>) {
  const [target] = await tx.select().from(user).where(where).for("update");
  if (!target) throw accountNotFound();
  return target;
}

export const lockAccountById = (tx: Transaction, id: string) => lockAccount(tx, eq(user.id, id));

/** Refuses to leave the installation without an account that can administer it. */
async function requireOtherAdmin(tx: Transaction, target: Account) {
  if (!target.isAdmin || !target.enabled) return;
  const [{ others }] = await tx.select({ others: count() }).from(user)
    .where(and(eq(user.isAdmin, true), eq(user.enabled, true), ne(user.id, target.id)));
  if (!others) throw lastAdmin();
}

async function signOutEverywhere(tx: Transaction, accountId: string) {
  // A login that already read this account must not create a session afterwards.
  await tx.update(user).set({ credentialRevision: sql`${user.credentialRevision} + 1`, updatedAt: new Date() }).where(eq(user.id, accountId));
  await tx.delete(session).where(eq(session.userId, accountId));
  await tx.delete(mcpKey).where(eq(mcpKey.userId, accountId));
}

export async function signOutAccount(tx: Transaction, target: Account, actor: Actor) {
  await signOutEverywhere(tx, target.id);
  await recordEvent(tx, { actor, action: "account.signed_out", target });
}

/** `protectLast` is off in the terminal, which can always promote an account again. */
export async function setEnabled(tx: Transaction, target: Account, enabled: boolean, actor: Actor, protectLast = true) {
  if (!enabled && protectLast) await requireOtherAdmin(tx, target);
  await tx.update(user).set({ enabled }).where(eq(user.id, target.id));
  if (enabled) {
    await tx.update(user).set({ credentialRevision: sql`${user.credentialRevision} + 1`, updatedAt: new Date() }).where(eq(user.id, target.id));
  } else {
    await signOutEverywhere(tx, target.id);
    await tx.delete(accountLink).where(eq(accountLink.userId, target.id));
  }
  if (target.enabled !== enabled) await recordEvent(tx, { actor, action: enabled ? "account.enabled" : "account.disabled", target });
}

export async function setAdmin(tx: Transaction, target: Account, admin: boolean, actor: Actor, protectLast = true) {
  if (target.isAdmin === admin) return;
  if (!admin && protectLast) await requireOtherAdmin(tx, target);
  if (admin && !target.enabled) throw new ApiError(409, "ACCOUNT_DISABLED", "Reative a conta antes.");
  await tx.update(user).set({ isAdmin: admin }).where(eq(user.id, target.id));
  await tx.update(session).set({ adminUntil: null }).where(eq(session.userId, target.id));
  await recordEvent(tx, { actor, action: admin ? "admin.granted" : "admin.revoked", target });
}

export async function administerAccount(
  { db }: IdentityStore, action: AccountAction, email: string, password?: string,
) {
  let digest: string | undefined;
  if (action === "account:reset-password") {
    if (!password || !validNewPassword.safeParse(password).success) throw weakPassword();
    digest = await hashPassword(password);
  }
  return db.transaction(async (tx) => {
    await lockAdministration(tx);
    const target = await lockAccount(tx, eq(user.email, email));
    if (digest) {
      await replacePassword(tx, target.id, digest, true);
      await recordEvent(tx, { actor: terminal, action: "account.password_set", target });
    } else if (action === "account:revoke-sessions") {
      await signOutAccount(tx, target, terminal);
    } else if (action === "account:enable" || action === "account:disable") {
      await setEnabled(tx, target, action === "account:enable", terminal, false);
    } else {
      await setAdmin(tx, target, action === "account:grant-admin", terminal, false);
    }
    return target.id;
  });
}

// ---------- Reads ----------

export async function readGroups(tx: Transaction): Promise<LimitGroup[]> {
  const rows = await tx.select().from(limitGroup).orderBy(limitGroup.createdAt, limitGroup.id);
  return rows.map(({ createdAt: _createdAt, ...group }) => group);
}

export async function readOverview(tx: Transaction, server: { maxFileBytes: number; version: string }): Promise<AdminOverview> {
  await recordExpiredLinks(tx);
  const groups = await readGroups(tx);
  const fallback = groups.find(({ isDefault }) => isDefault)!.id;
  const { rows: usage } = await tx.execute<{ tenant_id: string; attachment_bytes: string; attachments: string; public_links: string }>(
    sql`select * from domain.account_usage()`,
  );
  const usageOf = new Map(usage.map((row) => [row.tenant_id, row]));
  const accounts = await tx.select({ account: user, lastSeenAt: accountActivity.lastSeenAt }).from(user)
    .leftJoin(accountActivity, eq(accountActivity.userId, user.id)).orderBy(user.createdAt, user.id);
  const invites = await tx.select().from(accountLink).where(eq(accountLink.kind, "invite"))
    .orderBy(sql`${accountLink.createdAt} desc`, accountLink.id);
  return {
    ...server, groups,
    accounts: accounts.map(({ account, lastSeenAt }): AdminAccount => {
      const used = usageOf.get(account.tenantId);
      return {
        id: account.id, email: account.email, enabled: account.enabled, admin: account.isAdmin,
        groupId: account.groupId ?? fallback, overrides: account.limitOverrides,
        createdAt: account.createdAt.toISOString(), createdBy: account.createdBy, lastSeenAt: lastSeenAt?.toISOString() ?? null,
        usage: {
          bytes: Number(used?.attachment_bytes ?? 0), attachments: Number(used?.attachments ?? 0), publicLinks: Number(used?.public_links ?? 0),
        },
      };
    }),
    invites: invites.map(({ id, email, groupId, createdAt, expiresAt }) => ({
      id, email, groupId: groupId ?? fallback, createdAt: createdAt.toISOString(), expiresAt: expiresAt.toISOString(),
      expired: expiresAt.getTime() <= Date.now(),
    })),
  };
}

const RECENT_EVENTS = 2;

export async function readAccountDetail(tx: Transaction, id: string): Promise<AdminAccountDetail> {
  await recordExpiredLinks(tx);
  const [found] = await tx.select({ id: user.id }).from(user).where(eq(user.id, id));
  if (!found) throw accountNotFound();
  const [{ sessions }] = await tx.select({ sessions: count() }).from(session)
    .where(and(eq(session.userId, id), sql`${session.expiresAt} > now()`));
  const [{ mcpKeys }] = await tx.select({ mcpKeys: count() }).from(mcpKey).where(eq(mcpKey.userId, id));
  const { events, total } = await accountEvents(tx, id, 1, RECENT_EVENTS);
  return { sessions, mcpKeys, events, eventCount: total };
}

// ---------- Limits ----------

type GroupInput = Omit<LimitGroup, "id" | "isDefault" | "name"> & { name: string };

async function findGroup(tx: Transaction, id: string) {
  const [group] = await tx.select().from(limitGroup).where(eq(limitGroup.id, id));
  if (!group) throw notFound();
  return group;
}

const limitsOf = ({ attachments, storageBytes, fileBytes, mcp, publicLinks }: Omit<LimitGroup, "id" | "name" | "isDefault">) =>
  ({ attachments, storageBytes, fileBytes, mcp, publicLinks });

export async function setAccountGroup(tx: Transaction, target: Account, groupId: string, actor: Actor) {
  const groups = await readGroups(tx);
  const next = groups.find(({ id }) => id === groupId);
  if (!next) throw notFound();
  const previous = groups.find(({ id, isDefault }) => target.groupId ? id === target.groupId : isDefault)!;
  if (previous.id === next.id) return;
  await tx.update(user).set({ groupId }).where(eq(user.id, target.id));
  await recordEvent(tx, { actor, action: "account.group", target, details: { from: previous.name, to: next.name } });
}

export async function setAccountOverrides(tx: Transaction, target: Account, overrides: LimitOverrides, actor: Actor) {
  const groups = await readGroups(tx);
  const group = groups.find(({ id, isDefault }) => target.groupId ? id === target.groupId : isDefault)!;
  const events = LIMIT_NAMES.flatMap((limit): NewEvent[] => {
    const before = target.limitOverrides[limit];
    const after = overrides[limit];
    if (before === after) return [];
    const change: LimitChange = {
      limit, from: before === undefined ? group[limit] : before, to: after === undefined ? group[limit] : after,
      ...(after === undefined && { follows: true }),
    };
    return [{ actor, action: "account.limits", target, details: { change } }];
  });
  if (!events.length) return;
  await tx.update(user).set({ limitOverrides: overrides }).where(eq(user.id, target.id));
  await recordEvent(tx, ...events);
}

async function requireFreeName(tx: Transaction, name: string, id?: string) {
  const [taken] = await tx.select({ id: limitGroup.id }).from(limitGroup)
    .where(and(sql`lower(${limitGroup.name}) = lower(${name})`, id ? ne(limitGroup.id, id) : undefined));
  if (taken) throw new ApiError(409, "GROUP_NAME_TAKEN", "Já existe um grupo com esse nome.");
}

export async function createGroup(tx: Transaction, input: GroupInput, actor: Actor) {
  await requireFreeName(tx, input.name);
  const [{ id }] = await tx.insert(limitGroup).values(input).returning({ id: limitGroup.id });
  await recordEvent(tx, { actor, action: "group.created", details: { group: input.name } });
  return { id };
}

export async function editGroup(tx: Transaction, id: string, patch: Partial<GroupInput> & { isDefault?: true }, actor: Actor) {
  const current = await findGroup(tx, id);
  const events: NewEvent[] = [];
  const { name, isDefault, ...limits } = patch;
  if (name !== undefined && name !== current.name) {
    await requireFreeName(tx, name, id);
    events.push({ actor, action: "group.renamed", details: { from: current.name, to: name } });
  }
  const group = name ?? current.name;
  for (const limit of LIMIT_NAMES) {
    const to = limits[limit];
    if (to !== undefined && to !== current[limit]) {
      events.push({ actor, action: "group.limits", details: { group, change: { limit, from: current[limit], to } } });
    }
  }
  if (isDefault && !current.isDefault) {
    await tx.update(limitGroup).set({ isDefault: false }).where(eq(limitGroup.isDefault, true));
    events.push({ actor, action: "group.default", details: { group } });
  }
  if (!events.length) return;
  await tx.update(limitGroup).set({ ...limitsOf({ ...current, ...limits }), name: group, isDefault: current.isDefault || !!isDefault })
    .where(eq(limitGroup.id, id));
  await recordEvent(tx, ...events);
}

/** The accounts and invitations of the group go to the one for new accounts. */
export async function deleteGroup(tx: Transaction, id: string, actor: Actor) {
  const current = await findGroup(tx, id);
  if (current.isDefault) throw new ApiError(409, "DEFAULT_GROUP", "Escolha outro grupo para as contas novas antes de excluir este.");
  const [next] = await tx.select({ id: limitGroup.id }).from(limitGroup).where(eq(limitGroup.isDefault, true));
  await tx.update(user).set({ groupId: next.id }).where(eq(user.groupId, id));
  await tx.update(accountLink).set({ groupId: next.id }).where(eq(accountLink.groupId, id));
  await tx.delete(limitGroup).where(eq(limitGroup.id, id));
  await recordEvent(tx, { actor, action: "group.deleted", details: { group: current.name } });
}

// ---------- Deletion ----------

/** First step: from here on nobody enters the account, so nothing writes to its data. Safe to repeat. */
export async function closeAccount(tx: Transaction, id: string) {
  const target = await lockAccountById(tx, id);
  await requireOtherAdmin(tx, target);
  await tx.update(user).set({ enabled: false, isAdmin: false }).where(eq(user.id, id));
  await signOutEverywhere(tx, id);
  await tx.delete(accountLink).where(eq(accountLink.userId, id));
  return target;
}

/** Last step, after the data left. The history keeps the e-mail. */
export async function removeIdentity(tx: Transaction, target: Pick<Account, "id" | "email">, actor: Actor) {
  const removed = await tx.delete(user).where(and(eq(user.id, target.id), eq(user.enabled, false))).returning({ id: user.id });
  if (removed.length) await recordEvent(tx, { actor, action: "account.deleted", target });
}
