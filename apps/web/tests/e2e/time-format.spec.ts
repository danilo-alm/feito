import { expect, openSettingsSection, row, test } from "./fixtures";

test("Ajustes aplica o formato de hora à tarefa e o seletor distingue meio-dia de meia-noite", async ({ page, api, isMobile }) => {
  const { id: projectId } = await api<{ id: string }>("POST", "/projects", { name: "Formatos de hora" });
  const title = "Revisar horário";
  const { id } = await api<{ id: string }>("POST", "/tasks", { title, projectId, dueDate: "2030-05-01", dueTime: "12:15" });

  if (isMobile) await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/settings");
  await openSettingsSection(page, "Geral");
  const format = page.getByLabel("Formato de hora", { exact: true });
  const pick = async (name: RegExp) => {
    await format.click();
    await page.getByRole("option", { name }).click();
    await expect(format).toHaveText(name);
    await expect(format).not.toHaveAttribute("aria-busy", "true");
  };
  await expect(format).toHaveText(/24 horas/);
  try {
    await pick(/12 horas/);
    await expect.poll(async () => api("GET", "/me")).toMatchObject({ preferences: { timeFormat: "12h" } });
    await page.reload();
    await openSettingsSection(page, "Geral");
    await expect(format).toHaveText("12 horas (2:30 PM)");
    await page.screenshot({ path: test.info().outputPath("date-time-settings.png") });

    await page.goto(`/projects/${projectId}`);
    const task = row(page, title);
    await expect(task).toContainText("12:15 PM");
    await task.getByText(title, { exact: true }).click();
    await page.getByRole("button", { name: "Hora: 12:15 PM", exact: true }).click();
    const date = page.getByRole("dialog", { name: "Data", exact: true });
    await date.getByRole("button", { name: "Hora: 12:15 PM", exact: true }).click();
    const picker = page.getByRole("dialog", { name: "Hora", exact: true });
    const field = picker.getByRole("combobox", { name: "Hora", exact: true });
    if (isMobile) {
      await expect(field).toHaveCount(0);
      const hours = page.getByRole("spinbutton", { name: "Hora", exact: true });
      const minutes = page.getByRole("spinbutton", { name: "Minuto", exact: true });
      const period = page.getByRole("spinbutton", { name: "Período", exact: true });
      await expect(hours).toHaveAttribute("aria-valuetext", "12");
      await expect(minutes).toHaveAttribute("aria-valuetext", "15");
      await expect(period).toHaveAttribute("aria-valuetext", "PM");
      await page.screenshot({ path: test.info().outputPath("time-picker.png") });
      await hours.press("ArrowUp");
      await expect(hours).toHaveAttribute("aria-valuetext", "1");
      await expect(period).toHaveAttribute("aria-valuetext", "PM");
      await minutes.press("End");
      await minutes.press("ArrowDown");
      await expect(minutes).toHaveAttribute("aria-valuetext", "58");
      await hours.press("Home");
      await period.press("ArrowDown");
      await expect(hours).toHaveAttribute("aria-valuetext", "12");
      await expect(period).toHaveAttribute("aria-valuetext", "AM");
      await picker.getByRole("button", { name: "Salvar", exact: true }).click();
    } else {
      await expect(page.getByRole("spinbutton", { name: "Hora", exact: true })).toHaveCount(0);
      await expect(field).toBeFocused();
      await expect(field).toHaveValue("12:15 PM");
      // Clicar não abre a lista; ela espera um número digitado.
      await field.click();
      await expect(page.getByRole("listbox", { name: "Sugestões de horário", exact: true })).toHaveCount(0);
      await field.fill("12");
      await expect(page.getByRole("option", { name: "12:15 PM", exact: true })).toBeVisible();
      await page.screenshot({ path: test.info().outputPath("time-picker.png") });
      await field.fill("13 AM");
      await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(field).toHaveAccessibleDescription("Digite um horário como 2:30 PM.");
      await field.press("Enter");
      await expect(field).toBeFocused();
      await field.fill("12:58 am");
      await expect(field).not.toHaveAttribute("aria-invalid");
      await expect(page.getByRole("option", { name: "12:58 AM", exact: true })).toHaveAttribute("aria-selected", "true");
      await field.press("Enter");
      await field.press("Enter");
    }
    await expect(date.getByRole("button", { name: "Hora: 12:58 AM", exact: true })).toBeVisible();
    await expect.poll(async () => api("GET", `/tasks/${id}`)).toMatchObject({ dueTime: "00:58" });
  } finally {
    await page.goto("/settings");
    await openSettingsSection(page, "Geral");
    await pick(/24 horas/);
  }
  await page.goto(`/projects/${projectId}`);
  await expect(row(page, title)).toContainText("00:58");
});
