import "server-only";
import type { AttachmentConfig, KeyConfig } from "@/server/crypto/config";
import { originalSize } from "@/server/crypto/attachment";
import type { Database } from "@/server/db/client";
import { runStorageJobs } from "@/server/db/storage";
import { errorDiagnostics } from "@/server/error-diagnostics";
import { logger } from "@/server/logger";
import { removeDueObjects } from "./cleanup";
import { createObjectStore } from "./object-store";

const CLEANUP_INTERVAL_MS = 5 * 60_000;
// The removal rule counts whole days, so once an hour reaches each day soon after it starts.
const RETENTION_INTERVAL_MS = 60 * 60_000;

export function createAttachments(db: Database, keys: KeyConfig, config: AttachmentConfig) {
  const store = createObjectStore(config);
  let running: Promise<void> | undefined;
  let retainedAt = 0;

  async function storageJobs() {
    const operation = "attachment_storage";
    const retention = Date.now() - retainedAt >= RETENTION_INTERVAL_MS;
    try {
      const { measured, removed } = await runStorageJobs(db, keys, { size: store.size, original: originalSize, retention });
      if (retention) retainedAt = Date.now();
      if (measured || removed) logger.info({ operation, measured, removed });
    } catch (error) {
      logger.error({ operation, code: "ATTACHMENT_STORAGE_FAILED", error: errorDiagnostics(error) });
    }
  }

  async function cleanUp() {
    const operation = "attachment_cleanup";
    try {
      const removed = await removeDueObjects(db, store);
      if (removed) logger.info({ operation, removed });
    } catch (error) {
      logger.error({ operation, code: "ATTACHMENT_CLEANUP_FAILED", error: errorDiagnostics(error) });
    }
  }

  const timer = setInterval(() => {
    running ??= storageJobs().then(cleanUp).finally(() => { running = undefined; });
  }, CLEANUP_INTERVAL_MS);
  timer.unref();

  return {
    store,
    maxBytes: config.maxBytes,
    async close() {
      clearInterval(timer);
      await running;
    },
  };
}

export type Attachments = ReturnType<typeof createAttachments>;
