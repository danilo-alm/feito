import "server-only";
import { adminIdRoute } from "@/server/http/admin-route";
import { noContent } from "@/server/http/product-route";
import { lockAccountById, signOutAccount } from "@/server/services/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = adminIdRoute("/api/v1/admin/accounts/{id}/sign-out", "sign_out_account", async (_request, { tx, actor }, id) => {
  await signOutAccount(tx, await lockAccountById(tx, id), actor);
  return noContent();
});
