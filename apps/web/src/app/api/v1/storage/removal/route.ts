import "server-only";
import { previewAttachmentRemoval, removeCompletedAttachments } from "@/server/db/storage";
import { productRoute, readProductJson } from "@/server/http/product-route";
import { json, readQuery } from "@/server/http/route";
import { attachmentRemovalInput, attachmentRemovalQuery } from "@/validation/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = productRoute("/api/v1/storage/removal", "preview_attachment_removal", async (request, access) => {
  const { olderThanDays } = readQuery(request, attachmentRemovalQuery);
  return json(await previewAttachmentRemoval(access, olderThanDays));
});

export const POST = productRoute("/api/v1/storage/removal", "remove_completed_attachments", async (request, access) => {
  const { olderThanDays } = await readProductJson(request, attachmentRemovalInput);
  return json(await removeCompletedAttachments(access, olderThanDays));
});
