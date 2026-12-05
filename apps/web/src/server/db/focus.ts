import "server-only";
import { Temporal } from "@js-temporal/polyfill";
import { and, eq, inArray } from "drizzle-orm";
import type { FocusSession } from "@feito/core/domain/focus";
import type { FocusContext, FocusWrite } from "@feito/core/product/port";
import { focusSessionPayload } from "@feito/core/validation/focus";
import { ApiError, notFound } from "@/server/errors";
import type { Transaction } from "./client";
import { writeDesktopRevision } from "./desktop-journal";
import { DesktopWriteOutcome, readDesktopReceipt, writeDesktopReceipt } from "./desktop-sync";
import type { ProductAccess } from "./product";
import { focusContext, productEncoder } from "./product-encoder";
import { withDekWrite, withProductReader, type OpenDek, type ProductReader } from "./product-crypto";
import { focusSessions, tenants } from "./schema";
import { advanceProductRevision, lockTenant, withTenant } from "./tenant";
import { ensureWorkspace } from "./workspace";

const readOnlySnapshot = { isolationLevel: "repeatable read", accessMode: "read only" } as const;

export async function readFocusRecord(reader: ProductReader, row: typeof focusSessions.$inferSelect): Promise<FocusSession> {
  return { id: row.id, revision: row.revision, data: await reader(row, focusContext(row), focusSessionPayload) };
}

export async function readFocusRecords(tx: Transaction, reader: ProductReader, ids?: string[]) {
  if (ids?.length === 0) return [];
  const rows = await tx.select().from(focusSessions).where(ids ? inArray(focusSessions.id, ids) : undefined);
  const sessions: FocusSession[] = [];
  for (const row of rows) sessions.push(await readFocusRecord(reader, row));
  return sessions;
}

export async function readFocusSessions({ db, keys, tenantId, initial }: ProductAccess) {
  await ensureWorkspace({ db, keys, tenantId, initial });
  return withTenant(db, tenantId, (tx) => withProductReader(tx, keys, tenantId, (reader) => readFocusRecords(tx, reader)),
    readOnlySnapshot);
}

type Snapshot = { revision: number; context?: FocusContext; error?: ApiError };

async function readSnapshot(access: ProductAccess, sessionId: string | null): Promise<Snapshot> {
  const { db, keys, tenantId, desktopOperation } = access;
  return withTenant(db, tenantId, async (tx) => {
    if (desktopOperation) {
      const replay = await readDesktopReceipt(tx, desktopOperation);
      if (replay) throw replay;
    }
    const [tenant] = await tx.select({ revision: tenants.productRevision }).from(tenants).where(eq(tenants.id, tenantId));
    if (!tenant) throw new Error("Conta indisponível.");
    const context = await withProductReader(tx, keys, tenantId, async (reader) => {
      const [row] = sessionId === null ? [] : await tx.select().from(focusSessions).where(eq(focusSessions.id, sessionId));
      if (sessionId !== null && !row) return undefined;
      const activeRows = await tx.select().from(focusSessions).where(eq(focusSessions.active, true));
      const active: FocusSession[] = [];
      for (const other of activeRows) if (other.id !== sessionId) active.push(await readFocusRecord(reader, other));
      const now = desktopOperation ? Temporal.Instant.from(desktopOperation.authoredAt) : Temporal.Now.instant();
      return { session: row && await readFocusRecord(reader, row), active, now: now.toString() } satisfies FocusContext;
    });
    return context ? { revision: tenant.revision, context } : { revision: tenant.revision, error: notFound() };
  }, readOnlySnapshot);
}

type Outcome<T> = { value: T; write: Omit<FocusWrite<T>, "value"> } | { error: ApiError };

/**
 * Plans the write on a read snapshot, then commits only if the product revision did not move,
 * the same way product mutations do. Queued operations keep their receipts.
 */
export async function mutateFocus<T>(
  access: ProductAccess, sessionId: string | null, apply: (context: FocusContext) => FocusWrite<T>,
): Promise<T> {
  const { db, keys, tenantId, initial, desktopOperation } = access;
  await ensureWorkspace({ db, keys, tenantId, initial });
  for (;;) {
    const snapshot = await readSnapshot(access, sessionId);
    let outcome: Outcome<T>;
    try {
      if (snapshot.error) throw snapshot.error;
      const { value, ...write } = apply(snapshot.context!);
      outcome = { value, write };
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      outcome = { error };
    }
    const upsert = "write" in outcome ? outcome.write.upsert ?? [] : [];
    const remove = "write" in outcome ? outcome.write.remove : undefined;
    const changed = [...upsert.map(({ id }) => id), ...remove ? [remove.id] : []];
    if (!changed.length && !desktopOperation) {
      if ("error" in outcome) throw outcome.error;
      return outcome.value;
    }

    const commit = async (tx: Transaction, version?: number, dek?: OpenDek, lockedTenant?: typeof tenants.$inferSelect) => {
      const tenant = lockedTenant ?? await lockTenant(tx, tenantId);
      if (tenant.productRevision !== snapshot.revision) return null;
      if (desktopOperation) {
        const replay = await readDesktopReceipt(tx, desktopOperation);
        if (replay) return replay;
        await writeDesktopReceipt(tx, tenantId, desktopOperation, "error" in outcome ? outcome.error.code : null);
        if ("error" in outcome) return new DesktopWriteOutcome(outcome.error.code);
      }
      if ("error" in outcome) throw outcome.error;
      if (!changed.length) return outcome;
      for (const session of upsert) {
        if (!dek || version === undefined) throw new Error("Reserva criptográfica indisponível.");
        const { id, ...encrypted } = productEncoder(tenantId, version, dek.key).focusSession(session);
        if (session.revision > 1) await tx.update(focusSessions).set(encrypted).where(eq(focusSessions.id, id));
        else {
          const inserted = await tx.insert(focusSessions).values({ tenantId, id, ...encrypted })
            .onConflictDoNothing().returning({ id: focusSessions.id });
          if (!inserted.length) throw new ApiError(409, "DESKTOP_ID_UNAVAILABLE", "O identificador já foi usado.");
        }
      }
      if (remove) {
        await tx.delete(focusSessions).where(and(eq(focusSessions.id, remove.id), eq(focusSessions.revision, remove.revision)));
      }
      await writeDesktopRevision(tx, tenantId, tenant.productRevision + 1, { focusSessions: changed });
      await advanceProductRevision(tx, tenant);
      return outcome;
    };
    const result = upsert.length
      ? await withDekWrite(db, keys, tenantId, upsert.length, commit)
      : await withTenant(db, tenantId, commit);
    if (result instanceof DesktopWriteOutcome) throw result;
    if (result) {
      if ("error" in result) throw result.error;
      return result.value;
    }
  }
}
