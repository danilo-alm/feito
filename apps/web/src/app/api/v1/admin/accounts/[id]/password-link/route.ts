import "server-only";
import { adminIdRoute } from "@/server/http/admin-route";
import { json } from "@/server/http/route";
import { createPasswordLink } from "@/server/services/account-links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = adminIdRoute("/api/v1/admin/accounts/{id}/password-link", "create_password_link", async (_request, { tx, actor }, id) =>
  json(await createPasswordLink(tx, id, actor), 201));
