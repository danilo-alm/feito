import { readFile } from "node:fs/promises";
import type { Locator, Page } from "@playwright/test";
import type { TaskAttachments, TaskDetail } from "@feito/core/types";
import { expect, test } from "./fixtures";

test.skip(({ browserName }) => browserName !== "chromium", "O microfone sintético só existe no Chromium");

/** Foto sintética desenhada pelo próprio navegador. */
async function photo(page: Page, name: string, color: string) {
  const data = await page.evaluate((fill) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 800, height: 600 });
    const context = canvas.getContext("2d")!;
    context.fillStyle = fill;
    context.fillRect(0, 0, 800, 600);
    return canvas.toDataURL("image/png").split(",")[1];
  }, color);
  return { name, mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

async function paste(page: Page, image?: Awaited<ReturnType<typeof photo>>, text?: string) {
  return page.evaluate(({ name, type, data, text }) => {
    const clipboardData = new DataTransfer();
    if (text) clipboardData.setData("text/plain", text);
    if (name && data) {
      const bytes = Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0));
      clipboardData.items.add(new File([bytes], name, { type }));
    }
    const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true, composed: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event.defaultPrevented;
  }, { name: image?.name, type: image?.mimeType, data: image?.buffer.toString("base64"), text });
}

/** Como o WebKitGTK cola: o evento chega vazio, mesmo para texto, e a imagem só existe em `navigator.clipboard.read()`. */
async function pasteFromLinux(page: Page, image: Awaited<ReturnType<typeof photo>>) {
  return page.evaluate(({ type, data }) => {
    const bytes = Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0));
    const item = new ClipboardItem({ [type]: new Blob([bytes], { type }), "text/plain": new Blob(["ignorado"]) });
    Object.defineProperty(navigator.clipboard, "read", { configurable: true, value: async () => [item] });
    const event = new ClipboardEvent("paste", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true, composed: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event.defaultPrevented;
  }, { type: image.mimeType, data: image.buffer.toString("base64") });
}

async function choose(page: Page, scope: Locator, button: string, item: string, files: Parameters<Locator["setInputFiles"]>[0]) {
  await scope.getByRole("button", { name: button, exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: item, exact: true }).click();
  await (await chooser).setFiles(files);
}

const shot = async (page: Page, name: string) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: test.info().outputPath(`${name}-${colorScheme}.png`) });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
};

const loaded = (image: Locator, width: number) =>
  expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(width);
const THUMBNAIL = 320;
const ORIGINAL = 800;

test("cola imagens no detalhe com o título, a descrição ou nenhum campo focado", async ({ page, api, isMobile }) => {
  const task = await api<TaskDetail>("POST", "/tasks", { title: `Colar imagem ${crypto.randomUUID()}` });
  await page.goto(`/inbox?task=${task.id}`);
  const detail = page.getByRole("dialog", { name: task.title, exact: true });
  const title = detail.getByRole("textbox", { name: "Título", exact: true });
  const description = detail.getByRole("textbox", { name: "Descrição", exact: true });
  await title.focus();
  expect(await paste(page, undefined, "Texto comum")).toBe(false);
  expect(await paste(page, await photo(page, "titulo.png", "#54705f"), "Descrição alternativa da foto")).toBe(true);
  await expect(title).toHaveValue(task.title);
  await expect(title).toBeFocused();

  // No celular a descrição só vira campo no modo Editar tarefa, que é só para o texto e não anexa.
  if (!isMobile) {
    await description.focus();
    expect(await paste(page, await photo(page, "descricao.png", "#4d6a94"))).toBe(true);
    await expect(description).toHaveValue("");
    await expect(description).toBeFocused();
    await description.evaluate((element) => element.blur());
  } else await title.evaluate((element) => element.blur());
  await expect(page.locator("body")).toBeFocused();
  expect(await paste(page, await photo(page, "sem-foco.png", "#a06657"))).toBe(true);

  const section = detail.getByRole("region", { name: "Anexos", exact: true });
  const names = isMobile ? ["titulo.png", "sem-foco.png"] : ["titulo.png", "descricao.png", "sem-foco.png"];
  await expect(section.getByRole("button", { name: /^Abrir / })).toHaveCount(names.length);
  await expect.poll(async () => (await api<TaskAttachments>("GET", `/tasks/${task.id}/attachments`)).attachments.map(({ name }) => name))
    .toEqual(names);
});

