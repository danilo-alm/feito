import "server-only";
import { entityId } from "@feito/core/validation/product";
import { notFound } from "@/server/errors";
import { noContent } from "@/server/http/product-route";
import { requireOrigin, route } from "@/server/http/route";
import { getRuntime } from "@/server/runtime";
import { withSession } from "@/server/services/identity";
import { revokeMcpKey } from "@/server/services/mcp-keys";

export const runtime = "nodejs";

export const DELETE = route("/api/v1/mcp-keys/{id}", "revoke_mcp_key", async (
  request, context: { params: Promise<{ id: string }> },
) => {
  const { identity } = getRuntime();
  requireOrigin(request, identity.config.origin);
  return withSession(identity, request.headers, { allowProvisional: false, lock: "update" }, async (session, tx) => {
    const id = entityId.safeParse((await context.params).id);
    if (!id.success) throw notFound();
    await revokeMcpKey(tx, session.id, id.data);
    return noContent();
  });
});
