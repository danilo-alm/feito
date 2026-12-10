import "server-only";
import { setAttachmentRetention } from "@/server/db/storage";
import { productRoute, readProductJson } from "@/server/http/product-route";
import { json } from "@/server/http/route";
import { attachmentRetentionInput } from "@/validation/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PUT = productRoute("/api/v1/storage/retention", "set_attachment_retention", async (request, access) => {
  const { days } = await readProductJson(request, attachmentRetentionInput);
  await setAttachmentRetention(access, days);
  return json({ retentionDays: days });
});
