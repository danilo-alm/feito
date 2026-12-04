import { renameAttachmentInput } from "@feito/core/validation/product";
import { attachmentDto, deleteAttachment, renameAttachment } from "@/server/db/attachments";
import { attachmentRoute } from "@/server/http/attachment-route";
import { noContent, readProductJson } from "@/server/http/product-route";
import { json } from "@/server/http/route";

export const runtime = "nodejs";

export const PATCH = attachmentRoute("/api/v1/attachments/{id}", "rename_attachment", async (request, access, _attachments, id) => {
  const { name, revision } = await readProductJson(request, renameAttachmentInput);
  return json(attachmentDto(await renameAttachment(access, id, name, revision)));
});

export const DELETE = attachmentRoute("/api/v1/attachments/{id}", "delete_attachment", async (_request, access, _attachments, id) => {
  await deleteAttachment(access, id);
  return noContent();
});
