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
  return project.id;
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
  const navigation = page.locator(".pcal").getByRole("group", { name: "Calendário", exact: true });
  const buttons = navigation.getByRole("button");
  await expect(buttons).toHaveCount(3);
  await expect(buttons.nth(0)).toHaveAccessibleName("Semana anterior");
  await expect(buttons.nth(0)).toBeDisabled();
  await expect(buttons.nth(1)).toHaveAccessibleName("Hoje");
  await expect(buttons.nth(2)).toHaveAccessibleName("Próxima semana");
  const allDay = page.locator(".pcal-allday");
  await expect(allDay.getByText("All day", { exact: true })).toBeVisible();
  expect((await allDay.boundingBox())!.height).toBeGreaterThanOrEqual(88);
  await expect(page.locator(".pcal-col .pcal-block")).toContainText("Pintar a sala");
  await page.screenshot({ path: test.info().outputPath("em-breve-calendario.png") });
  await expect.poll(() => savedPreferences(page)).toMatchObject({ upcomingLayout: "calendar" });
});

test.describe("calendário de Em breve", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("Atrasadas desliza e redimensiona o calendário ao abrir e fechar", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openAgenda(page, "/#/upcoming");
    await pickLayout(page, "Lista", "Calendário");

    const app = page.locator(".app");
    const main = app.locator("main");
    const trigger = main.getByRole("button", { name: /^Atrasadas/ });
    const panel = app.locator("#pcal-overdue");
    const mainWidth = (await main.boundingBox())!.width;
    await app.evaluate((shell) => {
      shell.addEventListener("transitionrun", (event) => {
        if (!(event instanceof TransitionEvent) || event.propertyName !== "flex-basis") return;
        const panel = event.target as HTMLElement;
        if (panel.id !== "pcal-overdue") return;
        const slide = panel.getAnimations().find((animation) => animation instanceof CSSTransition && animation.transitionProperty === "flex-basis");
        if (!slide?.effect) return;
        slide.currentTime = Number(slide.effect.getTiming().duration) / 2;
        shell.setAttribute(`data-slide-${panel.dataset.state}`, JSON.stringify({
          width: panel.getBoundingClientRect().width,
          main: shell.querySelector("main")!.getBoundingClientRect().width,
          content: panel.firstElementChild!.getBoundingClientRect().width,
          opacity: getComputedStyle(panel).opacity,
        }));
      });
    });

    const expectSlide = async (state: "entering" | "exiting") => {
      const attribute = `data-slide-${state}`;
      await expect(app).toHaveAttribute(attribute, /"width"/);
      const frame = JSON.parse((await app.getAttribute(attribute))!);
      expect(frame.width).toBeGreaterThan(0);
      expect(frame.width).toBeLessThan(frame.content);
      expect(frame.main + frame.width).toBeCloseTo(mainWidth);
      expect(frame.opacity).toBe("1");
    };

    await trigger.click();
    await expectSlide("entering");
    await expect(panel).toHaveAttribute("data-state", "entered");
    await panel.getByRole("button", { name: "Fechar painel Atrasadas" }).click();
    await expectSlide("exiting");
    await expect(panel).toHaveCount(0);
    expect((await main.boundingBox())!.width).toBe(mainWidth);
    await expect(trigger).toBeFocused();

    await page.emulateMedia({ reducedMotion: "reduce" });
    await trigger.click();
    await expect(panel).toHaveCSS("transition-property", "none");
    await trigger.click();
    await expect(panel).toHaveCount(0);
  });

  test("arrasta entre a faixa sem horário e a grade depois de rolar", async ({ page }) => {
    await openAgenda(page, "/#/upcoming");
    await pickLayout(page, "Lista", "Calendário");
    const date = civil(1);
    const cell = page.locator(".pcal-wcell").first();
    const column = page.locator(`[data-pcal-col="${date}"]`);
    const grid = page.locator(".pcal-scroll");
    const title = "Comprar tinta";

    const chip = (await cell.getByRole("button", { name: title }).boundingBox())!;
    const bounds = (await column.boundingBox())!;
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + 10 * 56 + 8;
    await page.mouse.move(chip.x + 20, chip.y + chip.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 10 });
    await expect(column.locator(".pcal-drop .pcal-time")).toHaveText("10:00");
    await grid.evaluate((element) => { element.scrollTop += 56; });
    await expect(column.locator(".pcal-drop .pcal-time")).toHaveText("11:00");
    const untimed = (await cell.boundingBox())!;
    await page.mouse.move(x, untimed.y + untimed.height / 2, { steps: 10 });
    await expect(cell).toHaveClass(/\btarget\b/);
    await expect(column.locator(".pcal-drop")).toHaveCount(0);
    await page.mouse.move(x, y, { steps: 10 });
    await page.mouse.up();
    const block = column.getByRole("button", { name: /Comprar tinta/ });
    await expect(block).toContainText("11:00");
    await expect.poll(async () => (await savedWorkspace(page)).tasks.find(({ data }) => data.title === title)?.data)
      .toMatchObject({ dueDate: date, dueTime: "11:00" });

    const timed = (await block.boundingBox())!;
    await page.mouse.move(timed.x + 20, timed.y + 8);
    await page.mouse.down();
    await page.mouse.move(x, untimed.y + untimed.height / 2, { steps: 10 });
    await expect(cell).toHaveClass(/\btarget\b/);
    await page.mouse.up();
    await expect(cell.getByRole("button", { name: title })).toBeVisible();
    await expect.poll(async () => (await savedWorkspace(page)).tasks.find(({ data }) => data.title === title)?.data)
      .toMatchObject({ dueDate: date, dueTime: null });
  });

  test("mantém os cartões sem horário no cabeçalho durante a rolagem com animações", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openAgenda(page, "/#/upcoming");
    await pickLayout(page, "Lista", "Calendário");
    const chip = page.getByRole("button", { name: "Comprar tinta", exact: true });
    const grid = page.locator(".pcal-scroll");
    const column = (await page.locator(`[data-pcal-col="${civil(1)}"]`).boundingBox())!;
    const x = column.x + column.width / 2;
    await page.mouse.move(x, column.y + 10 * 56);
    await expect(page.locator(".pcal-create-line")).toHaveText("10:00");
    await chip.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
    await chip.evaluate((element) => {
      const animate = element.animate.bind(element);
      element.animate = (...args) => {
        element.setAttribute("data-rolagem-animou-cartao", "true");
        return animate(...args);
      };
    });
    const before = (await chip.boundingBox())!.y;
    await grid.evaluate((element) => { element.scrollTop += 56; });
    await expect(page.locator(".pcal-create-line")).toHaveText("11:00");
    await expect(chip).not.toHaveAttribute("data-rolagem-animou-cartao", "true");
    expect((await chip.boundingBox())!.y).toBeCloseTo(before);
  });

  test("marca a hora atual na régua mesmo quando a semana começa amanhã", async ({ page }) => {
    const date = civil(0);
    await page.clock.install({ time: new Date(`${date}T13:15:00Z`) });
    await openAgenda(page, "/#/upcoming");
    await pickLayout(page, "Lista", "Calendário");
    const marker = page.getByRole("img", { name: "Agora, 10:15" });
    await expect(marker).toBeInViewport();
    const line = (await page.locator(".pcal-wbody .pcal-now").boundingBox())!;
    const first = (await page.locator(".pcal-wbody .pcal-col").first().boundingBox())!;
    const last = (await page.locator(".pcal-wbody .pcal-col").last().boundingBox())!;
    expect(line.y).toBeCloseTo(first.y + 10.25 * 56);
    expect(line.x).toBeCloseTo(first.x);
    expect(line.x + line.width).toBeCloseTo(last.x + last.width);
    await page.clock.fastForward(60_000);
    await expect(page.getByRole("img", { name: "Agora, 10:16" })).toBeInViewport();
  });

  test("mantém o mascote acima da faixa sem horário", async ({ page }) => {
    await openAgenda(page, "/#/upcoming");
    await pickLayout(page, "Lista", "Calendário");
    const cell = (await page.locator(".pcal-wcell").first().boundingBox())!;
    const mascot = page.locator(".mascot-grab");
    await mascot.evaluate((button, { x, y }) => {
      const position = button.parentElement!;
      Object.assign(position.style, { position: "fixed", inset: "auto", left: `${x}px`, top: `${y}px`, transform: "none" });
    }, { x: cell.x + 12, y: cell.y + 8 });
    const bounds = (await mascot.boundingBox())!;
    expect(bounds.x + bounds.width / 2).toBeLessThan(cell.x + cell.width);
    expect(await mascot.evaluate((button, { x, y }) => button.contains(document.elementFromPoint(x, y)),
      { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 })).toBe(true);
  });

  test("a linha acompanha o mouse e cria uma tarefa no horário marcado", async ({ page }) => {
    await openAgenda(page, "/#/upcoming");
    await pickLayout(page, "Lista", "Calendário");
    const date = civil(2);
    const column = page.locator(`[data-pcal-col="${date}"]`);
    const grid = page.locator(".pcal-scroll");
    const hour = (await page.locator(".pcal-hours .pcal-hour").nth(9).boundingBox())!;
    const bounds = (await column.boundingBox())!;
    const x = bounds.x + bounds.width / 2;
    const y = hour.y + hour.height / 4;
    const line = grid.locator(".pcal-create-line");

    await page.mouse.move(x, y);
    await expect(line).toHaveText("09:15");
    await page.mouse.move(x, y + hour.height / 4);
    await expect(line).toHaveText("09:30");
    await grid.evaluate((element, step) => { element.scrollTop += step; }, hour.height / 4);
    await expect(line).toHaveText("09:45");
    await page.mouse.move(0, 0);
    await expect(line).toHaveCount(0);
    await page.mouse.move(x, y + hour.height / 4);
    await expect(line).toHaveText("09:45");

    await page.mouse.click(x, y + hour.height / 4);
    const editor = page.getByRole("dialog", { name: "Adicionar tarefa" });
    await expect(editor.getByRole("button", { name: "Horário", exact: true })).toContainText("09:45");
    const title = "Conferir o orçamento";
    await editor.getByRole("textbox", { name: "Título da tarefa" }).fill(title);
    await editor.getByRole("button", { name: "Adicionar tarefa", exact: true }).click();
    await expect.poll(async () => (await savedWorkspace(page)).tasks.find(({ data }) => data.title === title)?.data)
      .toMatchObject({ dueDate: date, dueTime: "09:45" });
    const block = column.getByRole("button", { name: /Conferir o orçamento/ });
    await expect(block).toContainText("09:45");
    expect((await block.boundingBox())!.height).toBeCloseTo(hour.height / 2);
  });

  test("anima o deslocamento da linha de criação entre dias e horários", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openAgenda(page, "/#/upcoming");
    await pickLayout(page, "Lista", "Calendário");
    const from = (await page.locator(`[data-pcal-col="${civil(2)}"]`).boundingBox())!;
    const to = (await page.locator(`[data-pcal-col="${civil(3)}"]`).boundingBox())!;
    const line = page.locator(".pcal-create-line");
    await page.mouse.move(from.x + from.width / 2, from.y + 9 * 56);
    await expect(line).toHaveText("09:00");
    await line.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await line.evaluate((element) => element.addEventListener("transitionrun", (event) => {
      if (event instanceof TransitionEvent && event.propertyName === "transform") element.setAttribute("data-sliding", "true");
    }));
    await page.mouse.move(to.x + to.width / 2, to.y + 9.5 * 56);
    await expect(line).toHaveText("09:30");
    await expect(line).toHaveAttribute("data-sliding", "true");
    await expect.poll(async () => {
      const bounds = (await line.boundingBox())!;
      return Math.hypot(bounds.x - to.x, bounds.y - (to.y + 9.5 * 56));
    }).toBeLessThan(0.25);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(line).toHaveCSS("transition-property", "none");
  });

  test("o calendário do projeto abre na grade horária mesmo com o mês salvo", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("feito:calendar-period", "month"));
    const projectId = await openAgenda(page, "/#/today");
    await page.goto(`/#/projects/${projectId}`);
    await page.getByRole("button", { name: "Mostrar: Lista" }).click();
    await page.getByRole("radiogroup", { name: "Layout do projeto" }).getByRole("radio", { name: "Calendário" }).click();
    await page.keyboard.press("Escape");
    const calendar = page.locator(".pcal");
    await expect(calendar.locator(".pcal-week")).toBeVisible();
    await expect(calendar.locator(".pcal-col")).toHaveCount(7);
    await expect(calendar.getByRole("radio", { name: "Mês" })).toHaveCount(0);
    await expect(calendar.locator(".pcal-allday")).not.toContainText("Regar as plantas");

    const date = civil(0);
    const column = calendar.locator(`[data-pcal-col="${date}"]`);
    await calendar.getByRole("button", { name: "Próxima semana" }).click();
    await expect(column).toHaveCount(0);
    await expect(calendar.locator(`[data-pcal-col="${civil(7)}"]`)).toBeVisible();
    await calendar.getByRole("button", { name: "Hoje", exact: true }).click();
    const task = column.getByRole("button", { name: /Reunião de obra/ });
    await task.hover();
    await expect(page.locator(".pcal-create-line")).toHaveCount(0);
    const bounds = (await task.boundingBox())!;
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height * 1.5;
    await page.mouse.move(x, y);
    await expect(page.locator(".pcal-create-line")).toHaveText("09:45");
    await page.mouse.click(x, y);
    const editor = page.getByRole("dialog", { name: "Adicionar tarefa" });
    await expect(editor.getByRole("button", { name: "Projeto", exact: true })).toContainText("Casa");
    await expect(editor.getByRole("button", { name: "Horário", exact: true })).toContainText("09:45");
  });

  test("arrasta uma tarefa para o horário de outro dia e traz uma atrasada do painel", async ({ page }) => {
    await openAgenda(page, "/#/upcoming", {}, [
      { title: "Ligar para o contador", dueDate: civil(2), dueTime: "08:00" },
      { title: "Escrever notas da versão", dueDate: civil(2), dueTime: "10:00" },
      { title: "Pagar condomínio", dueDate: civil(2), dueTime: "10:00" },
      { title: "Enviar relatório mensal", dueDate: civil(3) },
      { title: "Comprar ração", dueDate: civil(3) },
      { title: "Renovar domínio", dueDate: civil(3) },
    ]);
    await pickLayout(page, "Lista", "Calendário");
    const block = page.locator(".pcal-block").filter({ hasText: "Pintar a sala" });
    await expect(block).toContainText("14:00");
    await expect(page.locator(".pcal-wcell").nth(2)).toContainText("+1 mais");
    // A grade vai até o fim da janela.
    const scroll = (await page.locator(".pcal-scroll").boundingBox())!;
    expect(scroll.y + scroll.height).toBeGreaterThan(900 - 40);

    const late = page.getByRole("button", { name: /Atrasadas/ });
    await expect(late).toContainText("1");
    await late.click();
    const panel = page.getByRole("complementary", { name: "Atrasadas" });
    await expect(panel).toContainText("Pagar a conta de luz");
    await page.screenshot({ path: test.info().outputPath("em-breve-calendario-atrasadas.png") });

    // O topo do bloco marca o horário novo, em passos de 15 minutos.
    const target = civil(4);
    const from = (await block.boundingBox())!;
    const column = (await page.locator(`[data-pcal-col="${target}"]`).boundingBox())!;
    await page.mouse.move(from.x + 20, from.y + 10);
    await page.mouse.down();
    await page.mouse.move(column.x + 30, column.y + 10.5 * 56 + 10, { steps: 10 });
    await expect(page.locator(".pcal-drop .pcal-time")).toHaveText("10:30");
    await page.mouse.up();
    await expect(page.locator(`[data-pcal-col="${target}"] .pcal-block`)).toContainText("10:30");
    await expect.poll(async () =>
      (await savedWorkspace(page)).tasks.find(({ data }) => data.title === "Pintar a sala")?.data
    ).toMatchObject({ dueDate: target, dueTime: "10:30" });

    const row = panel.getByText("Pagar a conta de luz");
    const source = (await row.boundingBox())!;
    const day = civil(1);
    const box = (await page.locator(`[data-pcal-col="${day}"]`).boundingBox())!;
    await page.mouse.move(source.x + 10, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 30, box.y + 9 * 56 + 8, { steps: 10 });
    await page.mouse.up();
    await expect.poll(async () =>
      (await savedWorkspace(page)).tasks.find(({ data }) => data.title === "Pagar a conta de luz")?.data
    ).toMatchObject({ dueDate: day, dueTime: "09:00" });
    await expect(page.getByRole("button", { name: /Atrasadas/ })).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("em-breve-calendario-arrastado.png") });
  });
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

  test("Hoje em Lista mostra o projeto embaixo, à esquerda, e abre a tarefa pelo toque", async ({ page }) => {
    await openAgenda(page, "/#/today", { todayLayout: "list", todayTimeline: false });
    const title = "Reunião de obra";
    const titleText = page.getByText(title, { exact: true });
    const task = page.locator(".task").filter({ has: titleText });
    const project = task.locator(".t-origin");
    await expect(project).toBeVisible();
    const taskBox = (await task.boundingBox())!;
    const titleBox = (await titleText.boundingBox())!;
    const projectBox = (await project.boundingBox())!;
    // Como no app: o projeto fica na linha de baixo, junto dos outros detalhes, à esquerda.
    expect(projectBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
    expect(projectBox.x).toBeGreaterThanOrEqual(titleBox.x - 0.5);
    expect(projectBox.x).toBeLessThan(taskBox.x + taskBox.width / 2);
    await project.tap();
    await expect(page.getByRole("dialog", { name: title, exact: true })).toBeVisible();
  });

  test("abre pelo toque a tarefa com horário na lista da Agenda", async ({ page }) => {
    // No celular o Hoje abre em Lista; a Agenda vale quando a pessoa a escolheu.
    await openAgenda(page, "/#/today", { todayTimeline: true });
    const agenda = page.getByRole("region", { name: "Com horário" });
    const title = "Reunião de obra";
    await agenda.getByRole("button", { name: title, exact: true }).tap();
    await expect(page.getByRole("dialog", { name: title, exact: true })).toBeVisible();
  });

  test("Hoje vazio mostra Tudo em dia na Agenda", async ({ page }) => {
    const workspace = newPortugueseWorkspace();
    workspace.preferences.todayTimeline = true;
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
    await page.goto("/#/today");
    await expect(page.getByRole("region", { name: "Sem horário" }).getByText("Tudo em dia", { exact: true })).toBeVisible();
  });

  test("Em breve troca para Painel e Calendário pela folha Mostrar", async ({ page }) => {
    await page.clock.setFixedTime(new Date(`${civil(0)}T13:15:00Z`));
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
    const allDay = page.locator(".pcal-mallday");
    await expect(allDay.getByText("All day", { exact: true })).toBeVisible();
    expect((await allDay.boundingBox())!.height).toBeGreaterThanOrEqual(88);
    await expect(page.getByRole("img", { name: "Agora, 10:15" })).toBeVisible();
    await expect(page.locator(".pcal-mday-tl .pcal-now")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("celular-calendario.png") });
    const calendar = page.locator(".pcal");
    const picker = calendar.getByRole("button", { name: /escolher data/ });
    await picker.click();
    await expect(page.getByRole("dialog", { name: "Escolher data" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(picker).toBeFocused();
    await calendar.getByRole("button", { name: "Próxima semana" }).click();
    await expect(calendar.locator(".pcal-agenda")).not.toContainText("Comprar tinta");
    await expect(calendar.getByRole("button", { name: "Próxima semana" })).toBeFocused();
    await calendar.getByRole("button", { name: "Hoje", exact: true }).click();
    await expect(calendar.locator(".pcal-agenda")).toContainText("Comprar tinta");
    // No celular, as atrasadas abrem numa folha.
    await page.getByRole("button", { name: /Atrasadas/ }).click();
    await expect(page.getByRole("dialog", { name: "Atrasadas" })).toContainText("Pagar a conta de luz");
    await page.screenshot({ path: test.info().outputPath("celular-calendario-atrasadas.png") });
  });

  test("o calendário do projeto usa a agenda semanal e o painel de atrasadas no celular", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("feito:calendar-period", "month"));
    await page.emulateMedia({ colorScheme: "dark" });
    const projectId = await openAgenda(page, "/#/today");
    await page.goto(`/#/projects/${projectId}`);
    await page.getByRole("button", { name: "Mostrar: Lista" }).tap();
    await page.getByRole("dialog", { name: "Visualização" }).getByRole("radio", { name: "Calendário" }).tap();
    await page.keyboard.press("Escape");

    const calendar = page.locator(".pcal");
    await expect(calendar.locator(".pcal-mgrid .pcal-mday")).toHaveCount(7);
    const agenda = calendar.locator(".pcal-agenda");
    await expect(agenda.getByText("All day", { exact: true })).toBeVisible();
    await expect(agenda.locator(".pcal-mday-tl").getByRole("button", { name: /Reunião de obra/ })).toContainText("09:00");
    await expect(agenda).not.toContainText("Regar as plantas");
    await page.screenshot({ path: test.info().outputPath("celular-calendario-projeto.png") });

    await calendar.getByRole("button", { name: /Atrasadas/ }).tap();
    await expect(page.getByRole("dialog", { name: "Atrasadas" })).toContainText("Pagar a conta de luz");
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

