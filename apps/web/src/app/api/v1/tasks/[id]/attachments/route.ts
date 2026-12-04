import { attachmentRoute, readUploadHeaders } from "@/server/http/attachment-route";
import { authorized } from "@/server/http/product-route";
import { json } from "@/server/http/route";
import { listTaskAttachments, uploadAttachment } from "@/server/services/attachments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = attachmentRoute("/api/v1/tasks/{id}/attachments", "task_attachments", async (_request, access, attachments, id) =>
  json(await listTaskAttachments(access, attachments, id)));

export const POST = attachmentRoute("/api/v1/tasks/{id}/attachments", "upload_attachment", async (request, access, attachments, id) =>
  json(await uploadAttachment(request, access, attachments, id, readUploadHeaders(request),
    () => authorized(request, async (current) => current)), 201));
