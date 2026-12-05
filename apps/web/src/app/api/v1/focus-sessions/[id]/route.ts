import "server-only";
import { noContent, productIdRoute, readProductJson } from "@/server/http/product-route";
import { json, readQuery } from "@/server/http/route";
import { deleteFocus, editFocus, getFocusSession } from "@/server/services/focus";
import { editFocusInput } from "@feito/core/validation/focus";
import { deleteQuery } from "@feito/core/validation/product";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = productIdRoute("/api/v1/focus-sessions/{id}", "focus_session", async (_request, access, id) => {
  return json(await getFocusSession(access, id));
});

export const PATCH = productIdRoute("/api/v1/focus-sessions/{id}", "edit_focus", async (request, access, id) => {
  return json(await editFocus(access, id, await readProductJson(request, editFocusInput)));
});

export const DELETE = productIdRoute("/api/v1/focus-sessions/{id}", "delete_focus", async (request, access, id) => {
  await deleteFocus(access, id, readQuery(request, deleteQuery).revision);
  return noContent();
});
