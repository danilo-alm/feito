import { attachmentAccess, attachmentRoute, readUploadHeaders } from "@/server/http/attachment-route";
import { json } from "@/server/http/route";
import { listTaskAttachments, uploadAttachment } from "@/server/services/attachments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = attachmentRoute("/api/v1/tasks/{id}/attachments", "task_attachments", async (_request, access, attachments, id) =>
  json({
    ...await listTaskAttachments(access, attachments, id), maxBytes: access.limits.fileBytes, ...(!access.limits.attachments && { disabled: true }),
  }));

export const POST = attachmentRoute("/api/v1/tasks/{id}/attachments", "upload_attachment", async (request, access, attachments, id) =>
  json(await uploadAttachment(request, access, attachments, id, readUploadHeaders(request),
    () => attachmentAccess(request)), 201));
