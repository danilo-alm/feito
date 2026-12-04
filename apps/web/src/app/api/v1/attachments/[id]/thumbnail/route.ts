import { attachmentThumbnailInput } from "@feito/core/validation/product";
import { attachmentDto, setAttachmentThumbnail } from "@/server/db/attachments";
import { attachmentRoute } from "@/server/http/attachment-route";
import { readProductJson } from "@/server/http/product-route";
import { json } from "@/server/http/route";

export const runtime = "nodejs";

export const PUT = attachmentRoute("/api/v1/attachments/{id}/thumbnail", "set_attachment_thumbnail", async (request, access, _attachments, id) => {
  const { thumbnail } = await readProductJson(request, attachmentThumbnailInput);
  return json(attachmentDto(await setAttachmentThumbnail(access, id, thumbnail)));
});
