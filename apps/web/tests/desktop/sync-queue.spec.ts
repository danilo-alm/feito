import { expect } from "@playwright/test";
import type { Operation } from "@feito/core/product/replica";
import { mockDesktop, newPortugueseWorkspace, test, openSettingsSection } from "./fixtures";
import { syncIndicator } from "../e2e/sync-indicator";

const projectId = "6f1a5f0e-8a53-4b0e-9d0b-1c6f7c0a0001";

function space(origin: string, email: string, name: string) {
  const workspace = newPortugueseWorkspace();
  const pending: Operation[] = [{
    id: crypto.randomUUID(), method: "POST", path: "/projects", body: { name }, authoredAt: "2026-11-30T12:00:00.000Z", generatedIds: [projectId],
  }];
  return { origin, user: { id: crypto.randomUUID(), email }, confirmed: workspace, working: workspace, pending, cursor: 0 };
}

for (const narrow of [false, true]) {
  test(`cada espaço mostra a própria fila em janela ${narrow ? "estreita" : "ampla"}`, async ({ page }) => {
    if (narrow) await page.setViewportSize({ width: 390, height: 844 });
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "server",
      server: space("https://feito.example", "ana@example.test", "Reforma da sala"),
      previousServers: [space("https://outro.example", "ana@outro.test", "Viagem de férias")],
    } });
    await page.goto("/#/settings");
    // No celular a bolinha fica no topo da tela: espera a tela de Ajustes trocar o esqueleto.
    await expect(page.getByRole("heading", { name: "Ajustes", level: 1 })).toBeVisible();
    const sync = syncIndicator(page);
    await expect(sync.dot).toHaveAttribute("data-sync", "disconnected");
    await sync.expectLabel("Desconectado · 1 alteração pendente");
    await sync.open();
    const queue = page.getByRole("dialog", { name: "Alterações pendentes", exact: true });
    await expect(queue.getByRole("listitem")).toHaveCount(1);
    await expect(queue.getByRole("listitem")).toContainText("Reforma da sala");
    await expect(queue.getByRole("listitem")).toContainText("Projeto: criação");
    await page.screenshot({ path: test.info().outputPath("open-space.png") });
    await page.keyboard.press("Escape");
    await expect(sync.button).toBeFocused();

    await openSettingsSection(page, "Espaços de trabalho");
    await page.getByRole("button", { name: /^outro\.example/ }).click();
    const entry = page.getByRole("button", { name: /^Alterações pendentes/ });
    await expect(entry).toContainText("1 alteração pendente");
    await page.screenshot({ path: test.info().outputPath("space-page.png") });
    await entry.click();
    await expect(queue.getByRole("listitem")).toHaveCount(1);
    await expect(queue.getByRole("listitem")).toContainText("Viagem de férias");
    await expect(queue).toContainText("Abra este espaço para enviar a fila.");
    await expect(queue.getByRole("button", { name: "Sincronizar agora" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(entry).toBeFocused();
  });
}
