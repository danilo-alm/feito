import "server-only";
import { productRoute } from "@/server/http/product-route";
import { json } from "@/server/http/route";
import { getPostponed } from "@/server/services/history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = productRoute("/api/v1/views/postponed", "postponed", async (_request, access) => json(await getPostponed(access)));
