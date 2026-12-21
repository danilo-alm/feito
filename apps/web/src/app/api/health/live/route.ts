import "server-only";
import { syncProtocol } from "@feito/core/domain/protocol";
import packageJson from "../../../../../package.json";
import { json, route } from "@/server/http/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Também informa a versão da instalação e o protocolo de sincronização, que os apps conferem antes de sincronizar. */
export const GET = route("/api/health/live", "liveness", async () => json({ status: "ok", version: packageJson.version, protocol: syncProtocol }));
