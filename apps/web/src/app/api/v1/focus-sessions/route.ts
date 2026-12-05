import "server-only";
import { productRoute, readProductJson } from "@/server/http/product-route";
import { json, readQuery } from "@/server/http/route";
import { getFocusHistory, startFocus } from "@/server/services/focus";
import { focusHistoryQuery, startFocusInput } from "@feito/core/validation/focus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = productRoute("/api/v1/focus-sessions", "focus_history", async (request, access) => {
  const { from, to } = readQuery(request, focusHistoryQuery);
  return json(await getFocusHistory(access, from, to));
});

export const POST = productRoute("/api/v1/focus-sessions", "start_focus", async (request, access) => {
  return json(await startFocus(access, await readProductJson(request, startFocusInput)), 201);
});
