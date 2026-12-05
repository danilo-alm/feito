import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { initialPreferences } from "@feito/core/domain/preferences";
import { mutateProduct } from "@/server/db/product";
import { measureProductDecryptions } from "@/server/db/product-crypto";
import { insertProduct, productEncoder } from "@/server/db/product-encoder";
import { tenants } from "@/server/db/schema";
import { withTenant } from "@/server/db/tenant";
import { bootstrapWorkspace } from "@/server/db/workspace";
import { benchmarkWorkspace } from "../sqlite-proof/product-scenarios";
import { accountFixture, productAccess } from "./product-client";

// Dados sintéticos: conta isolada com 2.000 tarefas e teste de concorrência controlada.
describe("gravações por escopo no servidor", () => {
  it("decifra no máximo o escopo de cada comando numa conta com 2.000 tarefas", async () => {
    const client = await accountFixture(false, "none");
    const access = productAccess(client);
    const { db, keys, tenantId } = access;
    const seeded = await bootstrapWorkspace(db, keys, tenantId, 2_200, async (tx, tenant, dek, inboxId) => {
      const data = benchmarkWorkspace(2_000, inboxId);
      await insertProduct(tx, tenantId, productEncoder(tenantId, tenant.activeDekVersion, dek), {
        ...data, projects: data.projects.slice(1), taskLabels: [],
      });
      return data;
    }, { ...initialPreferences, timezone: "UTC" });
    if (!seeded) throw new Error("Não foi possível semear a conta de teste.");

    const data = seeded.value;
    // Preferências (1) + todos os projetos (~100) + todas as etiquetas (~20) + margem do escopo.
    const baseHeader = 1 + data.projects.length + data.labels.length;
    const smallProject = data.projects[1];
    const targetProject = data.projects[2];
    const plain = data.tasks.find((task) =>
      task.projectId === smallProject.id && !task.parentId && !task.occurrenceId && task.data.completedAt === null,
    )!;
    const withChild = data.tasks.find((task) =>
      task.projectId === smallProject.id && !task.parentId && task.id !== plain.id && task.data.completedAt === null
      && data.tasks.some((child) => child.parentId === task.id),
    )!;
    const recurring = data.tasks.find((task) => task.occurrenceId !== null && task.data.completedAt === null)!;

    const run = async (method: Parameters<typeof client>[0], path: string, body?: unknown) => measureProductDecryptions(async () => {
      const reply = await client(method, path, body, { headers: { "X-Feito-Task-Changes": "1" } });
      expect(reply.status, `${method} ${path}`).toBeLessThan(300);
      return reply.status === 204 ? null : reply.json();
    });

    // Editar título/descrição carrega só a família da tarefa (sem o grupo nem o resto das 2.000 tarefas).
    const editTitle = await run("PATCH", `/tasks/${plain.id}`, { revision: plain.revision, title: "Título atualizado" });
    expect(editTitle.decryptions).toBeLessThanOrEqual(baseHeader + 10);

    // Criar tarefa em projeto pequeno carrega só o grupo daquele projeto (~20 tarefas), nunca as 2.000.
    const created = await run("POST", "/tasks", { title: "Nova no projeto", projectId: smallProject.id });
    expect(created.decryptions).toBeLessThanOrEqual(baseHeader + 60);

    // Excluir a tarefa recém-criada carrega só família, subárvore e grupo.
    const createdTask = (created.value as { result: { id: string; revision: number } }).result;
    const deleted = await run("DELETE", `/tasks/${createdTask.id}?revision=${createdTask.revision}`);
    expect(deleted.decryptions).toBeLessThanOrEqual(baseHeader + 60);

    // Concluir recorrente carrega família + grupo + ocorrência.
    const doneRecurring = await run("POST", `/tasks/${recurring.id}/complete`, {
      revision: recurring.revision, occurrenceId: recurring.occurrenceId,
    });
    expect(doneRecurring.decryptions).toBeLessThanOrEqual(baseHeader + 80);

    // Mover árvore entre dois projetos carrega família, subárvore e os dois grupos.
    const moved = await run("POST", `/tasks/${withChild.id}/move`, {
      revision: withChild.revision,
      target: { type: "position", projectId: targetProject.id, sectionId: null, parentId: null },
    });
    expect(moved.decryptions).toBeLessThanOrEqual(baseHeader + 120);
  }, 60_000);

  it("refaz a segunda mutação em grupo diferente quando a revisão do tenant avança no meio", async () => {
    const client = await accountFixture();
    const access = productAccess(client);
    const p1 = await (await client("POST", "/projects", { name: "Grupo A" })).json() as { id: string };
    const p2 = await (await client("POST", "/projects", { name: "Grupo B" })).json() as { id: string };
    const t1 = await (await client("POST", "/tasks", { title: "A1", projectId: p1.id })).json() as { id: string; revision: number };
    const t2 = await (await client("POST", "/tasks", { title: "B1", projectId: p2.id })).json() as { id: string; revision: number };

    let firstLocked!: () => void;
    const waitFirstLocked = new Promise<void>((resolve) => { firstLocked = resolve; });
    let releaseFirst!: () => void;
    const waitReleaseFirst = new Promise<void>((resolve) => { releaseFirst = resolve; });

    let secondAttempted!: () => void;
    const waitSecondAttempted = new Promise<void>((resolve) => { secondAttempted = resolve; });
    const secondRevisions: number[] = [];

    const first = mutateProduct(access, { tasks: [{ family: t1.id }] }, (draft, original) => {
      const current = original.tasks.get(t1.id)!;
      draft.tasks.set(t1.id, { ...current, revision: current.revision + 1, data: { ...current.data, title: "A1-editado" } });
    }, {
      async beforeCommit() {
        firstLocked();
        await waitReleaseFirst;
      },
    });

    await waitFirstLocked;

    // A segunda mutação lê o mesmo productRevision enquanto a primeira segura a trava do tenant.
    const second = mutateProduct(access, { tasks: [{ family: t2.id }] }, (draft, original, _history, snapshotRevision) => {
      secondRevisions.push(snapshotRevision);
      if (secondRevisions.length === 1) secondAttempted();
      const current = original.tasks.get(t2.id)!;
      draft.tasks.set(t2.id, { ...current, revision: current.revision + 1, data: { ...current.data, title: "B1-editado" } });
    });

    await waitSecondAttempted;
    releaseFirst();
    await Promise.all([first, second]);

    // A segunda mutação viu a revisão antiga, falhou o CAS e foi planejada de novo com a revisão avançada.
    expect(secondRevisions).toHaveLength(2);
    expect(secondRevisions[1]).toBe(secondRevisions[0] + 1);

    const a = await (await client("GET", `/tasks/${t1.id}`)).json() as { title: string; revision: number };
    const b = await (await client("GET", `/tasks/${t2.id}`)).json() as { title: string; revision: number };
    expect(a).toMatchObject({ title: "A1-editado", revision: t1.revision + 1 });
    expect(b).toMatchObject({ title: "B1-editado", revision: t2.revision + 1 });

    await withTenant(access.db, access.tenantId, async (tx) => {
      const [tenant] = await tx.select({ revision: tenants.productRevision }).from(tenants)
        .where(eq(tenants.id, access.tenantId));
      expect(tenant.revision).toBe(secondRevisions[1] + 1);
    });
  });
});
