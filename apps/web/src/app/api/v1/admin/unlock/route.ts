import "server-only";
import { json, readJson, requireOrigin, route } from "@/server/http/route";
import { administration, unlockAdministration } from "@/server/http/admin-route";
import { unlockInput } from "@/validation/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route("/api/v1/admin/unlock", "unlock_admin", async (request) => {
  requireOrigin(request, administration().config.origin);
  const { password } = await readJson(request, unlockInput);
  return json(await unlockAdministration(request, password));
});
