import { expect, type Page } from "@playwright/test";
import type { Layout } from "@feito/core/types";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

async function openProject(page: Page, layout: Layout = "list") {
  let workspace = newPortugueseWorkspace();
  const write = async (path: string, body: object, method: "POST" | "PUT" | "PATCH" = "POST") => {
    const result = await handleLocal(workspace, { method, path, body });
    expect(result.status).toBeLessThan(400);
    workspace = result.workspace;
    return result.body as { id: string };
  };
  const project = await write("/projects", { name: "Casa" });
  const section = await write(`/projects/${project.id}/sections`, { name: "Jardim" });
  const parent = await write("/tasks", { title: "Reforma da sala", projectId: project.id });
  await write("/tasks", { title: "Comprar pão", projectId: project.id });
  await write("/tasks", { title: "Escolher a tinta", projectId: project.id, parentId: parent.id });
  await write("/tasks", { title: "Regar as plantas", description: "Duas vezes por semana\n\nUsar o adubo orgânico", projectId: project.id, sectionId: section.id });
  if (layout !== "list") await write(`/projects/${project.id}/view`, { layout }, "PATCH");
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto(`/#/projects/${project.id}`);
  await expect(task(page, "Comprar pão")).toBeVisible();
}

const task = (page: Page, title: string) => page.locator("#conteudo [data-task-id]").filter({ hasText: title });
const field = (page: Page) => page.getByRole("textbox", { name: "Buscar tarefas por título ou descrição" });

for (const shortcut of ["Control+f", "Meta+f"]) {
  test(`${shortcut} filtra a lista por título ou descrição e Esc volta à visão completa`, async ({ page }) => {
    await openProject(page);
    await expect(field(page)).toHaveCount(0);
    await page.keyboard.press(shortcut);
    await expect(field(page)).toBeFocused();

    await page.keyboard.type("PAO");
    await expect(task(page, "Comprar pão")).toBeVisible();
    await expect(page.locator("#conteudo [data-task-id]")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Jardim" })).toBeHidden();

    // Fora da primeira linha da descrição, que é a única que a lista traz.
    await field(page).fill("adubo organico");
    await expect(task(page, "Regar as plantas")).toBeVisible();
    await expect(page.locator("#conteudo [data-task-id]")).toHaveCount(1);

    await field(page).fill("nada disso");
    await expect(page.getByText("Nenhum resultado encontrado.")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(field(page)).toHaveCount(0);
    await expect(page.locator("#conteudo [data-task-id]")).toHaveCount(4);
  });
}

test("o campo mostra quantas tarefas encontrou e fecha pelo botão", async ({ page }) => {
  await openProject(page);
  await page.keyboard.press("Control+f");
  const search = page.getByRole("search");
  await expect(search.getByRole("status")).toHaveText("");
  // A tarefa de cima aparece para dar contexto, mas não conta como encontrada.
  await page.keyboard.type("tinta");
  await expect(search.getByRole("status")).toHaveText("1 tarefa");
  await field(page).fill("nada disso");
  await expect(search.getByRole("status")).toHaveText("0 tarefas");
  await search.getByRole("button", { name: "Fechar (Esc)" }).click();
  await expect(search).toHaveCount(0);
  await expect(page.locator("#conteudo [data-task-id]")).toHaveCount(4);
});

test("a subtarefa encontrada aparece com a tarefa de cima, mesmo recolhida", async ({ page }) => {
  await openProject(page);
  await page.getByRole("button", { name: "Recolher subtarefas de “Reforma da sala”" }).click();
  await expect(task(page, "Escolher a tinta")).toHaveCount(0);
  await page.keyboard.press("Control+f");
  await page.keyboard.type("tinta");
  await expect(task(page, "Escolher a tinta")).toBeVisible();
  await expect(task(page, "Reforma da sala")).toBeVisible();
  await expect(task(page, "Comprar pão")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(task(page, "Comprar pão")).toBeVisible();
  await expect(task(page, "Escolher a tinta")).toHaveCount(0);
});

test("Esc fecha primeiro a tarefa aberta e só depois desfaz o filtro", async ({ page }) => {
  await openProject(page);
  await page.keyboard.press("Control+f");
  await page.keyboard.type("pão");
  await expect(page.locator("#conteudo [data-task-id]")).toHaveCount(1);
  await task(page, "Comprar pão").locator(".t-click").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(field(page)).toHaveValue("pão");
  await page.keyboard.press("Escape");
  await expect(page.locator("#conteudo [data-task-id]")).toHaveCount(4);
});

for (const layout of ["board", "table"] as const) {
  test(`filtra o projeto em ${layout}`, async ({ page }) => {
    await openProject(page, layout);
    await page.keyboard.press("Control+f");
    await page.keyboard.type("adubo");
    await expect(task(page, "Regar as plantas")).toBeVisible();
    await expect(task(page, "Comprar pão")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(task(page, "Comprar pão")).toBeVisible();
  });
}

test("oculta uma seção sem resultados na tabela enquanto outra tarefa corresponde", async ({ page }) => {
  await openProject(page, "table");
  const section = page.getByRole("rowgroup", { name: "Jardim", exact: true });
  await expect(section).toBeVisible();
  await page.keyboard.press("Control+f");
  await field(page).fill("pão");
  await expect(task(page, "Comprar pão")).toBeVisible();
  await expect(section).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(section).toBeVisible();
});

test("filtra Hoje, Em breve e etiquetas, e trocar de tela desfaz o filtro", async ({ page }) => {
  let workspace = newPortugueseWorkspace();
  const write = async (path: string, body: object) => {
    const result = await handleLocal(workspace, { method: "POST", path, body });
    expect(result.status).toBeLessThan(400);
    workspace = result.workspace;
    return result.body as { id: string };
  };
  const civil = (offset: number) => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Maceio" }).format(new Date());
    const date = new Date(`${today}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  };
  const label = await write("/labels", { name: "rua" });
  for (const dueDate of [civil(0), civil(2)]) {
    await write("/tasks", { title: "Pagar a luz", dueDate, labelIds: [label.id] });
    await write("/tasks", { title: "Levar o lixo", dueDate, labelIds: [label.id] });
  }
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  for (const path of ["today", "upcoming", `labels/${label.id}`]) {
    await page.goto(`/#/${path}`);
    await expect(task(page, "Levar o lixo").first()).toBeVisible();
    await expect(field(page)).toHaveCount(0);
    await page.keyboard.press("Control+f");
    await page.keyboard.type("luz");
    await expect(task(page, "Levar o lixo")).toHaveCount(0);
    await expect(task(page, "Pagar a luz").first()).toBeVisible();
  }
});

for (const layout of ["list", "table"] as const) {
  test(`mostra a tarefa encontrada em uma seção recolhida (${layout})`, async ({ page }) => {
    await openProject(page, layout);
    const found = task(page, "Regar as plantas").getByText("Regar as plantas", { exact: true });
    await page.getByRole("button", { name: "Recolher seção" }).last().click();
    await expect(found).not.toBeInViewport();
    await page.keyboard.press("Control+f");
    await page.keyboard.type("adubo");
    await expect(found).toBeInViewport();
    await expect(task(page, "Regar as plantas")).not.toHaveAttribute("inert");
    await expect(page.getByRole("button", { name: /^(Recolher|Expandir) seção$/ })).toHaveCount(0);
    // Desfazer o filtro devolve a seção como estava.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Expandir seção" })).toHaveCount(1);
    await expect(found).not.toBeInViewport();
  });
}