test("cola imagens quando o evento chega sem dados, como no WebKitGTK", async ({ page, api, isMobile }) => {
  test.skip(isMobile, "O WebKitGTK é o do app de desktop no Linux");
  const task = await api<TaskDetail>("POST", "/tasks", { title: `Colar no Linux ${crypto.randomUUID()}` });
  await page.goto(`/inbox?task=${task.id}`);
  const detail = page.getByRole("dialog", { name: task.title, exact: true });
  const description = detail.getByRole("textbox", { name: "Descrição", exact: true });
  await description.focus();
  expect(await pasteFromLinux(page, await photo(page, "linux.png", "#54705f"))).toBe(false);
  await expect(description).toHaveValue("");

  const section = detail.getByRole("region", { name: "Anexos", exact: true });
  await expect(section.getByRole("button", { name: /^Abrir / })).toHaveCount(1);
  await expect.poll(async () => (await api<TaskAttachments>("GET", `/tasks/${task.id}/attachments`)).attachments.map(({ name, contentType }) => [name, contentType]))
    .toEqual([["image.png", "image/png"]]);
});

test("guarda a imagem colada no editor inline e anexa após criar a tarefa", async ({ page, api }) => {
  const { id: projectId } = await api<{ id: string }>("POST", "/projects", { name: "Projeto para colar imagem" });
  const title = `Tarefa inline ${crypto.randomUUID()}`;
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("button", { name: "Adicionar tarefa", exact: true }).first().click();
  const editor = page.getByRole("form", { name: "Adicionar tarefa", exact: true });
  const field = editor.getByRole("textbox", { name: "Título da tarefa" });
  await field.fill(title);
  expect(await paste(page, await photo(page, "rascunho.png", "#54705f"), "Imagem copiada")).toBe(true);
  await expect(editor.getByRole("list", { name: "Anexos desta tarefa" }).getByText("rascunho.png")).toBeVisible();
  await expect(field).toHaveValue(title);
  await field.press("Enter");

  const created = page.locator("[data-task-id]").filter({ hasText: title });
  await expect(created).toBeVisible();
  await expect.poll(async () => {
    const id = await created.getAttribute("data-task-id");
    const result = await api<TaskAttachments>("GET", `/tasks/${id}/attachments`).catch(() => null);
    return result?.attachments.map(({ name }) => name);
  }).toEqual(["rascunho.png"]);
});

