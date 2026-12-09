import { expect, type Page } from "@playwright/test";
import type { Layout } from "@feito/core/types";
import { handleLocal, type Workspace } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

/** Data civil no fuso padrão do espaço, deslocada em dias. */
function civil(offset: number) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Maceio" }).format(new Date());
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

async function openAgenda(page: Page, path: string, preferences: { todayLayout?: Layout; todayTimeline?: boolean } = {},
  extraTasks: { title: string; dueDate: string; dueTime?: string }[] = []) {
  let workspace = newPortugueseWorkspace();
  Object.assign(workspace.preferences, preferences);
  const write = async (route: string, body: object) => {
    const result = await handleLocal(workspace, { method: "POST", path: route, body });
    expect(result.status).toBeLessThan(400);
    workspace = result.workspace;
    return result.body as { id: string };
  };
  const project = await write("/projects", { name: "Casa" });
  await write("/tasks", { title: "Pagar a conta de luz", projectId: project.id, dueDate: civil(-2) });
  await write("/tasks", { title: "Regar as plantas", dueDate: civil(0) });
  await write("/tasks", { title: "Reunião de obra", projectId: project.id, dueDate: civil(0), dueTime: "09:00" });
  await write("/tasks", { title: "Comprar tinta", projectId: project.id, dueDate: civil(1) });
  await write("/tasks", { title: "Pintar a sala", projectId: project.id, dueDate: civil(3), dueTime: "14:00" });
  for (const task of extraTasks) await write("/tasks", task);
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto(path);
}

async function savedWorkspace(page: Page) {
  return page.evaluate(async () => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const meta = await internals.invoke("read_meta") as { generation: number; epoch: string; spaceId: string };
    return internals.invoke("read_layer", { selection: { spaceId: meta.spaceId, generation: meta.generation, epoch: meta.epoch }, layer: "working" }) as Promise<Workspace>;
  });
}

async function savedPreferences(page: Page) {
  return (await savedWorkspace(page)).preferences;
}

async function pickLayout(page: Page, current: string, next: string) {
  await page.getByRole("button", { name: `Mostrar: ${current}` }).click();
  await page.getByRole("radiogroup", { name: "Layout" }).getByRole("radio", { name: next }).click();
  await page.keyboard.press("Escape");
}

test("Hoje abre na Agenda, troca entre os layouts e guarda a escolha na conta", async ({ page }) => {
  await openAgenda(page, "/#/today");
  await expect(page.getByRole("heading", { name: "Hoje", level: 1 })).toBeVisible();
  await expect(page.locator(".tb .tb-tools-wide .tool-btn .tool-label")).toHaveText("Agenda");
  // Sem escolha salva, Hoje abre na Agenda: com horário na régua, atrasadas e sem horário ao lado.
  await expect(page.getByRole("region", { name: "Com horário" })).toContainText("Reunião de obra");
  await expect(page.getByRole("region", { name: "Atrasadas" })).toContainText("Pagar a conta de luz");
  await expect(page.getByRole("region", { name: "Sem horário" })).toContainText("Regar as plantas");
  await page.screenshot({ path: test.info().outputPath("hoje-linha-do-dia.png") });

  await pickLayout(page, "Agenda", "Painel");
  const columns = page.locator(".agenda-board .column");
  // No Painel de Hoje cada projeto vira uma coluna, com a Entrada primeiro e as atrasadas no próprio projeto.
  await expect(columns.locator(".col-h")).toHaveText(["Entrada1", "Casa2"]);
  await expect(columns.nth(0)).toContainText("Regar as plantas");
  await expect(columns.nth(1)).toContainText("Pagar a conta de luz");
  await expect(columns.nth(1)).toContainText("Reunião de obra");
  await columns.nth(1).getByRole("button", { name: "Adicionar tarefa" }).click();
  await page.keyboard.type("Comprar cimento");
  await page.keyboard.press("Enter");
  await expect(columns.nth(1)).toContainText("Comprar cimento");
  await page.keyboard.press("Escape");
  await expect.poll(() => savedPreferences(page)).toMatchObject({ todayLayout: "board", todayTimeline: false });
  await page.screenshot({ path: test.info().outputPath("hoje-painel.png") });

  // Hoje não tem Calendário: a Agenda já mostra o dia por horário.
  await page.getByRole("button", { name: "Mostrar: Painel" }).click();
  await expect(page.getByRole("radiogroup", { name: "Layout" }).getByRole("radio")).toHaveText(["Agenda", "Lista", "Painel", "Tabela"]);
  await page.keyboard.press("Escape");

  await pickLayout(page, "Painel", "Tabela");
  await expect(page.getByRole("table", { name: "Tarefas" }).getByRole("rowgroup", { name: "Atrasadas" })).toContainText("Pagar a conta de luz");
  await page.screenshot({ path: test.info().outputPath("hoje-tabela.png") });

  await pickLayout(page, "Tabela", "Lista");
  await expect(page.locator(".agenda-board, .pcal, .ptable")).toHaveCount(0);
  await expect(page.getByText("Regar as plantas")).toBeVisible();
  await expect.poll(() => savedPreferences(page)).toMatchObject({ todayLayout: "list" });

  await pickLayout(page, "Lista", "Agenda");
  await expect(page.getByRole("region", { name: "Com horário" })).toContainText("Reunião de obra");
  await expect.poll(() => savedPreferences(page)).toMatchObject({ todayLayout: "list", todayTimeline: true });
});

