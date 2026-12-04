import "server-only";
import { z } from "zod";
import { readProductJson } from "@/server/http/product-route";
import { json, requireOrigin, route } from "@/server/http/route";
import { getRuntime } from "@/server/runtime";
import { answerMcp } from "@/server/services/mcp";
import { touchMcpKey, withMcpKey } from "@/server/services/mcp-keys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route("/api/mcp", "mcp", async (request) => {
  const { db, keys, identity } = getRuntime();
  // Assistants send no Origin. A browser page from another site is refused even with a key.
  if (request.headers.has("origin")) requireOrigin(request, identity.config.origin);
  const { reply, keyId } = await withMcpKey(identity, request.headers, async ({ tenantId, initialLocale, keyId }) => ({
    keyId,
    reply: await answerMcp({
      access: { db, keys, tenantId, initialLocale }, origin: identity.config.origin, secret: identity.config.secret,
    }, await readProductJson(request, z.unknown())),
  }));
  await touchMcpKey(identity, keyId);
  return reply ? json(reply) : new Response(null, { status: 202 });
});
