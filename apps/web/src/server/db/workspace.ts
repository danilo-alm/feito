import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { inboxName } from "@feito/core/domain/product";
import { defaultLocale, defaultPreferences } from "@feito/core/domain/preferences";
import { starterContent, starterCounts } from "@feito/core/product/starter";
import type { Locale } from "@feito/core/types";
import type { KeyConfig } from "@/server/crypto/config";
import { PAYLOAD_VERSION, sealPayload, wrapDek } from "@/server/crypto/envelope";
import type { PayloadContext } from "@/server/crypto/envelope";
import { preferences as preferencesSchema, type Preferences } from "@feito/core/validation/preferences";
import type { Database, Transaction } from "./client";
import { writeDesktopRevision } from "./desktop-journal";
import { desktopClock, DesktopWriteOutcome, readDesktopReceipt, writeDesktopReceipt, type DesktopOperation } from "./desktop-sync";
import { decodeProduct, reserveKek, useDek, withDekWrite } from "./product-crypto";
import { insertProduct, productEncoder } from "./product-encoder";
import { dekUsage, desktopPreferenceClocks, preferences, projects, tenantKeys, tenants } from "./schema";
import { advanceProductRevision, lockTenant, withTenant } from "./tenant";

export type WorkspaceAccess = {
  db: Database;
  keys: KeyConfig;
  tenantId: string;
  /** Language chosen for the account, used only when the first access creates the workspace. */
  initialLocale?: Locale;
};

export function preferenceContext(row: Pick<typeof preferences.$inferSelect,
  "tenantId" | "dekVersion" | "payloadVersion" | "revision">): PayloadContext {
  return { ...row, type: "preferences", id: row.tenantId, links: [] };
}

export async function bootstrapWorkspace<T>(
  db: Database, keys: KeyConfig, tenantId: string, additionalWrites: number,
  run: (tx: Transaction, tenant: typeof tenants.$inferSelect, key: Buffer, inboxId: string) => Promise<T>,
  locale: Locale = defaultLocale,
) {
  const kekVersion = keys.activeVersion;
  await reserveKek(db, kekVersion);

  return withTenant(db, tenantId, async (tx) => {
    const version = 1;
    const [created] = await tx.insert(tenants).values({ id: tenantId, activeDekVersion: version })
      .onConflictDoNothing().returning({ id: tenants.id });
    if (!created) return null;
    const tenant = await lockTenant(tx, tenantId);

    const dek = randomBytes(32);
    try {
      const envelope = { tenantId, version, kekVersion };
      await tx.insert(tenantKeys).values({ ...envelope, ...wrapDek(keys, envelope, dek) });
      // A new, unpublished DEK is discarded on rollback and is never used again.
      await tx.insert(dekUsage).values({ tenantId, dekVersion: version, invocations: 2 + additionalWrites });

      const metadata = { tenantId, dekVersion: version, payloadVersion: PAYLOAD_VERSION, revision: 1 };
      await tx.insert(preferences).values({
        ...metadata,
        ...sealPayload(dek, preferenceContext(metadata), { ...defaultPreferences, locale }),
      });
      const inbox = { ...metadata, id: randomUUID(), isInbox: true };
      await tx.insert(projects).values({
        ...inbox,
        ...sealPayload(dek, {
          ...metadata, type: "project", id: inbox.id, links: [inbox.isInbox],
        }, {
          name: inboxName,
          description: "",
          archived: false,
          view: { layout: "list", sortMode: "manual", showCompleted: false },
        }),
      });
      return { value: await run(tx, tenant, dek, inbox.id) };
    } finally {
      dek.fill(0);
    }
  });
}

/** The first access creates the workspace of the account, already with the initial content. */
export async function ensureWorkspace({ db, keys, tenantId, initialLocale = defaultLocale }: WorkspaceAccess) {
  const exists = await withTenant(db, tenantId, async (tx) => {
    const [tenant] = await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, tenantId));
    return !!tenant;
  });
  if (exists) return;
  const writes = starterCounts.projects + starterCounts.sections + starterCounts.tasks;
  await bootstrapWorkspace(db, keys, tenantId, writes, (tx, tenant, key, inboxId) => insertProduct(
    tx, tenantId, productEncoder(tenantId, tenant.activeDekVersion, key),
    starterContent(inboxId, { locale: initialLocale, timezone: defaultPreferences.timezone }, randomUUID),
  ), initialLocale);
}

