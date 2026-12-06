import { expect, test } from "@playwright/test";
import { finishOnboarding } from "./fixtures";
import { signedOut } from "./local-notice";

test.use({ locale: "en-US", storageState: signedOut() });

test("o primeiro acesso cria as tarefas de exemplo no navegador", async ({ page, isMobile }) => {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Use in this browser without an account" }).click();
  const card = page.locator(".onb-card");
  await expect(card.getByRole("heading", { name: "Hello! Let's make Feito yours." })).toBeVisible();
  await finishOnboarding(page, { name: "Name", next: "Continue", classic: "Classic", finish: "Open Today" });
  await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();
  const welcome = page.getByText("Welcome to Feito! Click the circle to complete me");
  await expect(welcome).toBeVisible();
  await expect(page.getByText("Complete me today and I'll be back tomorrow")).toBeVisible();

  await page.goto("/inbox");
  await expect(page.getByText("Take a look at the project I prepared for you")).toBeVisible();
  await page.goto(isMobile ? "/browse" : "/today");
  await page.getByRole("link", { name: /Getting to know Feito/ }).first().click();
  await expect(page.getByRole("heading", { name: "Getting to know Feito", level: 1 })).toBeVisible();
  await expect(page.getByText("See this project as a board")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // As tarefas iniciais são comuns: a conclusão fica gravada.
  await page.goto("/today");
  await page.getByRole("button", { name: /^Complete “Welcome to Feito!/ }).click();
  await expect(welcome).toBeHidden();
  await page.reload();
  await expect(page.getByText("Complete me today and I'll be back tomorrow")).toBeVisible();
  await expect(welcome).toBeHidden();
});
