import { expect } from "@playwright/test";
import { row, test } from "./fixtures";

test("downloads the selected account into SQLite without writing to the API", async ({ page, api }) => {
  const task = await api<{ id: string; revision: number }>("POST", "/tasks", { title: "Dados já sincronizados" });
  const writes: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/v1/") && request.method() !== "GET") writes.push(pathname);
  });
  await page.goto("/inbox");
  await expect(row(page, "Dados já sincronizados")).toBeVisible();
  await page.reload();
  await expect(row(page, "Dados já sincronizados")).toBeVisible();
  expect(writes).toEqual([]);
  expect(await api("GET", `/tasks/${task.id}`)).toMatchObject({
    id: task.id, title: "Dados já sincronizados", revision: task.revision,
  });
});
