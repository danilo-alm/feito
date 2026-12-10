import { expect, test } from "@playwright/test";
import { openAccountMenu } from "./fixtures";

// Sem a marca do aparelho: o primeiro acesso aparece antes do app.
test("o primeiro acesso pede o nome, aplica a aparência e abre o Hoje com o menu do nome", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Usar neste navegador, sem conta" }).click();

  const card = page.locator(".onb-card");
  await expect(page.getByRole("heading", { name: "Olá! Vamos deixar o Feito com a sua cara.", level: 1 })).toBeVisible();
  await expect(card.getByRole("group", { name: "Formato de hora" }).getByRole("button", { pressed: true })).toHaveText("24 horas");
  await card.getByRole("button", { name: "Continuar" }).click();

  // Só o nome é obrigatório.
  await expect(page.getByRole("heading", { name: "Como podemos te chamar?", level: 1 })).toBeFocused();
  await card.getByRole("button", { name: "Continuar" }).click();
  await expect(card.getByRole("alert")).toHaveText("Diga um nome para continuar.");
  await expect(card.getByLabel("Nome", { exact: true })).toBeFocused();
  await card.getByLabel("Nome", { exact: true }).fill("Ana Souza");
  await card.getByRole("radio", { name: "Novelo" }).click();
  await card.getByLabel("Nome", { exact: true }).press("Enter");

  // A aparência vale na hora; a clássica tira o passo da companhia.
  await expect(page.getByRole("heading", { name: "Que cara o Feito vai ter?", level: 1 })).toBeVisible();
  await card.getByRole("button", { name: "Escuro" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", /dark/);
  await card.getByRole("button", { name: /^Clássica/ }).click();
  await expect(card.getByText("Passo 3 de 4")).toBeVisible();
  await card.getByRole("button", { name: /^Aconchegante/ }).click();
  await card.getByRole("button", { name: "Continuar" }).click();

  // O mascote começa igual ao avatar.
  await expect(page.getByRole("heading", { name: "Escolha a sua companhia", level: 1 })).toBeVisible();
  await expect(card.getByRole("button", { name: "Novelo" })).toHaveAttribute("aria-pressed", "true");
  await card.getByRole("button", { name: "Pipoca" }).click();
  await card.getByRole("button", { name: "Estrelas" }).click();
  await card.getByRole("button", { name: "Voltar" }).click();
  await card.getByRole("button", { name: /^Clássica/ }).click();
  await card.getByRole("button", { name: /^Aconchegante/ }).click();
  await card.getByRole("button", { name: "Continuar" }).click();
  await expect(card.getByRole("button", { name: "Pipoca" })).toHaveAttribute("aria-pressed", "true");
  await expect(card.getByRole("button", { name: "Estrelas" })).toHaveAttribute("aria-pressed", "true");
  await card.getByRole("button", { name: "Continuar" }).click();

  await expect(page.getByRole("heading", { name: "Tudo pronto, Ana!", level: 1 })).toBeVisible();
  await expect(card.locator(".onb-sum-row").filter({ hasText: "Nome" })).toContainText("Ana Souza");
  await card.getByRole("button", { name: "Abrir o Hoje" }).click();

  await expect(page.getByRole("heading", { name: "Hoje", level: 1 })).toBeVisible();
  await expect(page.getByText(/Ana\.$/).first()).toBeVisible();

  // O menu do nome leva às páginas que saíram dos Ajustes.
  await openAccountMenu(page);
  await expect(page.getByRole("menuitem")).toHaveText([/Conta.*Espaço sem conta/, "Perfil", "Projetos arquivados", "Ajustes"]);
  await page.getByRole("menuitem", { name: "Perfil" }).click();
  await expect(page.getByRole("heading", { name: "Perfil", level: 1 })).toBeVisible();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Ana Souza");

  // Depois de recarregar, o aparelho já passou pelo primeiro acesso.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Perfil", level: 1 })).toBeVisible();
});

test("o play alterna os sons no primeiro acesso e nos ajustes com o seletor desligado", async ({ page }) => {
  const frequencies: number[] = [];
  await page.exposeFunction("recordSound", (frequency: number) => { frequencies.push(frequency); });
  await page.addInitScript(() => {
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when) {
      start.call(this, when);
      const record = Reflect.get(window, "recordSound") as (frequency: number) => Promise<void>;
      void record(this.frequency.value);
    };
  });

  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Usar neste navegador, sem conta" }).click();
  const next = page.getByRole("button", { name: "Continuar", exact: true });
  await next.click();
  await page.getByLabel("Nome", { exact: true }).fill("Ana");
  await next.click();
  await page.getByRole("button", { name: /^Aconchegante/ }).click();
  await next.click();

  const sounds = page.getByRole("switch", { name: "Sons suaves", exact: true });
  await expect(sounds).toBeChecked();
  await sounds.click();
  const create = page.getByRole("button", { name: "Ouvir som de criação" });
  const complete = page.getByRole("button", { name: "Ouvir som de conclusão" });
  await create.click();
  await complete.click();
  await create.click();
  await expect.poll(() => frequencies.map(Math.round)).toEqual([523, 659, 988, 523]);
  await expect(sounds).not.toBeChecked();

  await next.click();
  await page.getByRole("button", { name: "Abrir o Hoje" }).click();
  await expect(page.getByRole("heading", { name: "Hoje", level: 1 })).toBeVisible();
  await page.goto("/settings#sons");
  await expect(sounds).not.toBeChecked();
  await create.click();
  await complete.click();
  await expect.poll(() => frequencies.map(Math.round)).toEqual([523, 659, 988, 523, 523, 659, 988]);
  await expect(sounds).not.toBeChecked();
});
