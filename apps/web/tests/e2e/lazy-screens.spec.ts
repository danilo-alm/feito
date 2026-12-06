import { expect, freshTest as test, openAccountMenu } from "./fixtures";

// Isola os pedidos feitos pela página da preparação completa do pacote offline.
import { signedOut } from "./local-notice";
test.use({ locale: "en-US", serviceWorkers: "block", storageState: signedOut() });

test("busca e ajustes carregam código somente ao abrir suas telas", async ({ page, isMobile }) => {
  const scripts = new Set<string>();
  page.on("request", (request) => {
    if (request.resourceType() === "script") scripts.add(request.url());
  });
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Use in this browser without an account" }).click();
  await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
  const initial = new Set(scripts);

  if (isMobile) {
    await page.getByRole("navigation", { name: "Navigation", exact: true }).getByRole("link", { name: "Browse", exact: true }).click();
  }
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const search = page.getByRole("dialog", { name: "Search", exact: true });
  await expect(search.getByRole("combobox", { name: "Search tasks, projects, and labels" })).toBeVisible();
  expect([...scripts].some((url) => !initial.has(url))).toBe(true);
  const afterSearch = new Set(scripts);

  await search.getByRole("button", { name: "Close (Esc)" }).click();
  await openAccountMenu(page);
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  expect([...scripts].some((url) => !afterSearch.has(url))).toBe(true);
});

test("tenta novamente quando o arquivo de uma tela falha", async ({ page, isMobile }) => {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Use in this browser without an account" }).click();
  await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
  if (isMobile) {
    await page.getByRole("navigation", { name: "Navigation", exact: true }).getByRole("link", { name: "Browse", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Browse", exact: true })).toBeVisible();
  }
  await page.route("**/_next/static/chunks/*.js", (route) => route.abort());
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Could not load Feito." })).toBeVisible();
  await page.unroute("**/_next/static/chunks/*.js");
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Search", exact: true }).getByRole("combobox")).toBeVisible();
});
