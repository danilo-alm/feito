import "server-only";
import { withAdmin } from "@/server/http/admin-route";
import { json, route } from "@/server/http/route";
import { getRuntime } from "@/server/runtime";
import { readInstallation, readInstallationDatabase } from "@/server/services/installation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route("/api/v1/admin/installation", "admin_installation", async (request) => {
  const known = await withAdmin(request, ({ tx }) => readInstallationDatabase(tx));
  return json(await readInstallation(known, getRuntime().attachments.store));
});