test("anexa arquivos e fotos, abre as fotos, baixa e exclui", async ({ page, api, isMobile }) => {
  const task = await api<TaskDetail>("POST", "/tasks", { title: `Anexos ${crypto.randomUUID()}` });
  const list = () => api<TaskAttachments>("GET", `/tasks/${task.id}/attachments`);
  const downloads: string[] = [];
  page.on("request", (request) => { if (/\/attachments\/[^/]+\/content$/.test(request.url())) downloads.push(request.url()); });
  await page.goto(`/inbox?task=${task.id}`);
  const detail = page.getByRole("dialog", { name: task.title, exact: true });
  const section = detail.getByRole("region", { name: "Anexos", exact: true });
  const attachLabel = isMobile ? "Anexar" : "Anexar arquivo";
  await choose(page, detail, attachLabel, isMobile ? "Escolher da galeria" : "Foto", [
    await photo(page, "verde.png", "#54705f"), await photo(page, "azul.png", "#4d6a94"),
  ]);
  await expect(section.getByRole("button", { name: /^Abrir / })).toHaveCount(2);
  await loaded(section.getByRole("button", { name: "Abrir verde.png" }).locator("img"), THUMBNAIL);
  await choose(page, detail, attachLabel, isMobile ? "Arquivo" : "Arquivo do computador", {
    name: "orçamento da pintura.txt", mimeType: "text/plain", buffer: Buffer.from("R$ 800"),
  });
  await expect(section.getByText("orçamento da pintura.txt")).toBeVisible();
  await expect.poll(async () => (await list()).attachments.map(({ name }) => name))
    .toEqual(["verde.png", "azul.png", "orçamento da pintura.txt"]);
  await shot(page, "detalhe");

  // A lista mostra só as miniaturas. O original é baixado quando a foto abre.
  expect(downloads).toEqual([]);
  await section.getByRole("button", { name: "Abrir verde.png" }).click();
  const viewer = page.getByRole("dialog", { name: "verde.png", exact: true });
  await expect(viewer.getByText("Foto 1 de 2")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  const second = page.getByRole("dialog", { name: "azul.png", exact: true });
  await expect(second.getByText("Foto 2 de 2")).toBeVisible();
  await loaded(second.getByRole("img", { name: "azul.png" }), ORIGINAL);
  await shot(page, "foto");
  await page.keyboard.press("Escape");
  await expect(second).toHaveCount(0);
  await expect(detail).toBeVisible();

  // Os anexos vêm do servidor, e não da memória da aba.
  downloads.length = 0;
  await page.reload();
  await loaded(section.getByRole("button", { name: "Abrir azul.png" }).locator("img"), THUMBNAIL);
  expect(downloads).toEqual([]);
  const download = page.waitForEvent("download");
  await section.getByRole("button", { name: "Baixar orçamento da pintura.txt" }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toBe("orçamento da pintura.txt");
  expect(await readFile(await saved.path(), "utf8")).toBe("R$ 800");

  await section.getByRole("button", { name: "Excluir orçamento da pintura.txt" }).click();
  await page.getByRole("button", { name: "Excluir", exact: true }).click();
  await expect(section.getByText("orçamento da pintura.txt")).toHaveCount(0);
  await expect.poll(async () => (await list()).attachments.length).toBe(2);
});

/** Arraste sintético com um arquivo, vindo de outro app ou de uma foto do próprio app. */
async function drag(source: Locator | null, target: Locator, image: Awaited<ReturnType<typeof photo>>) {
  const transfer = await target.page().evaluateHandle(({ name, type, data }) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0))], name, { type }));
    return transfer;
  }, { name: image.name, type: image.mimeType, data: image.buffer.toString("base64") });
  await source?.dispatchEvent("dragstart", { dataTransfer: transfer });
  await target.dispatchEvent("dragover", { dataTransfer: transfer });
  await target.dispatchEvent("drop", { dataTransfer: transfer });
  await source?.dispatchEvent("dragend", { dataTransfer: transfer });
}

test("arrasta a foto aberta para fora sem anexá-la de novo", async ({ page, api, isMobile }) => {
  test.skip(isMobile, "Arrastar para outro app é coisa de mouse");
  const task = await api<TaskDetail>("POST", "/tasks", { title: `Arrastar foto ${crypto.randomUUID()}` });
  const list = () => api<TaskAttachments>("GET", `/tasks/${task.id}/attachments`);
  await page.goto(`/inbox?task=${task.id}`);
  const detail = page.getByRole("dialog", { name: task.title, exact: true });
  const tile = detail.getByRole("button", { name: "Abrir quintal.png" });
  const target = detail.getByRole("textbox", { name: "Título", exact: true });

  // Um arquivo vindo de fora anexa; a miniatura arrastada da própria tarefa, não.
  await drag(null, target, await photo(page, "quintal.png", "#54705f"));
  await loaded(tile.locator("img"), THUMBNAIL);
  await drag(tile.locator("img"), target, await photo(page, "quintal.png", "#54705f"));
  await expect.poll(async () => (await list()).attachments.length).toBe(1);
  await expect(detail.getByRole("button", { name: /^Abrir / })).toHaveCount(1);

  // A foto ampliada entrega o original, com o nome, a quem receber o arraste.
  await tile.click();
  const viewer = page.getByRole("dialog", { name: "quintal.png", exact: true });
  const image = viewer.getByRole("img", { name: "quintal.png" });
  await loaded(image, ORIGINAL);
  await expect(image).toHaveAttribute("draggable", "true");
  const download = await image.evaluate((node) => {
    const dataTransfer = new DataTransfer();
    node.dispatchEvent(new DragEvent("dragstart", { dataTransfer, bubbles: true, cancelable: true }));
    node.dispatchEvent(new DragEvent("dragend", { dataTransfer, bubbles: true }));
    return dataTransfer.getData("DownloadURL");
  });
  expect(download).toMatch(/^image\/png:quintal\.png:blob:/);
  await viewer.getByRole("button", { name: "Aumentar zoom" }).click();
  await expect(image).toHaveAttribute("draggable", "false");
});