test("Hoje em Lista mantém o projeto no canto inferior direito ao revelar as ações", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openAgenda(page, "/#/today", { todayLayout: "list", todayTimeline: false });
  const title = "Reunião de obra";
  const task = page.locator(".task").filter({ has: page.getByRole("button", { name: title, exact: true }) });
  const titleText = task.getByText(title, { exact: true });
  const project = task.getByRole("button", { name: "Mover para… (atual: Casa)" });
  const actions = task.locator(".t-acts");
  await expect(actions).toHaveCSS("opacity", "0");
  await expect(actions).toHaveCSS("transition-duration", "0s");
  const titleBox = (await titleText.boundingBox())!;
  const projectBox = (await project.boundingBox())!;
  const actionsBox = (await actions.boundingBox())!;
  expect(projectBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
  expect(projectBox.x).toBeGreaterThanOrEqual(titleBox.x + titleBox.width);
  expect(projectBox.x + projectBox.width).toBeCloseTo(actionsBox.x + actionsBox.width);
  expect(actionsBox.y).toBeLessThan(projectBox.y);

  await titleText.hover();
  await expect(actions).toHaveCSS("opacity", "1");
  expect(await project.boundingBox()).toEqual(projectBox);
  expect(await actions.boundingBox()).toEqual(actionsBox);
  expect(await titleText.boundingBox()).toEqual(titleBox);

  await page.mouse.move(0, 0);
  const menu = task.getByRole("button", { name: `Ações de “${title}”` });
  await menu.focus();
  await expect(actions).toHaveCSS("opacity", "1");
  await menu.press("Enter");
  await expect(page.getByRole("menu", { name: title })).toBeVisible();
});

test("Agenda e Painel mostram o projeto ao lado dos outros metadados", async ({ page }) => {
  await openAgenda(page, "/#/today");
  const overdue = page.getByRole("region", { name: "Atrasadas" }).locator(".task");
  const expectInlineProject = async (task: ReturnType<Page["locator"]>) => {
    const date = task.locator(".t-meta > .m-date");
    const project = task.locator(".t-meta > .t-origin");
    await expect(project).toHaveText("Casa");
    const dateBox = (await date.boundingBox())!;
    const projectBox = (await project.boundingBox())!;
    expect(projectBox.y + projectBox.height / 2).toBeCloseTo(dateBox.y + dateBox.height / 2);
    expect(projectBox.x).toBeGreaterThan(dateBox.x + dateBox.width);
  };
  await expectInlineProject(overdue);

  await page.goto("/#/upcoming");
  await pickLayout(page, "Lista", "Painel");
  const card = page.locator(".card").filter({ hasText: "Pintar a sala" });
  await expectInlineProject(card);
  await expect(card.locator(".t-acts")).toHaveCSS("opacity", "0");
  await card.hover();
  await expect(card.locator(".t-acts")).toHaveCSS("opacity", "1");
});

