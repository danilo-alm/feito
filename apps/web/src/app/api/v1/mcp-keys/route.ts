import "server-only";
import { createMcpKeyInput } from "@/validation/mcp";
import { json, readJson, requireOrigin, route } from "@/server/http/route";
import { getRuntime } from "@/server/runtime";
import { withSession } from "@/server/services/identity";
import { createMcpKey, listMcpKeys } from "@/server/services/mcp-keys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route("/api/v1/mcp-keys", "list_mcp_keys", (request) =>
  withSession(getRuntime().identity, request.headers, { allowProvisional: false },
    async (session, tx) => json(await listMcpKeys(tx, session.id))));

export const POST = route("/api/v1/mcp-keys", "create_mcp_key", async (request) => {
  const { identity } = getRuntime();
  requireOrigin(request, identity.config.origin);
  return withSession(identity, request.headers, { allowProvisional: false, lock: "update" }, async (session, tx) => {
    const { name } = await readJson(request, createMcpKeyInput);
    return json(await createMcpKey(tx, session.id, name), 201);
  });
});
