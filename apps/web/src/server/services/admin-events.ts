import "server-only";
import { and, count, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import {
  ACCOUNT_EVENTS_PAGE, ADMIN_ACTIONS, type AdminAction, type AdminActorKind, type AdminEvent, type AdminEventDetails,
  type AdminEventFilter, type AdminEventPage, type AdminHistory,
} from "@feito/core/admin";
import type { Database, Transaction } from "@/server/db/client";
import { adminEvent } from "@/server/db/schema";
import { ApiError } from "@/server/errors";

const HISTORY_PAGE = 30;

/** Who did it. The terminal has no account, and expiries happen by themselves. */
export type Actor = { kind: AdminActorKind; email?: string };
export const terminal: Actor = { kind: "terminal" };
export const byAccount = (email: string): Actor => ({ kind: "account", email });

export type NewEvent = {
  actor: Actor; action: AdminAction; target?: { id?: string; email: string | null }; linkId?: string; details?: AdminEventDetails;
};

export async function recordEvent(tx: Database | Transaction, ...events: NewEvent[]) {
  if (!events.length) return;
  await tx.insert(adminEvent).values(events.map(({ actor, action, target, linkId, details }) => ({
    // now() is the start of the transaction, which is the same for every event of one change.
    actorKind: actor.kind, actor: actor.email ?? null, action, targetId: target?.id, target: target?.email, linkId, details: details ?? {},
  })));
}

/** Links that ran out since the last look enter the history at the time they ran out. Used password links leave with it. */
export async function recordExpiredLinks(db: Database | Transaction) {
  await db.execute(sql`
    with expired as (
      update identity.account_link set expiry_recorded = true
      where expires_at <= now() and not expiry_recorded
      returning id, kind, user_id, email, expires_at
    )
    insert into identity.admin_event (at, actor_kind, action, target_id, target, link_id)
    select expired.expires_at, 'automatic', case expired.kind when 'invite' then 'invite.expired' else 'password_link.expired' end,
      expired.user_id, coalesce(expired.email, target.email), expired.id
    from expired left join identity."user" target on target.id = expired.user_id
  `);
  await db.execute(sql`delete from identity.account_link where kind = 'password' and expires_at <= now() and expiry_recorded`);
}

type Row = typeof adminEvent.$inferSelect;
const dto = ({ id, at, actorKind, actor, action, target, details }: Row): AdminEvent =>
  ({ id, at: at.toISOString(), actorKind, actor, action, target, details });

const newest = [desc(adminEvent.at), desc(adminEvent.id)];

export async function accountEvents(tx: Database | Transaction, accountId: string, page = 1, size = ACCOUNT_EVENTS_PAGE): Promise<AdminEventPage> {
  const mine = eq(adminEvent.targetId, accountId);
  const [{ total }] = await tx.select({ total: count() }).from(adminEvent).where(mine);
  const rows = await tx.select().from(adminEvent).where(mine).orderBy(...newest).limit(size).offset((page - 1) * size);
  return { events: rows.map(dto), total };
}

const prefixes: Record<AdminEventFilter, string[]> = {
  accounts: ["account."], links: ["invite.", "password_link."], limits: ["group.", "account.limits", "account.group"], admin: ["admin."],
};
const filtered = (filter: AdminEventFilter) => ADMIN_ACTIONS.filter((action) =>
  prefixes[filter].some((prefix) => action.startsWith(prefix))
  && !(filter === "accounts" && prefixes.limits.includes(action)));

/** The cursor is the last event shown, as `<microseconds>.<id>`: a JavaScript date would lose part of the instant. */
function after(cursor: string): SQL {
  const match = /^(\d{1,17})\.(\d{1,15})$/.exec(cursor);
  if (!match) throw new ApiError(422, "VALIDATION_FAILED", "Revise os campos enviados.");
  return sql`((extract(epoch from ${adminEvent.at}) * 1000000)::bigint, ${adminEvent.id}) < (${match[1]}::bigint, ${match[2]}::bigint)`;
}

export async function searchEvents(
  tx: Database | Transaction, { account, filter, cursor }: { account?: string; filter?: AdminEventFilter; cursor?: string },
): Promise<AdminHistory> {
  const rows = await tx.select({
    event: adminEvent, position: sql<string>`(extract(epoch from ${adminEvent.at}) * 1000000)::bigint::text`,
  }).from(adminEvent).where(and(
    account ? sql`(strpos(coalesce(${adminEvent.target}, ''), ${account}) > 0 or strpos(coalesce(${adminEvent.actor}, ''), ${account}) > 0)` : undefined,
    filter ? inArray(adminEvent.action, filtered(filter)) : undefined,
    cursor ? after(cursor) : undefined,
  )).orderBy(...newest).limit(HISTORY_PAGE + 1);
  const page = rows.slice(0, HISTORY_PAGE);
  const last = page.at(-1);
  return { events: page.map(({ event }) => dto(event)), next: rows.length > HISTORY_PAGE && last ? `${last.position}.${last.event.id}` : null };
}
