import type { Page, Route } from "@playwright/test";
import type { TaskDetail } from "@feito/core/types";
import { expect, row, showDescription, test } from "./fixtures";
import { syncIndicator } from "./sync-indicator";

// Os testes de abertura offline cobrem o service worker. Aqui controlamos o transporte da fila.
test.use({ serviceWorkers: "block" });

const syncPath = "/api/v1/desktop-sync";
const savedId = /^[a-f0-9-]{36}$/;

type Push = { method: string; path: string; body?: { id?: string; title?: string } };

function syncPush(route: Route): Push | undefined {
  if (route.request().method() === "POST") return route.request().postDataJSON() as Push;
}

async function holdPush(page: Page, method: string, path: string) {
  const received = Promise.withResolvers<Push>();
  const release = Promise.withResolvers<void>();
  await page.route((url) => url.pathname === syncPath, async (route) => {
    const push = syncPush(route);
    if (!push || push.method !== method || push.path !== path) return route.fallback();
    received.resolve(push);
    await release.promise;
    await route.continue();
  });
  return { received: received.promise, release: () => release.resolve() };
}

type WriteGate = { arrived: boolean; release: () => void };
type TestWindow = Window & { feitoWriteGate?: WriteGate };

async function holdWrite(page: Page, method: string, path: string, fail = false) {
  await page.evaluate(({ method, path, fail }) => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message: { action?: string; id: number; request?: Push }) {
      const command = message.request;
      if (message.action !== "product" || command?.method !== method || command.path !== path) {
        return post.call(this, message);
      }
      const worker = this;
      const gate: WriteGate = {
        arrived: true,
        release() {
          if (Worker.prototype.postMessage === post) return;
          Worker.prototype.postMessage = post;
          if (fail) worker.dispatchEvent(new MessageEvent("message", {
            data: { id: message.id, error: "Synthetic local write failure" },
          }));
          else post.call(worker, message);
        },
      };
      (window as TestWindow).feitoWriteGate = gate;
    };
  }, { method, path, fail });
  return {
    received: () => expect.poll(() => page.evaluate(() => (window as TestWindow).feitoWriteGate?.arrived)).toBe(true),
    release: () => page.evaluate(() => (window as TestWindow).feitoWriteGate?.release()),
  };
}

test("Enter insere a tarefa na seção e mantém seu ID local ao sincronizar", async ({ page, api }) => {
  const { id: projectId } = await api<{ id: string }>("POST", "/projects", { name: "Projeto da criação imediata" });
  const { id: sectionId } = await api<{ id: string }>("POST", `/projects/${projectId}/sections`, { name: "Preparar" });
  await page.goto(`/projects/${projectId}`);
  const section = page.getByRole("region", { name: "Preparar", exact: true });
  await expect(section.locator(".count")).toHaveText("0");

  const push = await holdPush(page, "POST", "/tasks");
  const write = await holdWrite(page, "POST", "/tasks");
  const title = "Separar materiais";
  const task = row(page, title);
  await section.getByRole("button", { name: "Adicionar tarefa" }).click();
  const input = page.getByRole("textbox", { name: "Título da tarefa" });
  await input.fill(title);

  try {
    await input.press("Enter");
    await write.received();
    await expect(input).toHaveValue("");
    await expect(section.locator(task)).toBeVisible();
    await expect(section.locator(".count")).toHaveText("1");
    await expect(task).toHaveAttribute("data-task-id", /^pending:/);

    await write.release();
    await expect(task).toHaveAttribute("data-task-id", savedId);
    const id = (await task.getAttribute("data-task-id"))!;
    const operation = await push.received;
    expect(operation.body).toMatchObject({ id, title, projectId, sectionId });
    expect((await page.request.get(`/api/v1/tasks/${id}`)).status()).toBe(404);
    push.release();
    await expect.poll(async () => (await page.request.get(`/api/v1/tasks/${id}`)).status()).toBe(200);
    expect(await api("GET", `/tasks/${id}`)).toMatchObject({ id, title, projectId, sectionId, parentId: null });
    await expect(task).toHaveCount(1);
  } finally {
    await write.release();
    push.release();
  }
});

