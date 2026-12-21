import "server-only";
import { adminRoute } from "@/server/http/admin-route";
import { json, readJson } from "@/server/http/route";
import { createInvite } from "@/server/services/account-links";
import { createInviteInput } from "@/validation/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = adminRoute("/api/v1/admin/invites", "create_invite", async (request, { tx, actor }) =>
  json(await createInvite(tx, await readJson(request, createInviteInput), actor), 201));
