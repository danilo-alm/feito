import "server-only";
import { noContent } from "@/server/http/product-route";
import { requireOrigin, route } from "@/server/http/route";
import { getRuntime } from "@/server/runtime";
import { revokeCurrentMcpKey } from "@/server/services/mcp-keys";

export const runtime = "nodejs";

/** Lets whoever holds a key revoke it, such as the desktop app when it disconnects an assistant. */
export const DELETE = route("/api/v1/mcp-keys/current", "revoke_current_mcp_key", async (request) => {
  const { identity } = getRuntime();
  if (request.headers.has("origin")) requireOrigin(request, identity.config.origin);
  await revokeCurrentMcpKey(identity, request.headers);
  return noContent();
});
