import "server-only";
import { sql } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { accountActivity } from "@/server/db/schema";
import { errorDiagnostics } from "@/server/error-diagnostics";
import { logger } from "@/server/logger";

const INTERVAL_MS = 5 * 60_000;
const recorded = new Map<string, number>();

/**
 * Records the last access of an account, at most every 5 minutes. Runs after the request's transaction,
 * and a failure never reaches the request.
 */
export async function recordActivity(db: Database, userId: string) {
  const now = Date.now();
  if (now - (recorded.get(userId) ?? 0) < INTERVAL_MS) return;
  recorded.set(userId, now);
  try {
    await db.insert(accountActivity).values({ userId, lastSeenAt: sql`now()` })
      .onConflictDoUpdate({ target: accountActivity.userId, set: { lastSeenAt: sql`now()` } });
  } catch (error) {
    // The account may have been deleted meanwhile.
    recorded.delete(userId);
    logger.warn({ operation: "account_activity", code: "ACTIVITY_FAILED", error: errorDiagnostics(error) });
  }
}
