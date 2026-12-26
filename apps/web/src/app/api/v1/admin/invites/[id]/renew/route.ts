import "server-only";
import { adminIdRoute } from "@/server/http/admin-route";
import { json } from "@/server/http/route";
import { renewInvite } from "@/server/services/account-links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = adminIdRoute("/api/v1/admin/invites/{id}/renew", "renew_invite", async (_request, { tx, actor }, id) =>
  json(await renewInvite(tx, id, actor), 201));
