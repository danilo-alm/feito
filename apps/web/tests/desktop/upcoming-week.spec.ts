import { expect, type Locator, type Page } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

/** Segunda-feira ao meio-dia em Maceió: "Em breve" começa na terça, 27/10, e a semana vira o mês no dia 1º. */
const NOW = new Date("2026-10-26T15:00:00Z");

async function openUpcoming(page: Page) {
  await page.clock.setFixedTime(NOW);
  let workspace = newPortugueseWorkspace();
  for (const [title, dueDate] of [["Comprar tinta", "2026-10-27"], ["Pintar a sala", "2026-11-01"], ["Renovar o seguro", "2026-12-10"]]) {
    const result = await handleLocal(workspace, { method: "POST", path: "/tasks", body: { title, dueDate } });
    expect(result.status).toBeLessThan(400);
    workspace = result.workspace;
  }
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto("/#/upcoming");
}

const days = (page: Page) => page.getByRole("group", { name: "Dias da semana" }).getByRole("button");
const day = (page: Page, name: string) => days(page).and(page.getByRole("button", { name: new RegExp(`^${name},`) }));
const box = async (locator: Locator) => (await locator.boundingBox())!;

test.describe("faixa de dias no celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("ocupa a largura em sete colunas, com o mês acima e o título só na barra", async ({ page }) => {
    await openUpcoming(page);
    await expect(days(page)).toHaveCount(7);
    await expect(days(page).locator(".w")).toHaveText(["T", "Q", "Q", "S", "S", "D", "S"]);
    await expect(days(page).locator(".n")).toHaveText(["27", "28", "29", "30", "31", "nov1", "2"], { ignoreCase: true });
    const boxes = await Promise.all((await days(page).all()).map(box));
    expect(boxes[0].x).toBeCloseTo(0, 0);
    expect(boxes[6].x + boxes[6].width).toBeCloseTo(390, 0);
    for (const item of boxes) {
      expect(item.width).toBeCloseTo(390 / 7, 0);
      expect(item.height).toBeGreaterThanOrEqual(44);
    }
    await expect(day(page, "Dom 1 nov")).toHaveAccessibleName("Dom 1 nov, 1 tarefa");
    await expect(page.getByRole("button", { name: "Out 2026, escolher data" })).toHaveText("Out 2026");
    const heading = page.getByRole("heading", { name: "Em breve", level: 1 });
    await expect(heading).toHaveCount(1);
    expect((await box(heading)).y).toBeLessThan((await box(page.locator(".week-month"))).y);
    await expect(page.locator(".page-h")).toHaveCount(0);
  });

  test("tocar num dia marca o círculo, leva até o dia sem sair da tela e atualiza o mês", async ({ page }) => {
    await openUpcoming(page);
    await expect(day(page, "Ter 27 out")).toHaveAttribute("aria-pressed", "true");
    const target = day(page, "Dom 1 nov");
    await target.tap();
    await expect(target).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".week-strip [aria-pressed=true]")).toHaveCount(1);
    await expect(page.locator("#day-2026-11-01")).toBeInViewport();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(page).toHaveURL(/#\/upcoming$/);
    await expect(page.getByRole("heading", { name: "Em breve", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Nov 2026, escolher data" })).toBeAttached();
  });

  test("o teclado escolhe o dia e mostra o foco", async ({ page }) => {
    await openUpcoming(page);
    await day(page, "Ter 27 out").focus();
    await page.keyboard.press("Tab");
    await expect(day(page, "Qua 28 out")).toBeFocused();
    await expect(day(page, "Qua 28 out").locator(".n")).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Enter");
    await expect(day(page, "Qua 28 out")).toHaveAttribute("aria-pressed", "true");
  });

  test("as setas mudam a semana e não voltam antes de amanhã", async ({ page }) => {
    await openUpcoming(page);
    const previous = page.getByRole("button", { name: "Semana anterior" });
    await expect(previous).toBeDisabled();
    await day(page, "Sex 30 out").tap();
    await page.getByRole("button", { name: "Próxima semana" }).tap();
    await expect(day(page, "Ter 3 nov")).toHaveAttribute("aria-pressed", "true");
    await previous.tap();
    await expect(day(page, "Ter 27 out")).toHaveAttribute("aria-pressed", "true");
    await expect(previous).toBeDisabled();
  });

  test("o mês abre o calendário e começa a semana na data escolhida", async ({ page }) => {
    await openUpcoming(page);
    const month = page.getByRole("button", { name: "Out 2026, escolher data" });
    await month.tap();
    const dialog = page.getByRole("dialog", { name: "Escolher data" });
    // Hoje e os dias passados não fazem parte de "Em breve".
    await expect(dialog.getByRole("button", { name: "Segunda, 26 de outubro" })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Terça, 27 de outubro" })).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(month).toBeFocused();

    await month.tap();
    await dialog.getByRole("button", { name: "Quinta, 10 de dezembro" }).tap();
    await expect(dialog).toBeHidden();
    await expect(day(page, "Qui 10 dez")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Dez 2026, escolher data" })).toBeFocused();
    await expect(page.locator("#day-2026-12-10")).toContainText("Renovar o seguro");
  });

  test("Painel e Calendário mantêm o mês e as setas, sem a faixa", async ({ page }) => {
    await openUpcoming(page);
    await page.getByRole("button", { name: "Mostrar: Lista" }).tap();
    await page.getByRole("dialog", { name: "Visualização" }).getByRole("radio", { name: "Calendário" }).tap();
    await page.keyboard.press("Escape");
    await expect(page.locator(".pcal-mgrid")).toBeVisible();
    await expect(page.locator(".week-strip")).toHaveCount(0);
    await page.getByRole("button", { name: "Próxima semana" }).tap();
    await expect(page.getByRole("button", { name: "Nov 2026, escolher data" })).toBeVisible();
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`usa as cores do tema ${colorScheme === "light" ? "claro" : "escuro"}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await openUpcoming(page);
      await day(page, "Dom 1 nov").tap();
      await page.evaluate(() => window.scrollTo(0, 0));
      const colors = await page.evaluate(() => {
        const probe = document.body.appendChild(document.createElement("i"));
        probe.style.cssText = "background:var(--accent);color:var(--on-accent)";
        const { backgroundColor, color } = getComputedStyle(probe);
        probe.remove();
        return { backgroundColor, color };
      });
      const circle = day(page, "Dom 1 nov").locator(".n");
      await expect(circle).toHaveCSS("background-color", colors.backgroundColor);
      await expect(circle).toHaveCSS("color", colors.color);
      await expect(circle).toHaveCSS("border-radius", "50%");
      await page.screenshot({ path: test.info().outputPath(`em-breve-${colorScheme}.png`) });
    });
  }
});

test("na tela larga a faixa continua igual e o dia não troca de tela", async ({ page }) => {
  await openUpcoming(page);
  await expect(page.locator(".week-bar, .week-strip")).toHaveCount(0);
  const strip = page.getByRole("list", { name: "Dias da semana" });
  await expect(strip.getByRole("listitem")).toHaveCount(7);
  await strip.getByRole("listitem", { name: /^Dom 1 nov/ }).click();
  await expect(page).toHaveURL(/#\/upcoming$/);
  await expect(page.getByRole("heading", { name: "Em breve", level: 1 })).toBeVisible();
  await expect(page.locator("#day-2026-11-01")).toBeInViewport();
});
