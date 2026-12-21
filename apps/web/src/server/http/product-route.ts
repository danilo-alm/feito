import "server-only";
import type { z } from "zod";
import { notFound } from "@/server/errors";
import type { Transaction } from "@/server/db/client";
import type { ProductAccess } from "@/server/db/product";
import { getRuntime } from "@/server/runtime";
import { withSession, type IdentitySession } from "@/server/services/identity";
import { entityId } from "@feito/core/validation/product";
import { readJson, requireOrigin, route } from "./route";

export function authorized<T>(request: Request, handle: (access: ProductAccess, session: IdentitySession, tx: Transaction) => Promise<T>) {
  const { db, keys, identity } = getRuntime();
  if (request.method !== "GET" && request.method !== "HEAD") requireOrigin(request, identity.config.origin);
  return withSession(identity, request.headers, { allowProvisional: false },
    (session, tx) => handle({ db, keys, tenantId: session.tenantId }, session, tx));
}

export function productRoute(
  path: string, operation: string,
  handle: (request: Request, access: ProductAccess, session: IdentitySession, tx: Transaction) => Promise<Response>,
) {
  return route(path, operation, (request) => authorized(request, (access, session, tx) => handle(request, access, session, tx)));
}

export function productIdRoute(
  path: string, operation: string,
  handle: (request: Request, access: ProductAccess, id: string, session: IdentitySession, tx: Transaction) => Promise<Response>,
) {
  return route(path, operation, (request, context: { params: Promise<{ id: string }> }) =>
    authorized(request, async (access, session, tx) => {
      const parsed = entityId.safeParse((await context.params).id);
      if (!parsed.success) throw notFound();
      return handle(request, access, parsed.data, session, tx);
    }));
}

export function noContent() {
  return new Response(null, { status: 204 });
}

export function readProductJson<T>(request: Request, schema: z.ZodType<T>) {
  return readJson(request, schema, 256 * 1024);
}
