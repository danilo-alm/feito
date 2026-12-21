import "server-only";
import { adminRoute } from "@/server/http/admin-route";
import { json, readJson } from "@/server/http/route";
import { recordExpiredLinks, searchEvents } from "@/server/services/admin-events";
import { eventSearch } from "@/validation/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A POST so that the e-mail searched for stays out of the address and of the access logs. */
export const POST = adminRoute("/api/v1/admin/events", "admin_history", async (request, { tx }) => {
  const search = await readJson(request, eventSearch);
  await recordExpiredLinks(tx);
  return json(await searchEvents(tx, search));
});
