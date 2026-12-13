import "server-only";
import type { ProductCalendar, ProductProjection, ProductSummary } from "@feito/core/product/port";
import { Temporal } from "@js-temporal/polyfill";
import { and, eq, exists, gt, inArray } from "drizzle-orm";
import { referenceDate } from "@feito/core/domain/preferences";
import { agendaDate, isActive, type Label } from "@feito/core/domain/product";
import { logger } from "@/server/logger";
import { countProjectionRead, setProductCacheSize } from "@/server/metrics";
import type { Transaction } from "./client";
import { productCache, usesLocalProductCache } from "./product-cache";
import { withProductReader, type ProductReader } from "./product-crypto";
import { mapRows, readLabelRecord, readPreferenceRecord, readProjectRecord, readTaskRecord, type ProductAccess } from "./product";
import { labels, preferences, projects, taskLabels, tasks, tenants } from "./schema";
import { withTenant } from "./tenant";
import { ensureWorkspace } from "./workspace";

const batchSize = 500;

function increment(counts: Map<string, number>, id: string) {
  counts.set(id, (counts.get(id) ?? 0) + 1);
}

async function loadSummary(
  tx: Transaction, reader: ProductReader, projection: ProductProjection, requestTime: Temporal.Instant,
) {
  let domainQueries = 0;
  const query = async <T>(read: PromiseLike<T>) => {
    domainQueries++;
    return read;
  };

  const projectRecords = await mapRows(await query(tx.select().from(projects)), (row) => readProjectRecord(reader, row));
  const withLabels = projection === "navigation" || projection === "labels";
  const labelRecords = withLabels
    ? await mapRows(await query(tx.select().from(labels)), (row) => readLabelRecord(reader, row)) : new Map<string, Label>();
  let calendar: ProductCalendar | undefined;
  if (projection === "navigation") {
    const [row] = await query(tx.select().from(preferences));
    if (!row) throw new Error("Preferências indisponíveis.");
    const { timezone } = await readPreferenceRecord(reader, row);
    calendar = { timezone, referenceDate: referenceDate(timezone, requestTime) };
  }

  const projectCounts = new Map<string, number>();
  const labelCounts = new Map<string, number>();
  let todayCount = 0;
  const projectIds = [...projectRecords.values()]
    .filter((item) => !item.data.archived && (projection !== "projects:active" || !item.isInbox))
    .map((item) => item.id);

  if (projection !== "projects:archived" && projectIds.length && (projection !== "labels" || labelRecords.size)) {
    const tagged = projection === "labels" ? exists(tx.select({ id: taskLabels.labelId }).from(taskLabels)
      .where(and(eq(taskLabels.tenantId, tasks.tenantId), eq(taskLabels.taskId, tasks.id)))) : undefined;
    let after: string | undefined;
    for (;;) {
      const rows: (typeof tasks.$inferSelect)[] = await query(tx.select().from(tasks)
        .where(and(inArray(tasks.projectId, projectIds), tagged, after ? gt(tasks.id, after) : undefined))
        .orderBy(tasks.id).limit(batchSize));
      const activeIds: string[] = [];
      for (const row of rows) {
        const task = await readTaskRecord(reader, row);
        if (!isActive(task)) continue;
        if (projection !== "labels") increment(projectCounts, task.projectId);
        const due = agendaDate(task.data);
        if (calendar && due && due <= calendar.referenceDate) todayCount++;
        if (withLabels && labelRecords.size) activeIds.push(task.id);
      }
      if (activeIds.length) {
        const links = await query(tx.select({ labelId: taskLabels.labelId }).from(taskLabels)
          .where(inArray(taskLabels.taskId, activeIds)));
        for (const { labelId } of links) increment(labelCounts, labelId);
      }
      if (rows.length < batchSize) break;
      after = rows.at(-1)!.id;
    }
  }

  return { summary: { projects: projectRecords, labels: labelRecords, projectCounts, labelCounts, todayCount }, calendar, domainQueries };
}

export async function readProductSummary<T>(
  access: ProductAccess, projection: ProductProjection, select: (summary: ProductSummary, calendar: ProductCalendar | undefined) => T,
) {
  const { db, keys, tenantId } = access;
  const start = performance.now();
  const requestTime = Temporal.Now.instant();
  const snapshot = { isolationLevel: "repeatable read", accessMode: "read only" } as const;
  const load = (tx: Transaction, at: Temporal.Instant) => withProductReader(tx, keys, tenantId, async (reader) => {
    const { summary, calendar, domainQueries } = await loadSummary(tx, reader, projection, at);
    return { data: select(summary, calendar), calendar, domainQueries };
  });
  const read = () => {
    if (usesLocalProductCache()) {
      return productCache.readLocal(access, projection, [], async () => {
        await ensureWorkspace({ db, keys, tenantId });
        return withTenant(db, tenantId, (tx) => load(tx, Temporal.Now.instant()), snapshot);
      });
    }
    return withTenant(db, tenantId, async (tx) => {
      const [tenant] = await tx.select({ revision: tenants.productRevision }).from(tenants).where(eq(tenants.id, tenantId));
      if (!tenant) return null;
      // Pin the revision and the projected data to the same committed database snapshot.
      return productCache.read(access, projection, tenant.revision, () => load(tx, requestTime),
        ({ calendar }) => !calendar || calendar.referenceDate === referenceDate(calendar.timezone, requestTime));
    }, snapshot);
  };

  let result = await read();
  if (!result) {
    await ensureWorkspace({ db, keys, tenantId });
    result = await read();
    if (!result) throw new Error("Conta indisponível.");
  }

  countProjectionRead(projection, result.cache);
  const cacheSize = productCache.size;
  setProductCacheSize(cacheSize.entries, cacheSize.bytes);
  logger.info({
    operation: "product_projection_read", projection, cache: result.cache,
    domainQueriesAvoided: result.cache === "hit" || result.cache === "coalesced" ? result.value.domainQueries : 0,
    durationMs: Math.round((performance.now() - start) * 100) / 100,
  });
  return result.value.data;
}
