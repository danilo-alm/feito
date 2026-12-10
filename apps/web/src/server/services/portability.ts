import "server-only";
import type { ProductAccess } from "@/server/db/product";
import type { RestoreOptions } from "@feito/core/types";
import { describeDestination, restoreDocument } from "@/server/db/portability";
import { countsFor } from "@/server/portability/document";
import {
  checkPreviewToken, fileDigest, invalidImport, makePreviewToken, receiptFingerprint,
} from "@/server/portability/token";
import { parseDocument } from "@/server/portability/validate";

export async function previewImport(
  access: ProductAccess, sessionId: string, operationId: string, secret: string, file: Uint8Array,
) {
  const parsed = parseDocument(file);
  const destination = await describeDestination(access, parsed.document);
  const token = parsed.document
    ? makePreviewToken(secret, { sessionId, operationId, tenantId: access.tenantId, digest: fileDigest(file) })
    : { previewToken: null, expiresAt: null };
  return {
    schemaVersion: parsed.schemaVersion,
    counts: parsed.document ? countsFor(parsed.document) : null,
    errors: parsed.errors,
    destination,
    ...token,
  };
}

export async function confirmImport(
  access: ProductAccess, sessionId: string, operationId: string, token: string, secret: string, file: Uint8Array,
  options: RestoreOptions,
) {
  const binding = { sessionId, operationId, tenantId: access.tenantId, digest: fileDigest(file) };
  checkPreviewToken(token, secret, binding);
  const parsed = parseDocument(file);
  if (!parsed.document) throw invalidImport(parsed.errors);
  return restoreDocument(access, parsed.document, options, operationId, receiptFingerprint(secret, binding));
}
