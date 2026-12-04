import "server-only";
import type { AttachmentConfig } from "@/server/crypto/config";
import type { Database } from "@/server/db/client";
import { errorDiagnostics } from "@/server/error-diagnostics";
import { logger } from "@/server/logger";
import { removeDueObjects } from "./cleanup";
import { createObjectStore } from "./object-store";

const CLEANUP_INTERVAL_MS = 5 * 60_000;

export function createAttachments(db: Database, config: AttachmentConfig) {
  const store = createObjectStore(config);
  let running: Promise<void> | undefined;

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
    running ??= cleanUp().finally(() => { running = undefined; });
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