test("Hoje vazio mostra Tudo em dia em todos os layouts", async ({ page }) => {
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/today");
  const clear = page.getByText("Tudo em dia", { exact: true });
  // Na Agenda, a ilustração fica em Sem horário, no lugar da dica.
  await expect(page.getByRole("region", { name: "Sem horário" }).getByText("Tudo em dia", { exact: true })).toBeVisible();
  await expect(page.getByText("Nada sem horário hoje.")).toHaveCount(0);

  await pickLayout(page, "Agenda", "Tabela");
  await expect(page.getByRole("table", { name: "Tarefas" }).getByText("Tudo em dia", { exact: true })).toBeVisible();

  await pickLayout(page, "Tabela", "Lista");
  await expect(clear).toBeVisible();

  // No Painel, a coluna solitária da Entrada dá lugar à ilustração, com o botão de adicionar.
  await pickLayout(page, "Lista", "Painel");
  await expect(clear).toBeVisible();
  await expect(page.locator(".agenda-board .column")).toHaveCount(0);
  await page.locator(".agenda-clear").getByRole("button", { name: "Adicionar tarefa" }).click();
  await page.keyboard.type("Regar as plantas");
  await page.keyboard.press("Enter");
  await expect(page.locator(".agenda-board .column .col-h")).toHaveText(["Entrada1"]);
  await expect(clear).toHaveCount(0);
});

test("a Entrada não oferece o Painel", async ({ page }) => {
  await openAgenda(page, "/#/inbox");
  await page.getByRole("button", { name: "Mostrar: Lista" }).click();
  await expect(page.getByRole("radiogroup", { name: "Layout do projeto" }).getByRole("radio")).toHaveText(["Lista", "Calendário", "Tabela"]);
  await page.keyboard.press("Escape");
});

test("Agenda permite mover uma tarefa com horário em passos de 15 minutos", async ({ page }) => {
  const date = civil(0);
  await page.clock.setFixedTime(new Date(`${date}T15:00:00Z`));
  await openAgenda(page, "/#/today");
  const title = "Reunião de obra";
  const agenda = page.getByRole("region", { name: "Com horário" });
  const block = agenda.locator(".tl-block").filter({ hasText: title });
  const task = block.getByRole("button", { name: title, exact: true });
  const time = block.locator(".tl-time");
  const preview = agenda.locator(".tl-drop .tl-time");
  const details = page.getByRole("dialog", { name: title, exact: true });
  const savedSchedule = async () => (await savedWorkspace(page)).tasks.find(({ data }) => data.title === title)?.data;

  const startDrag = async () => {
    await task.scrollIntoViewIfNeeded();
    const box = (await task.boundingBox())!;
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    return point;
  };

  for (const [distance, expectedTime] of [[12, "09:15"], [-24, "08:45"]] as const) {
    const point = await startDrag();
    await page.mouse.move(point.x, point.y + distance, { steps: 4 });
    await expect(preview).toHaveText(expectedTime);
    await page.mouse.up();
    await expect(preview).toHaveCount(0);
    await expect(time).toHaveText(expectedTime);
    await expect(details).toBeHidden();
    await expect.poll(savedSchedule).toMatchObject({ dueDate: date, dueTime: expectedTime });
  }

  const point = await startDrag();
  await page.mouse.move(point.x + 12, point.y, { steps: 4 });
  await expect(preview).toHaveText("08:45");
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await page.mouse.up();
  await expect(details).toBeHidden();
  await expect(time).toHaveText("08:45");
  expect(await savedSchedule()).toMatchObject({ dueDate: date, dueTime: "08:45" });

  await task.focus();
  await page.keyboard.press("Enter");
  await expect(details).toBeVisible();
});

