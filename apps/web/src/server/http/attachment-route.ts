import "server-only";
import { attachmentUploadFields } from "@feito/core/domain/attachments";
import { attachmentUpload, entityId } from "@feito/core/validation/product";
import type { Attachments } from "@/server/attachments/runtime";
import type { AccountLimits } from "@feito/core/types";
import type { ProductAccess } from "@/server/db/product";
import { notFound } from "@/server/errors";
import { getRuntime } from "@/server/runtime";
import { accountLimits } from "@/server/services/limits";
import { authorized } from "./product-route";
import { route, validate } from "./route";

export type AttachmentAccess = ProductAccess & { limits: AccountLimits };

/** The account of the session, with its limits as they are now. */
export function attachmentAccess(request: Request): Promise<AttachmentAccess> {
  return authorized(request, async (access, session, tx) => ({
    ...access, limits: await accountLimits(tx, session.id, getRuntime().attachments.maxBytes),
  }));
}

/**
 * Attachment routes get access without the identity transaction that authorized them: transferring
 * a file may take minutes.
 */
export function attachmentRoute(
  path: string, operation: string,
  handle: (request: Request, access: AttachmentAccess, attachments: Attachments, id: string) => Promise<Response>,
) {
  return route(path, operation, async (request, context: { params: Promise<{ id: string }> }) => {
    const access = await attachmentAccess(request);
    const id = entityId.safeParse((await context.params).id);
    if (!id.success) throw notFound();
    return handle(request, access, getRuntime().attachments, id.data);
  });
}

/** The file name travels percent-encoded in a header, which keeps it out of URLs and access logs. */
export const readUploadHeaders = ({ headers }: Request) => validate(attachmentUploadFields(headers), attachmentUpload);
