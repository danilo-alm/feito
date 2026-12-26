import "server-only";
import { adminRoute } from "@/server/http/admin-route";
import { json, readJson } from "@/server/http/route";
import { createGroup } from "@/server/services/admin";
import { createGroupInput } from "@/validation/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = adminRoute("/api/v1/admin/groups", "create_limit_group", async (request, { tx, actor }) =>
  json(await createGroup(tx, await readJson(request, createGroupInput), actor), 201));