test("Agenda permite arrastar uma tarefa de Sem horário para a grade e de volta", async ({ page }) => {
  const date = civil(0);
  await page.clock.setFixedTime(new Date(`${date}T15:00:00Z`));
  await openAgenda(page, "/#/today");
  const agenda = page.getByRole("region", { name: "Com horário" });
  const untimed = page.getByRole("region", { name: "Sem horário" });
  const title = "Regar as plantas";
  const grid = (await agenda.locator(".tl-grid").boundingBox())!;
  const hour = (await agenda.getByText("10:00", { exact: true }).boundingBox())!;
  const source = (await untimed.getByText(title).boundingBox())!;
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(grid.x + grid.width / 2, hour.y + hour.height / 2, { steps: 8 });
  await expect(agenda.locator(".tl-drop")).toHaveCSS("transition-property", "none");
  await page.mouse.up();
  const scheduled = agenda.locator(".tl-block").filter({ has: page.getByRole("button", { name: title, exact: true }) });
  await expect(scheduled.locator(".tl-time")).toHaveText("10:00");
  await expect(untimed.getByText(title)).toHaveCount(0);
  await expect(untimed.getByText("Nada sem horário hoje.")).toBeVisible();

  const task = (await scheduled.getByRole("button", { name: title, exact: true }).boundingBox())!;
  const zone = (await untimed.boundingBox())!;
  await page.mouse.move(task.x + task.width / 2, task.y + task.height / 2);
  await page.mouse.down();
  await page.mouse.move(zone.x + zone.width / 2, zone.y + zone.height / 2, { steps: 8 });
  await expect(untimed.locator("..")).toHaveClass(/\bdrag-over\b/);
  await page.mouse.up();
  await expect(scheduled).toHaveCount(0);
  await expect(untimed.getByText(title)).toBeVisible();
  await expect.poll(async () =>
    (await savedWorkspace(page)).tasks.find(({ data }) => data.title === title)?.data
  ).toMatchObject({ dueDate: date, dueTime: null });
});

