import "server-only";
import { readAttachmentStorage } from "@/server/db/storage";
import { productRoute } from "@/server/http/product-route";
import { accountLimits } from "@/server/services/limits";
import { json } from "@/server/http/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = productRoute("/api/v1/storage", "read_attachment_storage", async (_request, access, session, tx) =>
  json(await readAttachmentStorage(access, await accountLimits(tx, session.id))));
