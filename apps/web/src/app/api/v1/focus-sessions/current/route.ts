import "server-only";
import { productRoute } from "@/server/http/product-route";
import { json } from "@/server/http/route";
import { getCurrentFocus } from "@/server/services/focus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = productRoute("/api/v1/focus-sessions/current", "current_focus", async (_request, access) => {
  return json(await getCurrentFocus(access));
});