test("cria a miniatura que falta quando a foto é aberta", async ({ page, api, isMobile }) => {
  const task = await api<TaskDetail>("POST", "/tasks", { title: `Miniatura ${crypto.randomUUID()}` });
  await page.goto(`/inbox?task=${task.id}`);
  const detail = page.getByRole("dialog", { name: task.title, exact: true });
  const tile = detail.getByRole("button", { name: "Abrir sala.png" });
  await page.route("**/api/v1/attachments/*/thumbnail", (route) => route.abort());
  await choose(page, detail, isMobile ? "Anexar" : "Anexar arquivo", isMobile ? "Escolher da galeria" : "Foto",
    await photo(page, "sala.png", "#54705f"));
  await expect(tile.locator("svg")).toBeVisible();
  await page.unroute("**/api/v1/attachments/*/thumbnail");
  await tile.click();
  const viewer = page.getByRole("dialog", { name: "sala.png", exact: true });
  await loaded(viewer.getByRole("img", { name: "sala.png" }), ORIGINAL);
  await expect.poll(async () => (await api<TaskAttachments>("GET", `/tasks/${task.id}/attachments`)).attachments[0].thumbnail)
    .toMatch(/^\/9j\//);
  await page.keyboard.press("Escape");
  await loaded(tile.locator("img"), THUMBNAIL);
});

test("mostra o envio que falhou e repete sem duplicar", async ({ page, api, isMobile }) => {
  const task = await api<TaskDetail>("POST", "/tasks", { title: `Falha ${crypto.randomUUID()}` });
  await page.goto(`/inbox?task=${task.id}`);
  const detail = page.getByRole("dialog", { name: task.title, exact: true });
  const section = detail.getByRole("region", { name: "Anexos", exact: true });
  const url = `**/api/v1/tasks/${task.id}/attachments`;
  await page.route(url, (route) => route.request().method() === "POST" ? route.abort() : route.fallback());
  await choose(page, detail, isMobile ? "Anexar" : "Anexar arquivo", isMobile ? "Arquivo" : "Arquivo do computador", {
    name: "nota.txt", mimeType: "text/plain", buffer: Buffer.from("nota"),
  });
  await expect(section.getByRole("button", { name: "Tentar de novo" })).toBeInViewport({ ratio: 1 });
  await shot(page, "falha");
  await page.unroute(url);
  await section.getByRole("button", { name: "Tentar de novo" }).click();
  await expect(section.getByRole("button", { name: "Tentar de novo" })).toHaveCount(0);
  await expect.poll(async () => (await api<TaskAttachments>("GET", `/tasks/${task.id}/attachments`)).attachments.length).toBe(1);
});

test("grava um áudio, escolhe o microfone, ouve e anexa", async ({ page, api, isMobile }) => {
  const task = await api<TaskDetail>("POST", "/tasks", { title: `Áudio ${crypto.randomUUID()}` });
  await page.goto(`/inbox?task=${task.id}`);
  const detail = page.getByRole("dialog", { name: task.title, exact: true });
  await detail.getByRole("button", { name: isMobile ? "Anexar" : "Anexar arquivo", exact: true }).click();
  await shot(page, "menu");
  await page.getByRole("menuitem", { name: "Gravar áudio" }).click();
  const recorder = page.getByRole("dialog", { name: "Gravar áudio", exact: true });
  await recorder.getByRole("button", { name: /^Microfone/ }).click();
  const devices = page.getByRole("listbox", { name: "Microfone" });
  await devices.getByRole("option", { name: /Fake Audio Input 1/ }).click();
  await expect(recorder.getByRole("button", { name: /^Microfone/ })).toContainText("Fake Audio Input 1");
  await shot(page, "microfone");
  await recorder.getByRole("button", { name: "Começar a gravar" }).click();
  await expect(recorder.getByRole("timer")).toHaveText("0:02", { timeout: 6_000 });
  // Esc não joga a gravação fora.
  await page.keyboard.press("Escape");
  await expect(recorder.getByRole("heading", { name: "Gravando" })).toBeVisible();
  await shot(page, "gravando");
  await recorder.getByRole("button", { name: "Parar" }).click();
  await recorder.getByLabel("Nome").fill("Ideia da sala");
  await shot(page, "revisao");
  await recorder.getByRole("button", { name: "Anexar áudio" }).click();
  await expect(recorder).toHaveCount(0);

  const section = detail.getByRole("region", { name: "Anexos", exact: true });
  await expect(section.getByText(/^Ideia da sala\./)).toBeVisible();
  await expect.poll(async () => (await api<TaskAttachments>("GET", `/tasks/${task.id}/attachments`)).attachments)
    .toMatchObject([{ kind: "audio", durationMs: expect.any(Number) }]);
  await page.reload();
  await section.getByRole("button", { name: /^Ouvir / }).click();
  await expect(section.getByRole("button", { name: /^Pausar / })).toBeVisible();
  await expect.poll(() => section.getByRole("slider").inputValue().then(Number)).toBeGreaterThan(0);
  await shot(page, "player");
});

test("explica o microfone bloqueado e oferece enviar um arquivo", async ({ page, api, isMobile }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
  });
  const task = await api<TaskDetail>("POST", "/tasks", { title: `Bloqueado ${crypto.randomUUID()}` });
  await page.goto(`/inbox?task=${task.id}`);
  const detail = page.getByRole("dialog", { name: task.title, exact: true });
  await detail.getByRole("button", { name: isMobile ? "Anexar" : "Anexar arquivo", exact: true }).click();
  await page.getByRole("menuitem", { name: "Gravar áudio" }).click();
  const recorder = page.getByRole("dialog", { name: "Gravar áudio", exact: true });
  await expect(recorder.getByRole("alert")).toContainText("O Feito não tem acesso ao microfone");
  await shot(page, "bloqueado");
  const chooser = page.waitForEvent("filechooser");
  await recorder.getByRole("button", { name: "Enviar um arquivo" }).click();
  await chooser;
});

