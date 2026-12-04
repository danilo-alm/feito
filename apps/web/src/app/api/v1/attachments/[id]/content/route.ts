import { z } from "zod";
import { attachmentRoute } from "@/server/http/attachment-route";
import { readQuery } from "@/server/http/route";
import { attachmentContent } from "@/server/services/attachments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const contentQuery = z.strictObject({ download: z.literal("1").optional() });

export const GET = attachmentRoute("/api/v1/attachments/{id}/content", "attachment_content", async (request, access, attachments, id) => {
  const { download } = readQuery(request, contentQuery);
  return attachmentContent(request, access, attachments, id, download === "1");
});
