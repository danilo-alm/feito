import "server-only";
import { createAttachments } from "@/server/attachments/runtime";
import {
  ConfigurationError, hasSecret, readAttachmentConfig, readAuthConfig, readKeyConfig, readPortabilityConfig,
} from "@/server/crypto/config";
import { connectDatabase } from "@/server/db/client";
import { createProductEvents } from "@/server/db/product-events";

function startRuntime() {
  const config = readAuthConfig();
  const keys = readKeyConfig();
  const portability = readPortabilityConfig();
  if (portability.previewSecret === config.secret
    || [...keys.keys.values()].some((key) => key.toString("base64") === portability.previewSecret)) {
    throw new ConfigurationError("IMPORT_PREVIEW_SECRET");
  }
  const attachmentConfig = readAttachmentConfig();
  const identity = connectDatabase("AUTH_DATABASE_URL", 8);
  const domain = connectDatabase("DOMAIN_DATABASE_URL", 8);
  // Without this credential the server runs as before, and the administration is only in the terminal.
  const admin = hasSecret("IDENTITY_ADMIN_DATABASE_URL") ? connectDatabase("IDENTITY_ADMIN_DATABASE_URL", 4) : undefined;
  const productEvents = createProductEvents();
  const attachments = createAttachments(domain.db, keys, attachmentConfig);
  const store = { config, administration: !!admin, maxFileBytes: attachmentConfig.maxBytes };
  return {
    productEvents,
    identity: { ...store, db: identity.db },
    /** Same accounts, with the credential that manages them. Only the administration and account links use it. */
    admin: admin && { ...store, db: admin.db },
    db: domain.db,
    keys,
    portability,
    attachments,
    close: () => Promise.all([attachments.close(), identity.close(), domain.close(), admin?.close(), productEvents.close()]),
  };
}

// One set of pools per Node process, including across dev module reloads.
const processState = globalThis as typeof globalThis & { feitoRuntime?: ReturnType<typeof startRuntime> };
export function getRuntime() {
  return processState.feitoRuntime ??= startRuntime();
}