test("Agenda traz uma atrasada para hoje ao soltar em Sem horário ou na grade", async ({ page }) => {
  const date = civil(0);
  await page.clock.setFixedTime(new Date(`${date}T15:00:00Z`));
  await openAgenda(page, "/#/today", {}, [
    { title: "Renovar o seguro", dueDate: civil(-3), dueTime: "18:00" },
    { title: "Enviar o orçamento", dueDate: civil(-2) },
    { title: "Ligar para o pintor", dueDate: civil(-1), dueTime: "18:00" },
  ]);
  const agenda = page.getByRole("region", { name: "Com horário" });
  const overdue = page.getByRole("region", { name: "Atrasadas" });
  const untimed = page.getByRole("region", { name: "Sem horário" });
  const drag = async (title: string, to: "untimed" | "10:00") => {
    const source = (await overdue.getByText(title, { exact: true }).boundingBox())!;
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    if (to === "untimed") {
      const zone = (await untimed.boundingBox())!;
      await page.mouse.move(zone.x + zone.width / 2, zone.y + zone.height / 2, { steps: 8 });
      await expect(untimed.locator("..")).toHaveClass(/\bdrag-over\b/);
    } else {
      const grid = (await agenda.locator(".tl-grid").boundingBox())!;
      const hour = (await agenda.locator(".tl-hour").getByText(to, { exact: true }).boundingBox())!;
      await page.mouse.move(grid.x + grid.width / 2, hour.y + hour.height / 2, { steps: 8 });
      await expect(agenda.locator(".tl-drop .tl-time")).toHaveText(to);
    }
    await page.mouse.up();
    await expect(overdue.getByText(title, { exact: true })).toHaveCount(0);
    await expect.poll(async () => (await savedWorkspace(page)).tasks.find(({ data }) => data.title === title)?.data)
      .toMatchObject({ dueDate: date, dueTime: to === "untimed" ? null : to });
  };

  for (const title of ["Pagar a conta de luz", "Renovar o seguro"]) {
    await drag(title, "untimed");
    await expect(untimed.getByText(title)).toBeVisible();
  }
  for (const title of ["Enviar o orçamento", "Ligar para o pintor"]) {
    await drag(title, "10:00");
    await expect(agenda.locator(".tl-block").filter({ hasText: title }).locator(".tl-time")).toHaveText("10:00");
  }
  // Sem mais atrasadas, o grupo sai da tela, e soltar não abre o detalhe.
  await expect(overdue).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("A prévia desliza entre horários enquanto a tarefa é arrastada", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference", colorScheme: "dark" });
  await page.clock.setFixedTime(new Date(`${civil(0)}T15:00:00Z`));
  await openAgenda(page, "/#/today");
  const agenda = page.getByRole("region", { name: "Com horário" });
  const task = agenda.getByRole("button", { name: "Reunião de obra", exact: true });
  const box = (await task.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 12);
  const preview = agenda.locator(".tl-drop");
  await expect(preview.locator(".tl-time")).toHaveText("09:15");
  await preview.evaluate((element) => {
    element.addEventListener("transitionrun", (event) => {
      if (event instanceof TransitionEvent && event.propertyName === "transform") element.setAttribute("data-sliding", "true");
    });
  });
  await page.mouse.move(x, y + 24);
  await expect(preview.locator(".tl-time")).toHaveText("09:30");
  await expect(preview).toHaveAttribute("data-sliding", "true");
  await page.mouse.up();
  await expect(preview).toHaveCount(0);
});

test("Em breve mostra um dia por coluna no Painel e a semana no Calendário", async ({ page }) => {
  await openAgenda(page, "/#/upcoming");
  await pickLayout(page, "Lista", "Painel");
  const columns = page.locator(".agenda-board .column");
  await expect(columns).toHaveCount(7);
  await expect(columns.nth(0)).toContainText("Comprar tinta");
  await expect(columns.nth(2)).toContainText("Pintar a sala");
  await page.screenshot({ path: test.info().outputPath("em-breve-painel.png") });

  await pickLayout(page, "Painel", "Calendário");
  await expect(page.locator(".pcal-week[data-days='7']")).toBeVisible();
  await expect(page.locator(".pcal-hours .pcal-chip")).toContainText("Pintar a sala");
  await page.screenshot({ path: test.info().outputPath("em-breve-calendario.png") });
  await expect.poll(() => savedPreferences(page)).toMatchObject({ upcomingLayout: "calendar" });
});

test.describe("rótulos dos botões da barra de título", () => {
  test.use({ viewport: { width: 1000, height: 800 } });

  test("ficam só com o ícone quando a janela é estreita", async ({ page }) => {
    await openAgenda(page, "/#/today");
    const show = page.locator(".tb .tb-tools-wide .tool-btn");
    await expect(show).toBeVisible();
    await expect(show.locator(".tool-label")).toBeHidden();
  });
});

test.describe("agendas no celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("Hoje em Lista mostra o projeto no canto inferior direito e abre a tarefa pelo toque", async ({ page }) => {
    await openAgenda(page, "/#/today", { todayLayout: "list", todayTimeline: false });
    const title = "Reunião de obra";
    const titleText = page.getByText(title, { exact: true });
    const task = page.locator(".task").filter({ has: titleText });
    const project = task.locator(".t-origin");
    await expect(project).toBeVisible();
    const taskBox = (await task.boundingBox())!;
    const padding = await task.evaluate((element) => parseFloat(getComputedStyle(element).paddingRight));
    const titleBox = (await titleText.boundingBox())!;
    const projectBox = (await project.boundingBox())!;
    expect(projectBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
    expect(projectBox.x + projectBox.width).toBeCloseTo(taskBox.x + taskBox.width - padding);
    await project.tap();
    await expect(page.getByRole("dialog", { name: title, exact: true })).toBeVisible();
  });

  test("abre pelo toque a tarefa com horário na lista da Agenda", async ({ page }) => {
    await openAgenda(page, "/#/today");
    const agenda = page.getByRole("region", { name: "Com horário" });
    const title = "Reunião de obra";
    await agenda.getByRole("button", { name: title, exact: true }).tap();
    await expect(page.getByRole("dialog", { name: title, exact: true })).toBeVisible();
  });

  test("Hoje vazio mostra Tudo em dia na Agenda", async ({ page }) => {
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
    await page.goto("/#/today");
    await expect(page.getByRole("region", { name: "Sem horário" }).getByText("Tudo em dia", { exact: true })).toBeVisible();
  });

  test("Em breve troca para Painel e Calendário pela folha Mostrar", async ({ page }) => {
    await openAgenda(page, "/#/upcoming");
    await page.getByRole("button", { name: "Mostrar: Lista" }).click();
    const sheet = page.getByRole("dialog", { name: "Visualização" });
    await sheet.getByRole("radio", { name: "Painel" }).click();
    await page.keyboard.press("Escape");
    await expect(page.locator(".agenda-board .column").first()).toContainText("Comprar tinta");
    await page.screenshot({ path: test.info().outputPath("celular-painel.png") });

    await page.getByRole("button", { name: "Mostrar: Painel" }).click();
    await sheet.getByRole("radio", { name: "Calendário" }).click();
    await page.keyboard.press("Escape");
    await expect(page.locator(".pcal-mgrid .pcal-mday")).toHaveCount(7);
    await expect(page.locator(".pcal-agenda")).toContainText("Comprar tinta");
    await page.screenshot({ path: test.info().outputPath("celular-calendario.png") });
  });

  test("uma visão salva em Tabela vira Lista, sem a opção no menu nem mudar o que está salvo", async ({ page }) => {
    await openAgenda(page, "/#/today", { todayLayout: "table", todayTimeline: false });
    await expect(page.getByText("Regar as plantas")).toBeVisible();
    await expect(page.locator(".ptable")).toHaveCount(0);

    await page.getByRole("button", { name: "Mostrar: Lista" }).click();
    const sheet = page.getByRole("dialog", { name: "Visualização" });
    await expect(sheet.getByRole("radio")).toHaveText(["Agenda", "Lista", "Painel"]);
    await expect(sheet.getByRole("radio", { name: "Lista" })).toBeChecked();
    await sheet.getByRole("radio", { name: "Lista" }).click();
    await page.screenshot({ path: test.info().outputPath("celular-tabela-salva.png") });
    await page.keyboard.press("Escape");
    expect(await savedPreferences(page)).toMatchObject({ todayLayout: "table" });

    // Em uma tela larga a escolha salva volta a valer.
    await page.setViewportSize({ width: 1180, height: 800 });
    await expect(page.getByRole("table", { name: "Tarefas" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mostrar: Tabela" })).toBeVisible();
  });
});

test.describe("agendas no tablet", () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

  test("Hoje e Em breve mostram a Tabela", async ({ page }) => {
    await openAgenda(page, "/#/today", { todayLayout: "table", todayTimeline: false });
    await expect(page.getByRole("table", { name: "Tarefas" })).toContainText("Regar as plantas");
    await page.goto("/#/upcoming");
    await page.getByRole("button", { name: "Mostrar: Lista" }).click();
    await page.getByRole("dialog", { name: "Visualização" }).getByRole("radio", { name: "Tabela" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("table", { name: "Tarefas" })).toContainText("Comprar tinta");
  });
});