test("limpa o campo ao enviar e devolve o texto quando a gravação local falha", async ({ page, api, isMobile }) => {
  const { id: projectId } = await api<{ id: string }>("POST", "/projects", { name: "Projeto da criação recuperada" });
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("button", { name: "Adicionar tarefa", exact: true }).first().click();
  const write = await holdWrite(page, "POST", "/tasks", true);
  const input = page.getByRole("textbox", { name: "Título da tarefa" });
  const description = page.getByRole("textbox", { name: "Descrição" });
  // Ao perder o foco, a descrição vira pré-visualização: o texto devolvido aparece na região, não no campo.
  const preview = page.getByRole("region", { name: "Descrição", exact: true });
  await input.fill("Revisar orçamento");
  await showDescription(page, page);
  await description.fill("Conferir as três cotações");

  try {
    await input.press("Enter");
    await write.received();
    await expect(input).toHaveValue("");
    // No celular a descrição vazia sai da folha; em qualquer tela, o texto enviado não fica nela.
    await expect(preview.filter({ hasText: "Conferir as três cotações" })).toHaveCount(0);
    await expect(row(page, "Revisar orçamento")).toBeVisible();
    await write.release();
    await expect(row(page, "Revisar orçamento")).toBeHidden();
    await expect(input).toHaveValue("Revisar orçamento");
    // No celular a descrição devolvida volta como campo; no desktop, como prévia.
    if (isMobile) await expect(description).toHaveValue("Conferir as três cotações");
    else await expect(preview).toContainText("Conferir as três cotações");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Projeto da criação recuperada" })).toBeVisible();
    await expect(row(page, "Revisar orçamento")).toHaveCount(0);
  } finally {
    await write.release();
  }
});

test("mostra o texto da criação que falhou quando o campo já tem texto novo", async ({ page, api }) => {
  const { id: projectId } = await api<{ id: string }>("POST", "/projects", { name: "Projeto da criação listada" });
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("button", { name: "Adicionar tarefa", exact: true }).first().click();
  const write = await holdWrite(page, "POST", "/tasks", true);
  const input = page.getByRole("textbox", { name: "Título da tarefa" });
  await input.fill("Ligar para o fornecedor");
  await showDescription(page, page);
  await page.getByRole("textbox", { name: "Descrição" }).fill("Pedir o prazo de entrega");

  try {
    await input.press("Enter");
    await write.received();
    await expect(input).toHaveValue("");
    await input.fill("Outra ideia");
    await write.release();
    const recovery = page.getByRole("dialog", { name: "Tarefa não adicionada" });
    await expect(recovery).toBeVisible();
    await expect(recovery.getByText("Ligar para o fornecedor")).toBeVisible();
    await expect(recovery.getByText("Pedir o prazo de entrega")).toBeVisible();
    await expect(input).toHaveValue("Outra ideia");
    await recovery.getByRole("button", { name: "Fechar", exact: true }).click();
    await expect(recovery).toBeHidden();
  } finally {
    await write.release();
  }
});

