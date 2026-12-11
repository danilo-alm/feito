import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, freshTest as test } from "./fixtures";
import type { SQLiteChangesCommit } from "@feito/core/product/sqlite-batches";

const mode = process.env.FEITO_SQLITE_PROOF;

function run(page: Page, command: string, args?: unknown) {
  return page.evaluate(async ({ command, args }) => {
    const connection = globalThis as unknown as { run(command: string, args: unknown): Promise<{ result: unknown }> };
    return (await connection.run(command, args)).result;
  }, { command, args });
}

test("opens the SQLite proof from the Next.js build after going offline", async ({ page, context, request }) => {
  test.skip(mode !== "opfs" && mode !== "opfs-sahpool", "Requires an explicitly enabled proof build");
  const build = readFileSync(".next/BUILD_ID", "utf8").trim();
  const path = `/_next/static/${build}/sqlite-proof`;
  const script = `${path}/client.mjs?vfs=${mode}`;
  expect((await request.get(`${path}/sqlite3.wasm`)).headers()["content-type"]).toContain("application/wasm");
  const load = (target: Page) => target.evaluate(async (module) => { await import(module); }, script);

  await page.goto("/sign-in");
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/service-worker.js");
    await navigator.serviceWorker.ready;
  });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await load(page);

  const selection = { spaceId: "remote", epoch: "epoch", generation: 12 };
  await run(page, "setupRelational");
  const second = await context.newPage();
  await second.goto("/browser");
  await load(second);
  const edit = (id: string, title: string): SQLiteChangesCommit => ({
    selection,
    changes: {
      product: {
        projects: { upsert: [], remove: [] }, sections: { upsert: [], remove: [] },
        labels: { upsert: [], remove: [] }, taskLabels: { upsert: [], remove: [] }, occurrences: {},
        tasks: {
          upsert: [{
            id: "task", projectId: "project", sectionId: null, parentId: null, occurrenceId: null, revision: 2,
            data: { title, description: "", priority: 4, position: 0, createdAt: "2026-11-22T00:00:00Z", completedAt: null, dueDate: null, dueTime: null, durationMinutes: null, deadline: null, recurrenceRule: null },
          }],
          remove: [],
        },
      },
    },
    queue: {
      kind: "append",
      operation: { id, method: "PATCH", path: "/tasks/task", authoredAt: "2026-11-22T00:00:00Z", body: { title, revision: 1 } },
    },
  });
  const firstEdit = edit("operation-1", "Edited in first tab");
  const secondEdit = edit("operation-2", "Edited in second tab");
  const results = await Promise.all([
    run(page, "commitRelationalChanges", firstEdit),
    run(second, "commitRelationalChanges", secondEdit),
  ]);
  expect(results).toContainEqual({ generation: 13 });
  expect(results).toContain("conflict");
  const winner = results[0] === "conflict" ? secondEdit : firstEdit;
  await (winner === firstEdit ? page : second).close();
  await (winner === firstEdit ? second : page).close();

  await context.setOffline(true);
  const reopened = await context.newPage();
  const response = await reopened.goto("/browser");
  expect(response?.fromServiceWorker()).toBe(true);
  expect(await reopened.evaluate(() => crossOriginIsolated)).toBe(true);
  await load(reopened);
  const args = { selection: { ...selection, generation: 13 }, id: "task" };
  const winnerTitle = winner.changes.product!.tasks.upsert[0].data.title;
  expect(await run(reopened, "readRelationalTask", args)).toMatchObject({ title: winnerTitle, revision: 2 });
  expect(await run(reopened, "commitRelationalChanges", winner)).toBe("duplicate");
  expect(await reopened.evaluate(() => fetch("/api/health/live").then(() => true, () => false))).toBe(false);
});
