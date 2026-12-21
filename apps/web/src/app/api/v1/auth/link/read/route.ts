import "server-only";
import { administration } from "@/server/http/admin-route";
import { json, readJson, requireOrigin, route } from "@/server/http/route";
import { readLink } from "@/server/services/account-links";
import { readLinkInput } from "@/validation/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The token travels in the body, which no access log records. */
export const POST = route("/api/v1/auth/link/read", "read_account_link", async (request) => {
  const store = administration();
  requireOrigin(request, store.config.origin);
  return json(await readLink(store, (await readJson(request, readLinkInput)).token));
});
