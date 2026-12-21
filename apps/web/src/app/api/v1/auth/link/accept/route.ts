import "server-only";
import { administration } from "@/server/http/admin-route";
import { json, readJson, requireOrigin, route } from "@/server/http/route";
import { acceptLink } from "@/server/services/account-links";
import { acceptLinkInput } from "@/validation/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route("/api/v1/auth/link/accept", "accept_account_link", async (request) => {
  const store = administration();
  requireOrigin(request, store.config.origin);
  return json(await acceptLink(store, await readJson(request, acceptLinkInput), request.headers));
});
