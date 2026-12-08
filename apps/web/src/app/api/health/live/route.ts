import "server-only";
import packageJson from "../../../../../package.json";
import { json, route } from "@/server/http/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Também informa a versão da instalação, que o desktop compara com a dele antes de sincronizar. */
export const GET = route("/api/health/live", "liveness", async () => json({ status: "ok", version: packageJson.version }));
