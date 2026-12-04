import "server-only";
import { userInfo } from "node:os";
import { removeDueObjects } from "@/server/attachments/cleanup";
import { createObjectStore } from "@/server/attachments/object-store";
import { ConfigurationError, readAttachmentConfig } from "@/server/crypto/config";
import { connectDatabase } from "@/server/db/client";
import { errorDiagnostics } from "@/server/error-diagnostics";
import { logger } from "@/server/logger";

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (command !== "cleanup" || rest.length) {
    process.stderr.write("Uso: pnpm attachments cleanup\n");
    process.exitCode = 1;
    return;
  }
  const operation = "attachments:cleanup";
  const operator = userInfo().uid;
  let close: (() => Promise<void>) | undefined;
  try {
    const config = readAttachmentConfig();
    if (!config) throw new ConfigurationError("ATTACHMENT_STORAGE_URL");
    const connection = connectDatabase("DOMAIN_DATABASE_URL", 1);
    close = connection.close;
    const removed = await removeDueObjects(connection.db, createObjectStore(config));
    logger.info({ operation, operator, outcome: "ok", removed });
  } catch (error) {
    if (error instanceof ConfigurationError) process.stderr.write(`${error.message}\n`);
    logger.error({ operation, operator, outcome: "failed", error: errorDiagnostics(error) });
    process.exitCode = 1;
  } finally {
    await close?.();
  }
}

main().catch(() => {
  process.stderr.write("Não foi possível executar a limpeza de anexos.\n");
  process.exitCode = 1;
});