test("captura rápida aparece em Hoje e o rollback de uma conclusão preserva a outra", async ({ page, api, isMobile }) => {
  const { referenceDate } = await api<{ referenceDate: string }>("GET", "/views/today");
  const first = await api<TaskDetail>("POST", "/tasks", { title: "Conferir materiais", dueDate: referenceDate });
  await page.goto("/today");
  const firstRow = row(page, first.title);
  await expect(firstRow).toBeVisible();
  if (isMobile) await page.getByRole("button", { name: "Adicionar tarefa", exact: true }).click();
  else await page.keyboard.press("q");
  const title = "Buscar ferramentas";
  const secondRow = row(page, title);
  const quickAdd = page.getByRole("dialog", { name: "Adicionar tarefa" });
  const quickTitle = quickAdd.getByRole("textbox", { name: "Título da tarefa" });
  await quickTitle.fill(title);
  await quickTitle.press("Enter");
  await expect(secondRow).toHaveAttribute("data-task-id", savedId);
  const secondId = (await secondRow.getAttribute("data-task-id"))!;
  await expect.poll(async () => (await page.request.get(`/api/v1/tasks/${secondId}`)).status()).toBe(200);
  expect(await api("GET", `/tasks/${secondId}`)).toMatchObject({ dueDate: referenceDate });
  await page.keyboard.press("Escape");

  const write = await holdWrite(page, "POST", `/tasks/${first.id}/complete`, true);
  const complete = (label: string) => row(page, label).getByRole("button", { name: new RegExp(`^Concluir “${label}”`) }).click();
  try {
    await complete(first.title);
    await write.received();
    await expect(firstRow).toBeHidden();
    await expect(secondRow).toBeVisible();

    await complete(title);
    await expect(secondRow).toBeHidden();
    await write.release();
    await expect(firstRow).toBeVisible();
    await expect(secondRow).toBeHidden();
    expect(await api("GET", `/tasks/${first.id}`)).toMatchObject({ status: "active" });
    await expect.poll(() => api<TaskDetail>("GET", `/tasks/${secondId}`).then(({ status }) => status)).toBe("completed");
  } finally {
    await write.release();
  }
});

test("reagendamento remove de Hoje e inclui em Em breve antes da sincronização", async ({ page, api }, testInfo) => {
  const { referenceDate } = await api<{ referenceDate: string }>("GET", "/views/today");
  const task = await api<TaskDetail>("POST", "/tasks", { title: "Separar as ferramentas", dueDate: referenceDate });
  const tomorrow = page.getByRole("region", { name: /^Amanhã · / });
  await page.goto("/upcoming");
  await expect(page.getByRole("button", { name: /^Adicionar tarefa em / }).first()).toBeVisible();
  await page.getByRole("link", { name: /^Hoje/ }).click();

  const taskRow = row(page, task.title);
  await taskRow.getByRole("button", { name: new RegExp(`^${task.title}`) }).click();
  const detail = page.getByRole("dialog", { name: task.title, exact: true });
  const push = await holdPush(page, "PATCH", `/tasks/${task.id}`);
  try {
    await detail.getByRole("button", { name: "Hoje", exact: true }).click();
    const date = page.getByRole("dialog", { name: "Data", exact: true });
    await date.getByRole("button", { name: /Amanhã/ }).click();
    if (testInfo.project.name === "celular") await date.getByRole("button", { name: "Salvar", exact: true }).tap();
    await push.received;
    await expect(detail.getByRole("button", { name: "Amanhã", exact: true })).toBeVisible();
    await detail.getByRole("button", { name: "Fechar (Esc)" }).click();
    await expect(taskRow).toBeHidden();

    await page.getByRole("link", { name: "Em breve", exact: true }).click();
    await expect(tomorrow.locator(taskRow)).toBeVisible();
    expect(await api("GET", `/tasks/${task.id}`)).toMatchObject({ dueDate: referenceDate });
    push.release();
    await expect.poll(() => api<TaskDetail>("GET", `/tasks/${task.id}`).then(({ dueDate }) => dueDate)).not.toBe(referenceDate);
    await expect(tomorrow.locator(taskRow)).toBeVisible();
  } finally {
    push.release();
  }
});

