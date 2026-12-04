import "server-only";
import { productIdRoute } from "@/server/http/product-route";
import { json } from "@/server/http/route";
import { getTaskHistory } from "@/server/services/history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = productIdRoute("/api/v1/tasks/{id}/history", "task_history", async (_request, access, id) => {
  return json(await getTaskHistory(access, id));
});
