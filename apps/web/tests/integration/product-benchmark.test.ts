import { eq, sql } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { initialPreferences } from "@feito/core/domain/preferences";
import { measureProductDecryptions } from "@/server/db/product-crypto";
import { insertProduct, productEncoder } from "@/server/db/product-encoder";
import { tasks, tenants } from "@/server/db/schema";
import { withTenant } from "@/server/db/tenant";
import { bootstrapWorkspace } from "@/server/db/workspace";
import { applyDesktopOperation, desktopOperationInput } from "@/server/services/desktop-sync";
import { benchmarkScenarios, benchmarkWorkspace, modes, percentiles, repetitions, volumes } from "../sqlite-proof/product-scenarios";
import { accountFixture, productAccess } from "./product-client";

const timing = vi.hoisted(() => ({ ms: 0, calls: 0 }));

vi.mock("@/server/db/product", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/db/product")>();
  return {
    ...original,
    async mutateProduct<T>(...args: Parameters<typeof original.mutateProduct<T>>) {
      const start = performance.now();
      const result = await original.mutateProduct(...args);
      timing.ms = performance.now() - start;
      timing.calls++;
      return result;
    },
  };
});

for (const size of volumes) {
  for (const mode of modes) {
    it.skipIf(process.env.FEITO_BENCH !== "1")(`measures PostgreSQL product writes with ${size} tasks (${mode})`, async () => {
      const client = await accountFixture(false, "none");
      const access = productAccess(client);
      const { db, keys, tenantId } = access;
      const workspace = await bootstrapWorkspace(db, keys, tenantId, size + 99, async (tx, tenant, dek, inboxId) => {
        const data = benchmarkWorkspace(size, inboxId);
        await insertProduct(tx, tenantId, productEncoder(tenantId, tenant.activeDekVersion, dek), {
          ...data, projects: data.projects.slice(1), taskLabels: [],
        });
        return data;
      }, { ...initialPreferences, timezone: "UTC" });
      if (!workspace) throw new Error("Could not seed the benchmark account");

      let productRevision = 0;
      let taskCount: number = size;
      for (const { name, status, sample } of benchmarkScenarios(workspace.value)) {
        const times = [];
        const counts = [];
        for (let i = 0; i < repetitions; i++) {
          const operation = sample(i);
          timing.calls = 0;
          const { value, decryptions } = await measureProductDecryptions(() => mode === "queued"
            ? applyDesktopOperation(access, "synthetic-benchmark", desktopOperationInput.parse({
              id: operation.id, method: operation.method, path: operation.path, body: operation.body, authoredAt: operation.authoredAt,
            })).then((result) => result.outcome)
            : client(operation.method, operation.path, operation.body, { headers: { "X-Feito-Task-Changes": "1" } })
              .then(async (reply) => reply.status === status ? "applied" : `${reply.status} ${await reply.text()}`));
          expect(timing.calls).toBe(1);
          times.push(timing.ms);
          expect(value, `${name} #${i + 1}`).toBe("applied");
          expect(decryptions).toBeGreaterThan(0);
          counts.push(decryptions);
        }
        productRevision += repetitions;
        if (name === "create") taskCount += repetitions;
        if (name === "delete-tree") taskCount -= 3 * repetitions;
        await withTenant(db, tenantId, async (tx) => {
          const [state] = await tx.select({ revision: tenants.productRevision }).from(tenants).where(eq(tenants.id, tenantId));
          expect(state.revision).toBe(productRevision);
          const [count] = await tx.select({ tasks: sql<number>`count(*)::integer` }).from(tasks);
          expect(count.tasks).toBe(taskCount);
        });
        process.stdout.write(JSON.stringify({
          engine: "PostgreSQL", tasks: size, space: mode, name,
          repetitions, ms: percentiles(times), decryptions: percentiles(counts),
        }) + "\n");
      }
    }, 3_600_000);
  }
}