test("conclusão recorrente adianta a data e Desfazer restaura a ocorrência antes da sincronização", async ({ page, api }) => {
  const { referenceDate } = await api<{ referenceDate: string }>("GET", "/views/today");
  const series = await api<TaskDetail>("POST", "/tasks", {
    title: "Regar as plantas", dueDate: referenceDate, dueTime: "09:30", recurrence: { frequency: "daily" },
  });
  const task = await api<TaskDetail>("PATCH", `/tasks/${series.id}`, {
    revision: series.revision, dueTime: "06:00",
  });
  const tomorrow = page.getByRole("region", { name: /^Amanhã · / });
  const todayLink = page.getByRole("link", { name: /^Hoje/ });
  await page.goto("/upcoming");
  await expect(page.getByRole("button", { name: /^Adicionar tarefa em / }).first()).toBeVisible();
  await todayLink.click();
  const taskRow = page.locator(`[data-task-id="${task.id}"]`);
  await expect(taskRow).toContainText("06:00");
  const complete = await holdPush(page, "POST", `/tasks/${task.id}/complete`);
  const undo = await holdPush(page, "POST", `/tasks/${task.id}/undo-completion`);
  const undoButton = page.getByRole("status").getByRole("button", { name: "Desfazer", exact: true });

  try {
    await taskRow.getByRole("button", { name: /^Concluir “Regar as plantas”/ }).click();
    await complete.received;
    await expect(taskRow).toBeHidden();
    await page.getByRole("link", { name: "Em breve", exact: true }).click();
    await expect(tomorrow.locator(taskRow)).toContainText("06:00");
    expect(await api("GET", `/tasks/${task.id}`)).toMatchObject({ occurrenceId: task.occurrenceId });

    await undoButton.click();
    await expect(taskRow).toBeHidden();
    await todayLink.click();
    await expect(taskRow).toContainText("06:00");
    complete.release();
    await undo.received;
    const advanced = await api<TaskDetail>("GET", `/tasks/${task.id}`);
    expect(advanced.occurrenceId).not.toBe(task.occurrenceId);
    expect(advanced.dueDate).not.toBe(referenceDate);
    expect(advanced.dueTime).toBe("06:00");
    undo.release();
    await expect.poll(() => api("GET", `/tasks/${task.id}`)).toMatchObject({
      dueDate: referenceDate, dueTime: "06:00", occurrenceId: task.occurrenceId,
    });
    await expect(taskRow).toContainText("06:00");
  } finally {
    complete.release();
    undo.release();
  }
});

test("a subtarefa da fila continua visível após falha de rede e reabertura", async ({ page, context, api }) => {
  const parent = await api<TaskDetail>("POST", "/tasks", { title: "Montar a estante" });
  await page.goto("/inbox");
  const parentButton = row(page, parent.title).getByRole("button", { name: /^Montar a estante(?: |$)/ });
  await parentButton.click();
  const detail = page.getByRole("dialog", { name: parent.title, exact: true });
  await detail.getByRole("button", { name: "Adicionar subtarefa" }).click();
  const quickAdd = page.getByRole("dialog", { name: "Adicionar tarefa" });
  const title = "Medir os suportes";
  const input = quickAdd.getByRole("textbox", { name: "Título da tarefa" });
  let attempts = 0;
  const matchSync = (url: URL) => url.pathname === syncPath;
  const abort = (route: Route) => {
    if (syncPush(route)?.body?.title !== title) return route.fallback();
    attempts++;
    return route.abort("failed");
  };
  await page.route(matchSync, abort);
  await input.fill(title);
  await input.press("Enter");
  await expect.poll(() => attempts).toBeGreaterThan(0);
  const child = detail.getByText(title, { exact: true });
  await expect(child).toBeVisible();
  expect(await api("GET", `/tasks/${parent.id}`)).toMatchObject({ childIds: [] });

  await page.reload();
  await parentButton.click();
  await expect(child).toBeVisible();
  const status = syncIndicator(page);
  await status.expectLabel("Sincronização interrompida · 1 alteração pendente");
  await context.setOffline(true);
  await status.expectLabel("Sem conexão · 1 alteração pendente");
  await page.unroute(matchSync, abort);
  await context.setOffline(false);
  await expect.poll(() => api<TaskDetail>("GET", `/tasks/${parent.id}`).then(({ childIds }) => childIds.length)).toBe(1);
  await expect(child).toBeVisible();
});
