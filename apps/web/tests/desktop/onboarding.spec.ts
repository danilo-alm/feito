import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

// Sem a marca do aparelho: o primeiro acesso aparece antes do app.
test.use({
  timezoneId: "America/Sao_Paulo",
  storageState: { cookies: [], origins: [{ origin: "http://127.0.0.1:1421", localStorage: [{ name: "feito:locale", value: "pt-BR" }] }] },
});

for (const { width, height, colorScheme } of [
  { width: 375, height: 667, colorScheme: "light" },
  { width: 390, height: 844, colorScheme: "dark" },
] as const) {
  test(`ações e escolha de mascote no onboarding (${width}×${height}, ${colorScheme})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
    await page.goto("/#/today");
    const next = page.getByRole("button", { name: "Continuar", exact: true });
    await expect(next).toBeInViewport({ ratio: 1 });
    await next.click();
    await page.getByLabel("Nome", { exact: true }).fill("Ana");
    await expect(next).toBeInViewport({ ratio: 1 });
    await next.click();
    await page.getByRole("button", { name: /^Aconchegante/ }).click();
    await expect(next).toBeInViewport({ ratio: 1 });
    await next.click();
    const choices = page.getByRole("group", { name: "Mascote", exact: true });
    const mascot = page.locator(".onb-pet");
    await choices.getByRole("button", { name: "Broto", exact: true }).click();
    await expect(mascot).toBeVisible();
    await choices.getByRole("button", { name: "Nenhum", exact: true }).click();
    await expect(mascot).toHaveCount(0);
    await choices.getByRole("button", { name: "Broto", exact: true }).click();
    await expect(mascot).toBeVisible();
    await expect(next).toBeInViewport({ ratio: 1 });
    await next.click();
    await expect(page.getByRole("button", { name: "Abrir o Hoje" })).toBeInViewport({ ratio: 1 });
    // Com movimento reduzido não há animação nenhuma; o loop vale para quem vê o mascote se mexer.
    await page.emulateMedia({ colorScheme, reducedMotion: "no-preference" });
    await expect(mascot.locator(".mc-body")).toHaveCSS("animation-iteration-count", "infinite");
  });
}

test("no primeiro acesso, a faixa de título mostra só os botões da janela", { tag: "@platform" }, async ({ page }, testInfo) => {
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/today");
  const card = page.locator(".onb-card");
  await expect(page.getByRole("heading", { name: "Olá! Vamos deixar o Feito com a sua cara.", level: 1 })).toBeVisible();

  const bar = page.locator(".tb");
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("button", { name: "Recolher menu lateral" })).toHaveCount(0);
  await expect(bar.getByRole("button", { name: "Voltar", exact: true })).toHaveCount(0);
  await expect(bar.getByRole("button", { name: "Avançar", exact: true })).toHaveCount(0);
  await expect(bar.locator(".tb-glass")).toHaveCount(0);
  if (testInfo.project.name !== "macos") await expect(bar.getByRole("button", { name: "Fechar" })).toBeVisible();

  // Os atalhos do app também ficam de fora.
  await page.keyboard.press(testInfo.project.name === "macos" ? "Meta+\\" : "Control+\\");
  await expect(page.locator("html")).toHaveAttribute("data-sidebar", "open");

  // O formato de hora segue o idioma: 24 horas em português, 12 em inglês.
  // O formato de hora fica em abas, como no resto do app.
  const format = card.locator("[aria-labelledby=onb-time]").getByRole("button", { pressed: true });
  await expect(format).toHaveText("24 horas");
  // O fuso mostra continente, cidade e deslocamento, como no identificador.
  await expect(card.locator("#onb-tz")).toHaveText(/^\p{L}[^/]* \/ .+UTC/u);
  // Os campos ocupam a largura do cartão, e a lista abre com a largura do campo, não presa à direita.
  for (const id of ["#onb-locale", "#onb-tz"]) {
    await card.locator(id).click();
    const list = page.locator(".popover").last();
    await expect(list).toBeVisible();
    await expect.poll(async () => {
      const [field, box] = [(await card.locator(id).boundingBox())!, (await list.boundingBox())!];
      return [Math.round(box.x - field.x), Math.round(box.width - field.width)];
    }).toEqual([0, 0]);
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
  }
  await card.locator("#onb-locale").click();
  await page.getByRole("option", { name: "English", exact: true }).click();
  await expect(format).toHaveText("12 hours");
  await card.locator("#onb-locale").click();
  await page.getByRole("option", { name: "Português (Brasil)", exact: true }).click();
  await expect(format).toHaveText("24 horas");
  await expect(page.getByRole("heading", { name: "Olá! Vamos deixar o Feito com a sua cara.", level: 1 })).toBeVisible();

  await card.getByRole("button", { name: "Continuar" }).click();
  await card.getByLabel("Nome", { exact: true }).fill("Ana Souza");
  await card.getByRole("button", { name: "Continuar" }).click();
  await card.getByRole("button", { name: /^Clássica/ }).click();
  await card.getByRole("button", { name: "Continuar" }).click();
  await card.getByRole("button", { name: "Abrir o Hoje" }).click();

  // Depois dele, a faixa volta inteira.
  await expect(page.getByRole("heading", { name: "Hoje", level: 1 })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Recolher menu lateral" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Voltar", exact: true })).toBeVisible();
  await expect(bar.locator(".tb-glass")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Menu de Ana" })).toBeVisible();
});

test("ao avançar, o cartão e os pontos dos passos mudam com animação", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/today");
  await expect(page.getByRole("heading", { name: "Olá! Vamos deixar o Feito com a sua cara.", level: 1 })).toBeVisible();

  // A altura nova e a pílula do passo seguinte animam em vez de saltar.
  const running = await page.evaluate(async () => {
    const card = document.querySelector<HTMLElement>(".onb-card")!;
    card.querySelector<HTMLButtonElement>("button[type=submit]")!.click();
    await new Promise(requestAnimationFrame);
    const keyframes = card.querySelector(".onb-body")!.getAnimations().map((animation) => (animation.effect as KeyframeEffect).getKeyframes());
    return {
      height: keyframes.some((frames) => frames.some((frame) => "height" in frame)),
      dot: card.querySelector(".onb-dots i.on")!.getAnimations().some((animation) => (animation as CSSTransition).transitionProperty === "width"),
    };
  });
  expect(running).toEqual({ height: true, dot: true });
  await expect(page.getByRole("heading", { name: "Como podemos te chamar?", level: 1 })).toBeVisible();
});

test("o primeiro acesso sugere o formato do idioma mesmo com outra preferência salva", async ({ page }) => {
  const local = newPortugueseWorkspace();
  local.preferences.timeFormat = "12h";
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local } });
  await page.goto("/#/today");

  const language = page.locator("#onb-locale");
  const format = page.locator("[aria-labelledby=onb-time]");
  const selectedFormat = format.getByRole("button", { pressed: true });
  await expect(selectedFormat).toHaveText("24 horas");

  await language.click();
  await page.getByRole("option", { name: "English", exact: true }).click();
  await expect(selectedFormat).toHaveText("12 hours");
  await format.getByRole("button", { name: "12 hours", exact: true }).click();
  await language.click();
  await page.getByRole("option", { name: "Português (Brasil)", exact: true }).click();
  await expect(selectedFormat).toHaveText("24 horas");

  await format.getByRole("button", { name: "12 horas", exact: true }).click();
  await expect(selectedFormat).toHaveText("12 horas");
  await language.click();
  await page.getByRole("option", { name: "Português (Brasil)", exact: true }).click();
  await expect(selectedFormat).toHaveText("24 horas");
});

for (const { width, reducedMotion } of [
  { width: 1180, reducedMotion: "no-preference" },
  { width: 390, reducedMotion: "reduce" },
] as const) {
  test(`as abas do formato de hora ficam lado a lado em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion });
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
    await page.goto("/#/today");

    const group = page.getByRole("group", { name: "Formato de hora" });
    const first = group.getByRole("button", { name: "24 horas" });
    const second = group.getByRole("button", { name: "12 horas" });
    await expect(first).toBeVisible();
    const [left, right] = await group.getByRole("button").evaluateAll((buttons) => buttons.map((button) => {
      const { x, y, width } = button.getBoundingClientRect();
      return { x, y, width };
    }));
    expect(left.y).toBeCloseTo(right.y);
    expect(left.x + left.width).toBeLessThan(right.x);

    const slides = await group.evaluate(async (element) => {
      const indicator = element.querySelector(".seg-indicator")!;
      const next = element.querySelectorAll<HTMLButtonElement>("button")[1];
      next.click();
      await new Promise(requestAnimationFrame);
      return indicator.getAnimations().some((animation) => animation instanceof CSSTransition && animation.transitionProperty === "translate");
    });
    expect(slides).toBe(reducedMotion === "no-preference");
    await expect(second).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await group.locator(".seg-indicator").boundingBox())!.x).toBeCloseTo(right.x);
  });
}

