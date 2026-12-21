import "server-only";
import { adminIdRoute } from "@/server/http/admin-route";
import { noContent } from "@/server/http/product-route";
import { cancelInvite } from "@/server/services/account-links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const DELETE = adminIdRoute("/api/v1/admin/invites/{id}", "cancel_invite", async (_request, { tx, actor }, id) => {
  await cancelInvite(tx, id, actor);
  return noContent();
});
