import type { Page } from "@playwright/test";
import { expect, freshTest as test } from "./fixtures";
import type { PublicProjectPage } from "@feito/core/types";
import { signedOut } from "./local-notice";

test.use({ serviceWorkers: "block", storageState: signedOut({ "feito:locale": "pt-BR" }) });

function gate() {
  let open!: () => void;
  const waiting = new Promise<void>((resolve) => { open = resolve; });
  return { waiting, open };
}

const url = "/shared/skeleton-test";
const endpoint = "**/api/v1/public/projects/skeleton-test*";
const initial: PublicProjectPage = {
  referenceDate: "2026-12-05",
  project: { id: "project", name: "Projeto de teste", status: "active", defaultSectionName: null,
    view: { layout: "list", showCompleted: false, sortMode: "manual" }, activeCount: 1 },
  sections: [],
  groups: [{ sectionId: null, rootIds: ["task"] }],
  tasks: [{ id: "task", parentId: null, sectionId: null, title: "Tarefa visível", status: "active", completedAt: null,
    description: "", descriptionExcerpt: "", priority: 4, dueDate: null, dueTime: null, durationMinutes: null, deadline: null, overdue: false, recurrence: null,
    childIds: [], subtasks: { total: 0, completed: 0 }, labels: [] }],
};

async function recordReadReveals(page: Page, pauseAt?: number) {
  await page.addInitScript((pauseAt) => {
    const reveals: { target: string; from: string; to: string; duration: number }[] = [];
    Object.assign(window, { reveals });
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args);
      queueMicrotask(() => {
        if (animation.id !== "feito-read-reveal" || !(animation.effect instanceof KeyframeEffect)) return;
        if (pauseAt !== undefined) {
          animation.pause();
          animation.currentTime = pauseAt;
        }
        const [from, to] = animation.effect.getKeyframes();
        reveals.push({
          target: this.className.toString(), from: String(from?.opacity), to: String(to?.opacity),
          duration: Number(animation.effect.getTiming().duration),
        });
      });
      return animation;
    };
  }, pauseAt);
  return () => page.evaluate(() => (window as Window & { reveals?: unknown[] }).reveals ?? []);
}

test("o conteúdo entra em fade depois de um skeleton visível", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const reveals = await recordReadReveals(page, 80);
  const read = gate();
  const requested = gate();
  await page.route(endpoint, async (route) => {
    requested.open();
    await read.waiting;
    await route.fulfill({ json: initial });
  });
  try {
    await page.goto(url);
    await expect(page.locator(".skeleton .sk-shapes").last()).toBeVisible();
    await expect(page.getByRole("link", { name: "Feito" }).first()).toBeVisible();
    // O skeleton vem no HTML do servidor e aparece antes da hidratação. O cliente só conta o atraso dele
    // a partir de quando a tela monta, o que pode vir um pouco depois do pedido; responder antes do fim
    // do atraso é uma leitura rápida, sem fade. Espera o atraso com folga de 1 s para não depender dessa ordem.
    await requested.waiting;
    await page.waitForFunction((since) => performance.now() - since >= 1000 + parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--skeleton-delay")), await page.evaluate(() => performance.now()));
    read.open();
    await expect(page.getByRole("button", { name: initial.tasks[0]!.title })).toBeVisible();
    await expect.poll(reveals).toEqual([{ target: "project-content", from: "0.06", to: "1", duration: 260 }]);
    const opacity = await page.locator(".project-content").evaluate((node) => Number(getComputedStyle(node).opacity));
    expect(opacity).toBeGreaterThan(.06);
    expect(opacity).toBeLessThan(.55);
    await page.evaluate(() => {
      document.getAnimations().find(({ id }) => id === "feito-read-reveal")?.play();
    });
    await expect(page.locator(".project-content")).toHaveCSS("opacity", "1");
  } finally {
    read.open();
  }
});

