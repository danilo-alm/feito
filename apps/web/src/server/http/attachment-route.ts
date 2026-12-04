import "server-only";
import { attachmentUploadFields } from "@feito/core/domain/attachments";
import { attachmentUpload, entityId } from "@feito/core/validation/product";
import type { Attachments } from "@/server/attachments/runtime";
import type { ProductAccess } from "@/server/db/product";
import { notFound } from "@/server/errors";
import { getRuntime } from "@/server/runtime";
import { attachmentsUnavailable } from "@/server/services/attachments";
import { authorized } from "./product-route";
import { route, validate } from "./route";

/**
 * Attachment routes get access without the identity transaction that authorized them: transferring
 * a file may take minutes. The order keeps 401 and 404 ahead of the 503 of a missing storage.
 */
export function attachmentRoute(
  path: string, operation: string,
  handle: (request: Request, access: ProductAccess, attachments: Attachments, id: string) => Promise<Response>,
) {
  return route(path, operation, async (request, context: { params: Promise<{ id: string }> }) => {
    const access = await authorized(request, async (value) => value);
    const id = entityId.safeParse((await context.params).id);
    if (!id.success) throw notFound();
    const { attachments } = getRuntime();
    if (!attachments) throw attachmentsUnavailable();
    return handle(request, access, attachments, id.data);
  });
}

/** The file name travels percent-encoded in a header, which keeps it out of URLs and access logs. */
export const readUploadHeaders = ({ headers }: Request) => validate(attachmentUploadFields(headers), attachmentUpload);
