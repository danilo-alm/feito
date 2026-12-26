import "server-only";
import { adminRoute } from "@/server/http/admin-route";
import { json } from "@/server/http/route";
import { getRuntime } from "@/server/runtime";
import { readOverview } from "@/server/services/admin";
import { version } from "@/server/services/installation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminRoute("/api/v1/admin/overview", "admin_overview", async (_request, { tx }) =>
  json(await readOverview(tx, { maxFileBytes: getRuntime().attachments.maxBytes, version })));