test("o mascote do primeiro acesso reage ao clique", async ({ page }) => {
  await page.clock.install();
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/today");
  const mascot = page.locator(".onb-pet .mascot");
  await expect(mascot).toHaveClass(/mc-idle/);

  // A reação precisa continuar visível mesmo se o processo de teste atrasar a leitura.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await page.locator(".onb-pet button").click();
  await expect(mascot).toHaveClass(/mc-(poke|party|shake)/);
  await page.clock.runFor(2_000);
  await expect(mascot).toHaveClass(/mc-idle/);
});

for (const width of [1180, 390]) {
  test(`o brilho do Broto gira em torno do próprio centro em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
    await page.goto("/#/today");

    const glint = page.locator(".onb-pet .mc-broto .mc-only-broto ellipse[transform]");
    await expect(glint).toBeVisible();
    const { dx, dy } = await glint.evaluate((node: SVGEllipseElement) => {
      const center = new DOMPoint(node.cx.baseVal.value, node.cy.baseVal.value);
      const rotated = center.matrixTransform(node.getScreenCTM()!);
      const original = center.matrixTransform(node.ownerSVGElement!.getScreenCTM()!);
      return { dx: rotated.x - original.x, dy: rotated.y - original.y };
    });
    expect(dx).toBeCloseTo(0);
    expect(dy).toBeCloseTo(0);
  });
}

test("num aparelho novo de uma conta que já tem nome, o app abre sem a apresentação", async ({ page }) => {
  const local = newPortugueseWorkspace();
  local.preferences.displayName = "Ana Souza";
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local } });
  await page.goto("/#/today");

  await expect(page.getByRole("heading", { name: "Hoje", level: 1 })).toBeVisible();
  await expect(page.locator(".onb-card")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("feito:onboarded"))).toBe("1");
});