test("a busca rápida entra em fade após carregar seu código", async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const reveals = await recordReadReveals(page);
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Usar neste navegador, sem conta" }).click();
  await expect(page.locator(".col h1").filter({ hasText: "Hoje" }).first()).toBeVisible();
  if (isMobile) {
    await page.getByRole("navigation", { name: "Navegação", exact: true }).getByRole("link", { name: "Navegar" }).tap();
    await expect(page.getByRole("heading", { name: "Navegar", exact: true })).toBeVisible();
  }
  const code = gate();
  await page.route("**/_next/static/chunks/*.js", async (route) => {
    await code.waiting;
    await route.continue();
  });
  try {
    await page.getByRole("button", { name: "Buscar", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Buscar", exact: true });
    await expect(dialog.locator(".sk-shapes")).toBeVisible();
    code.open();
    await expect(dialog.getByRole("combobox")).toBeVisible();
    await expect.poll(async () => (await reveals()).filter((entry) =>
      (entry as { target: string }).target === "search-panel",
    )).toEqual([{ target: "search-panel", from: "0.06", to: "1", duration: 260 }]);
    await dialog.getByRole("button", { name: "Fechar (Esc)" }).click();
    await expect(dialog).toBeHidden();
  } finally {
    code.open();
  }
});

for (const theme of ["light", "dark"] as const) {
  test(`leitura inicial, conteúdo preservado e estado vazio no tema ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    const reveals = await recordReadReveals(page);
    const first = gate();
    const second = gate();
    const secondRequested = gate();
    await page.route(endpoint, async (route) => {
      const refresh = new URL(route.request().url()).searchParams.has("includeCompleted");
      if (refresh) secondRequested.open();
      await (refresh ? second : first).waiting;
      await route.fulfill({ json: refresh ? {
        ...initial, tasks: [], groups: [], project: { ...initial.project, activeCount: 0 },
      } : initial });
    });

    try {
      await page.goto(url);
      const loading = page.locator(".skeleton[aria-busy=true]").last();
      const shapes = loading.locator(".sk-shapes");
      await expect(shapes).toBeVisible();
      await expect(shapes).toHaveAttribute("aria-hidden", "true");
      await expect(shapes.locator("button, input, a, [tabindex]")).toHaveCount(0);
      await expect(shapes).toHaveCSS("animation-duration", "0.16s");
      await expect(page.locator("html")).toHaveAttribute("data-theme", `feito-${theme}`);
      await expect(page.getByRole("heading", { name: initial.project.name })).toHaveCount(0);
      first.open();

      const task = page.getByRole("button", { name: initial.tasks[0]!.title });
      await expect(task).toBeVisible();
      const view = page.getByRole("button", { name: "Mostrar: Lista" });
      await view.focus();
      await page.keyboard.press("Enter");
      const showCompleted = page.getByRole("switch", { name: "Mostrar concluídas" });
      await showCompleted.focus();
      await page.keyboard.press("Space");
      await secondRequested.waiting;
      await page.keyboard.press("Escape");
      await expect(task).toBeVisible();
      await expect(loading).toHaveCount(0);
      await expect(view).toBeFocused();
      second.open();
      await expect(task).toHaveCount(0);
      await expect(page.getByText("Nenhuma tarefa por aqui")).toBeVisible();
      expect(await reveals()).toEqual([]);
    } finally {
      first.open();
      second.open();
    }
  });
}

test("uma falha termina o skeleton e permite repetir a leitura", async ({ page }) => {
  const response = gate();
  let attempts = 0;
  await page.route(endpoint, async (route) => {
    if (++attempts === 1) {
      await response.waiting;
      await route.fulfill({ status: 503, json: {} });
    } else await route.fulfill({ json: initial });
  });
  try {
    await page.goto(url);
    await expect(page.locator(".skeleton .sk-shapes").last()).toBeVisible();
    response.open();
    await expect(page.getByRole("heading", { name: "Não foi possível abrir o projeto" })).toBeVisible();
    await expect(page.locator(".skeleton")).toHaveCount(0);
    await page.getByRole("button", { name: "Tentar de novo" }).click();
    await expect(page.getByRole("button", { name: initial.tasks[0]!.title })).toBeVisible();
  } finally {
    response.open();
  }
});

test("busca local mantém o campo enquanto respostas chegam fora de ordem e após trocar de rota", async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const reveals = await recordReadReveals(page);
  await page.addInitScript(() => {
    const held = new Map<string, () => Promise<void>>();
    Object.assign(window, { heldSearches: held });
    const postMessage = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...rest: [(Transferable[] | StructuredSerializeOptions)?]) {
      const text = message?.request?.body?.text;
      if (message?.action === "product" && message.request.path === "/search" &&
        typeof text === "string" && text.startsWith("retida")) {
        held.set(text, () => new Promise<void>((resolve) => {
          const receive = (event: MessageEvent<{ id: number }>) => {
            if (event.data.id !== message.id) return;
            this.removeEventListener("message", receive);
            resolve();
          };
          this.addEventListener("message", receive);
          Reflect.apply(postMessage, this, [message, ...rest]);
        }));
        return;
      }
      Reflect.apply(postMessage, this, [message, ...rest]);
    };
  });
  const sendHeld = async (text: string) => {
    await page.evaluate((term) => {
      const held = (window as Window & { heldSearches?: Map<string, () => Promise<void>> }).heldSearches;
      return held?.get(term)?.();
    }, text);
  };
  await page.goto("/sign-in");
  await page.getByRole("button", { name: /neste navegador, sem conta/ }).click();
  await expect(page.locator(".col h1").filter({ hasText: "Hoje" }).first()).toBeVisible();
  await page.goto("/search");

  const input = page.getByRole("searchbox", { name: "Buscar tarefas por título ou descrição" });
  const loading = page.locator(".content .skeleton .sk-shapes").last();
  // O skeleton da abertura da página pode passar do atraso; só a leitura da busca entra na conta.
  await expect(input).toBeVisible();
  await expect(page.locator(".content .skeleton")).toHaveCount(0);
  await page.evaluate(() => {
    const state = window as Window & { revealedSearch?: boolean };
    state.revealedSearch = false;
    document.addEventListener("animationend", (event) => {
      if (event.animationName === "sk-reveal" && (event.target as Element).closest(".content")) state.revealedSearch = true;
    });
  });
  const beforeFastRead = await reveals();
  await input.fill("leitura rápida sem tarefas");
  await expect(page.getByText("Nenhum resultado encontrado.")).toBeVisible();
  expect(await page.evaluate(() => (window as Window & { revealedSearch?: boolean }).revealedSearch)).toBe(false);
  expect(await reveals()).toEqual(beforeFastRead);

  await input.fill("retida primeiro");
  await expect(loading).toBeVisible();
  await expect(input).toBeFocused();
  await input.fill("zzz sem tarefas");
  await expect(page.getByText("Nenhum resultado encontrado.")).toBeVisible();
  await sendHeld("retida primeiro");
  await expect(input).toHaveValue("zzz sem tarefas");
  await expect(loading).toHaveCount(0);

  await input.fill("retida ao sair");
  await expect(loading).toBeVisible();
  if (isMobile) await page.getByRole("button", { name: "Voltar", exact: true }).click();
  else await page.getByRole("link", { name: /^Hoje(?: |$)/ }).click();
  await sendHeld("retida ao sair");
  await expect(page).toHaveURL(isMobile ? /\/browse$/ : /\/today$/);
  await expect(input).toHaveCount(0);
});

test("Em breve usa colunas de carregamento quando a visualização é Painel", async ({ page }) => {
  await page.addInitScript(() => {
    const control: { hold: boolean; release?: () => void } = { hold: false };
    Object.assign(window, { upcomingControl: control });
    const postMessage = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...rest: [(Transferable[] | StructuredSerializeOptions)?]) {
      const send = () => Reflect.apply(postMessage, this, [message, ...rest]);
      if (message?.action === "product" && message.request.path.startsWith("/views/upcoming") && control.hold) {
        control.release = send;
      } else send();
    };
  });
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Usar neste navegador, sem conta" }).click();
  await page.getByRole("link", { name: "Em breve", exact: true }).click();
  await page.getByRole("button", { name: "Mostrar: Lista" }).click();
  await page.getByRole("radio", { name: "Painel" }).click();
  await page.keyboard.press("Escape");
  const board = page.locator(".agenda-board");
  await expect(board.locator(".column")).toHaveCount(7);

  await page.evaluate(() => {
    (window as Window & { upcomingControl?: { hold: boolean } }).upcomingControl!.hold = true;
  });
  const nextWeek = page.getByRole("button", { name: "Próxima semana" });
  await nextWeek.focus();
  await page.keyboard.press("Enter");
  const columns = page.locator(".sk-board .column");
  await expect(columns.first()).toBeVisible();
  await expect(columns).toHaveCount(7);
  const first = await columns.first().boundingBox();
  const second = await columns.nth(1).boundingBox();
  expect(second!.x).toBeGreaterThan(first!.x + first!.width);
  await page.evaluate(() => {
    const control = (window as Window & { upcomingControl?: { hold: boolean; release: () => void } }).upcomingControl!;
    control.hold = false;
    control.release();
  });
  await expect(columns).toHaveCount(0);
  await expect(board.locator(".column")).toHaveCount(7);
});
