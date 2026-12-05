import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test, openSettingsSection } from "./fixtures";

const code = "7K3M9QXT2WHB5RNZ8CDV4YEP6JFA";
const grouped = "7K3M 9QXT 2WHB 5RNZ 8CDV 4YEP 6JFA";
const workspace = () => ({ generation: 1, value: { version: 1 as const, active: "local" as const, local: newPortugueseWorkspace() } });

test.use({ locale: "pt-BR" });

test("cria uma chave de recuperação e avisa antes de trocá-la", async ({ page }) => {
  await mockDesktop(page, workspace());
  await page.goto("/#/settings");
  await openSettingsSection(page, "Espaços de trabalho");
  await page.getByRole("button", { name: "Criar chave de recuperação" }).click();
  const dialog = page.getByRole("dialog", { name: "Guarde esta chave" });
  await expect(dialog.getByText(grouped)).toBeVisible();
  // O código não aparece de novo: só o botão fecha.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Já guardei" }).click();
  await expect(dialog).toBeHidden();

  const another = page.getByRole("button", { name: "Criar outra chave de recuperação" });
  await expect(another).toBeFocused();
  await another.click();
  const confirm = page.getByRole("dialog", { name: "Criar outra chave de recuperação?" });
  await confirm.getByRole("button", { name: "Cancelar" }).click();
  await expect(confirm).toBeHidden();
  await expect(dialog).toBeHidden();
});

test("abre os dados com o código e mantém o texto quando ele está errado", async ({ page }) => {
  await mockDesktop(page, workspace(), false, { code });
  await page.goto("/");
  const input = page.getByRole("textbox", { name: "Chave de recuperação" });
  const open = page.getByRole("button", { name: "Abrir meus dados" });
  await expect(input).toBeFocused();
  await open.click();
  await expect(page.getByRole("alert")).toHaveText("Digite o código para abrir.");
  await input.pressSequentially("7k3m9qxt");
  await expect(input).toHaveValue("7K3M 9QXT");
  await open.click();
  await expect(page.getByRole("alert")).toHaveText("O código tem 28 caracteres. Faltam 20.");
  await input.fill(grouped.replace(/A$/, "B"));
  await open.click();
  await expect(page.getByRole("alert")).toHaveText("Este código não abre estes dados. Confira e corrija.");
  await expect(input).toHaveValue(grouped.replace(/A$/, "B"));
  await expect(input).toBeFocused();
  await input.press("Backspace");
  await input.press("a");
  await input.press("Enter");
  await expect(page.getByRole("heading", { name: "Seus dados abriram" })).toBeVisible();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Hoje", exact: true })).toBeVisible();
});

for (const lostKey of [{}, { code }]) {
  test(`abre o Feito vazio ${lostKey.code ? "sem o código" : "sem chave de recuperação"}`, async ({ page }) => {
    await mockDesktop(page, workspace(), false, lostKey);
    await page.goto("/");
    await page.getByRole("button", { name: lostKey.code ? "Perdi o código" : "Abrir o Feito vazio…" }).click();
    const dialog = page.getByRole("dialog", { name: "Abrir o Feito vazio?" });
    await expect(dialog.getByRole("button", { name: "Cancelar" })).toBeFocused();
    await dialog.getByRole("button", { name: "Abrir vazio" }).click();
    // O espaço novo usa o idioma já escolhido neste aparelho.
    await expect(page.getByRole("heading", { name: "Hoje", exact: true })).toBeVisible();
  });
}
