import "server-only";
import { productRoute } from "@/server/http/product-route";
import { json, readQuery } from "@/server/http/route";
import { getCompleted } from "@/server/services/history";
import { completedQuery } from "@feito/core/validation/product";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = productRoute("/api/v1/views/completed", "completed", async (request, access) => {
  const { from, to } = readQuery(request, completedQuery);
  return json(await getCompleted(access, from, to));
});
