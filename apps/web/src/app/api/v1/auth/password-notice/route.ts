import "server-only";
import { eq } from "drizzle-orm";
import { user } from "@/server/db/schema";
import { noContent } from "@/server/http/product-route";
import { requireOrigin, route } from "@/server/http/route";
import { getRuntime } from "@/server/runtime";
import { withSession } from "@/server/services/identity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The person saw that a link changed the password. */
export const DELETE = route("/api/v1/auth/password-notice", "dismiss_password_notice", async (request) => {
  const { identity } = getRuntime();
  requireOrigin(request, identity.config.origin);
  return withSession(identity, request.headers, { allowProvisional: true, lock: "update" }, async (session, tx) => {
    await tx.update(user).set({ passwordNotice: null }).where(eq(user.id, session.id));
    return noContent();
  });
});
