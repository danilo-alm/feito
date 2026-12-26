import "server-only";
import { adminIdRoute } from "@/server/http/admin-route";
import { noContent } from "@/server/http/product-route";
import { readJson } from "@/server/http/route";
import { deleteGroup, editGroup } from "@/server/services/admin";
import { groupPatch } from "@/validation/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const path = "/api/v1/admin/groups/{id}";

export const PATCH = adminIdRoute(path, "edit_limit_group", async (request, { tx, actor }, id) => {
  await editGroup(tx, id, await readJson(request, groupPatch), actor);
  return noContent();
});

export const DELETE = adminIdRoute(path, "delete_limit_group", async (_request, { tx, actor }, id) => {
  await deleteGroup(tx, id, actor);
  return noContent();
});
