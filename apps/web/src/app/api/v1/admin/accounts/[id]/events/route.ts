import "server-only";
import { adminIdRoute } from "@/server/http/admin-route";
import { json, readQuery } from "@/server/http/route";
import { accountEvents } from "@/server/services/admin-events";
import { eventPageQuery } from "@/validation/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = adminIdRoute("/api/v1/admin/accounts/{id}/events", "admin_account_events", async (request, { tx }, id) =>
  json(await accountEvents(tx, id, readQuery(request, eventPageQuery).page)));