test("envia os anexos escolhidos ao adicionar a tarefa", async ({ page, api, isMobile }) => {
  const title = `Com anexos ${crypto.randomUUID()}`;
  await page.goto("/inbox");
  await expect(page.getByRole("heading", { name: "Entrada", level: 1 })).toBeVisible();
  if (isMobile) await page.locator("button[aria-label='Adicionar tarefa']").click();
  else await page.keyboard.press("q");
  const composer = page.getByRole("dialog", { name: "Adicionar tarefa" });
  await composer.getByLabel("Título da tarefa").fill(title);
  await choose(page, composer, "Anexar", isMobile ? "Escolher da galeria" : "Foto", await photo(page, "sala.png", "#54705f"));
  await choose(page, composer, "Anexar", isMobile ? "Arquivo" : "Arquivo do computador", {
    name: "medidas.txt", mimeType: "text/plain", buffer: Buffer.from("3 x 4"),
  });
  const tray = composer.getByRole("list", { name: "Anexos desta tarefa" });
  await expect(tray.getByRole("listitem")).toHaveCount(2);
  await shot(page, "adicionar");
  await composer.getByLabel("Título da tarefa").press("Enter");
  const created = page.locator("[data-task-id]").filter({ hasText: title });
  await expect(created).toBeVisible();
  // A linha otimista troca de ID quando a criação é confirmada.
  await expect.poll(async () => {
    const id = await created.getAttribute("data-task-id");
    const page = await api<TaskAttachments>("GET", `/tasks/${id}/attachments`).catch(() => null);
    return page?.attachments.map(({ name }) => name);
  })
    .toEqual(["sala.png", "medidas.txt"]);
});
