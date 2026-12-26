import "server-only";
import { eq, sql } from "drizzle-orm";
import { effectiveLimits } from "@feito/core/admin";
import type { AccountLimits } from "@feito/core/types";
import type { Database, Transaction } from "@/server/db/client";
import { limitGroup, user } from "@/server/db/schema";
import { ApiError } from "@/server/errors";

const columns = {
  attachments: limitGroup.attachments, storageBytes: limitGroup.storageBytes, fileBytes: limitGroup.fileBytes,
  mcp: limitGroup.mcp, publicLinks: limitGroup.publicLinks,
};

/** An account without a group follows the one for new accounts. */
const select = (db: Database | Transaction) => db.select({ enabled: user.enabled, overrides: user.limitOverrides, group: columns }).from(user)
  .innerJoin(limitGroup, sql`${limitGroup.id} = ${user.groupId} OR (${user.groupId} IS NULL AND ${limitGroup.isDefault})`);

export async function accountLimits(
  tx: Database | Transaction, userId: string, maxFileBytes = Number.MAX_SAFE_INTEGER,
): Promise<AccountLimits> {
  const [row] = await select(tx).where(eq(user.id, userId));
  if (!row) throw new Error("Limites da conta indisponíveis.");
  return effectiveLimits(row.group, row.overrides, maxFileBytes);
}

/** A public page opens while its account is enabled and may have public links. */
export async function publicLinksAllowed(db: Database, tenantId: string) {
  const [row] = await select(db).where(eq(user.tenantId, tenantId));
  return !!row?.enabled && ({ ...row.group, ...row.overrides }).publicLinks;
}

export const publicLinksDisabled = () =>
  new ApiError(403, "PUBLIC_LINKS_DISABLED", "Quem administra esta instalação desligou os links públicos nesta conta.");
export const attachmentsDisabled = () =>
  new ApiError(403, "ATTACHMENTS_DISABLED", "Quem administra esta instalação desligou o envio de anexos nesta conta.");
export const storageFull = (limitBytes: number) =>
  new ApiError(413, "ATTACHMENT_STORAGE_FULL", "O anexo não cabe no espaço desta conta. Libere espaço em Conta ou fale com quem administra.", { limitBytes });
