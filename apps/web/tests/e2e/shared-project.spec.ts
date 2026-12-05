import type { Browser } from "@playwright/test";
import { expect, seedProject, test, type Api } from "./fixtures";

async function share(api: Api, id: string) {
  return `/shared/${(await api<{ token: string }>("PUT", `/projects/${id}/share`)).token}`;
}

/** Visitante sem sessão: só o idioma fica no armazenamento do navegador. */
const visit = (browser: Browser, origin: string) => browser.newPage({
  storageState: { cookies: [], origins: [{ origin, localStorage: [{ name: "feito:locale", value: "pt-BR" }] }] },
});

test("o visitante troca o layout sem mudar o projeto", async ({ api, browser, baseURL, isMobile }) => {
  const seed = await seedProject(api, `Visitado ${Date.now()}`);
  const { referenceDate } = await api<{ referenceDate: string }>("GET", "/navigation");
  await api("POST", "/tasks", { title: "Receber o pintor", projectId: seed.id, dueDate: referenceDate, dueTime: "09:30" });
  const path = await share(api, seed.id);
  const origin = new URL(baseURL!).origin;
  const page = await visit(browser, origin);
  try {
    const writes: string[] = [];
    page.on("request", (request) => { if (request.method() !== "GET") writes.push(request.url()); });
    await page.goto(path);
    const menu = page.getByRole("button", { name: /^Mostrar: / });
    const layouts = page.getByRole("radiogroup", { name: "Layout do projeto" });
    // As opções ficam no mesmo menu da barra superior do projeto, e não fixas na página.
    await expect(menu).toHaveAccessibleName("Mostrar: Lista");
    await expect(layouts).toHaveCount(0);
    await menu.click();
    await expect(layouts.getByRole("radio")).toHaveText(isMobile ? ["Lista", "Painel", "Calendário"] : ["Lista", "Painel", "Calendário", "Tabela"]);
    await expect(page.getByRole("dialog", { name: "Visualização" }).getByText("Ordenar")).toHaveCount(0);
    await page.keyboard.press("Escape");
    const pick = async (name: string) => {
      await menu.click();
      await layouts.getByRole("radio", { name }).click();
      await page.keyboard.press("Escape");
      await expect(layouts).toHaveCount(0);
      await expect(menu).toHaveAccessibleName(`Mostrar: ${name}`);
    };

    await pick("Painel");
    await expect(page.getByRole("region", { name: "Coluna Planejar" })).toContainText("Definir orçamento da reforma");

    await pick("Calendário");
    // Navegação e período ficam na faixa do próprio calendário, fora da barra superior.
    await expect(page.getByRole("radiogroup", { name: "Período do calendário" })).toBeVisible();
    await expect(page.locator(".topbar, .m-top").getByRole("radiogroup", { name: "Período do calendário" })).toHaveCount(0);
    const dated = page.getByRole("button", { name: /Receber o pintor/ });
    await expect(dated).toBeVisible();
    await expect(page.getByRole("button", { name: /^Adicionar/ })).toHaveCount(0);
    await dated.click();
    const detail = page.getByRole("dialog", { name: "Receber o pintor" });
    await expect(detail).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(detail).toBeHidden();

    if (!isMobile) {
      await pick("Tabela");
      const table = page.getByRole("table", { name: "Tarefas do projeto" });
      await expect(table.getByRole("row", { name: /Definir orçamento da reforma/ })).toContainText("P1");
      await expect(table.getByRole("button", { name: /^(Adicionar|Ações|Concluir|Data de|Prioridade de)/ })).toHaveCount(0);
      await table.getByRole("button", { name: "Definir orçamento da reforma" }).click();
      await expect(page.getByRole("dialog", { name: "Definir orçamento da reforma" })).toContainText("Teto de R$ 8 mil");
      await page.keyboard.press("Escape");
    }
    expect(writes).toEqual([]);
    expect(await api("GET", `/projects/${seed.id}`)).toMatchObject({ project: { view: { layout: "list" } } });

    await page.reload();
    await expect(menu).toHaveAccessibleName("Mostrar: Lista");
  } finally {
    await page.close();
  }
});

test("a página pública abre no layout salvo no projeto", async ({ api, browser, baseURL, isMobile }) => {
  const seed = await seedProject(api, `Em tabela ${Date.now()}`);
  await api("PATCH", `/projects/${seed.id}/view`, { layout: "table" });
  const page = await visit(browser, new URL(baseURL!).origin);
  try {
    await page.goto(await share(api, seed.id));
    // No celular não há Tabela: ela aparece como Lista.
    await expect(page.getByRole("button", { name: `Mostrar: ${isMobile ? "Lista" : "Tabela"}` })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(isMobile ? 0 : 1);
    await expect(page.getByRole("button", { name: /Definir orçamento da reforma/ })).toBeVisible();
  } finally {
    await page.close();
  }
});