async function preferenceRow(tx: Transaction, tenantId: string) {
  const [row] = await tx.select().from(preferences).where(eq(preferences.tenantId, tenantId));
  if (!row) throw new Error("Preferências indisponíveis.");
  return row;
}

async function readPreferences(tx: Transaction, keys: KeyConfig, row: typeof preferences.$inferSelect) {
  return useDek(tx, keys, row.tenantId, row.dekVersion, async (dek) =>
    decodeProduct(dek, preferenceContext(row), row, preferencesSchema));
}

export function readWorkspace(db: Database, keys: KeyConfig, tenantId: string) {
  return withTenant(db, tenantId, async (tx) => {
    const [inbox] = await tx.select({ id: projects.id }).from(projects)
      .where(and(eq(projects.tenantId, tenantId), eq(projects.isInbox, true)));
    if (!inbox) throw new Error("Entrada indisponível.");
    return {
      inboxProjectId: inbox.id,
      preferences: await readPreferences(tx, keys, await preferenceRow(tx, tenantId)),
    };
  });
}

export async function persistPreferences(
  db: Database, keys: KeyConfig, tenantId: string, patch: Partial<Preferences>, desktopOperation?: DesktopOperation,
) {
  if (desktopOperation) {
    const replay = await withTenant(db, tenantId, (tx) => readDesktopReceipt(tx, desktopOperation));
    if (replay) throw replay;
  } else if (!Object.keys(patch).length) return (await readWorkspace(db, keys, tenantId)).preferences;

  const result = await withDekWrite(db, keys, tenantId, 1, async (tx, version, dek, tenant) => {
    if (desktopOperation) {
      const replay = await readDesktopReceipt(tx, desktopOperation);
      if (replay) return replay;
    }
    const [metadata] = await tx.select({ clocks: desktopPreferenceClocks.clocks }).from(desktopPreferenceClocks);
    const clocks = metadata?.clocks ?? {};
    const clock = desktopClock(desktopOperation?.authoredAt ?? new Date().toISOString(), desktopOperation?.id);
    const accepted = { ...patch };
    for (const field of ["theme", "timezone", "locale", "todayLayout", "upcomingLayout", "lightTheme", "darkTheme", "accent", "todayTimeline"] as const) {
      if (accepted[field] === undefined) continue;
      if (clock > (clocks[field] ?? "")) clocks[field] = clock;
      else if (desktopOperation) delete accepted[field];
    }
    if (desktopOperation) {
      const ignoredReason = Object.keys(accepted).length ? null : "DESKTOP_EDIT_SUPERSEDED";
      await writeDesktopReceipt(tx, tenantId, desktopOperation, ignoredReason);
      if (ignoredReason) return new DesktopWriteOutcome(ignoredReason);
    }
    const row = await preferenceRow(tx, tenantId);
    const current = row.dekVersion === version
      ? await decodeProduct(dek, preferenceContext(row), row, preferencesSchema)
      : await readPreferences(tx, keys, row);
    const updated = { ...current, ...accepted };
    await writePreferences(tx, tenantId, version, dek.key, row.revision + 1, updated);
    await tx.insert(desktopPreferenceClocks).values({ tenantId, clocks }).onConflictDoUpdate({
      target: desktopPreferenceClocks.tenantId, set: { clocks },
    });
    await writeDesktopRevision(tx, tenantId, tenant.productRevision + 1, { preferences: true });
    await advanceProductRevision(tx, tenant);
    return updated;
  });
  if (result instanceof DesktopWriteOutcome) throw result;
  return result;
}


export async function writePreferences(
  tx: Transaction, tenantId: string, version: number, key: Buffer, revision: number, value: Preferences,
) {
  const metadata = { dekVersion: version, payloadVersion: PAYLOAD_VERSION, revision };
  await tx.update(preferences).set({
    ...metadata,
    ...sealPayload(key, preferenceContext({ tenantId, ...metadata }), value),
  }).where(eq(preferences.tenantId, tenantId));
}
