// Fotos do app para a landing, tiradas do app de verdade: sobe o desktop no navegador (ponte em memória),
// restaura os dados de exemplo pelo fluxo de "Restaurar backup" e fotografa cada tela em 2 idiomas × claro e escuro
// × aconchegante e clássica. Grava WebP em public/shots/ e a imagem de Open Graph em public/og-<idioma>.png.
// Uso, em apps/landing: pnpm shots (precisa do Chromium do Playwright: pnpm exec playwright install chromium).
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { createServer } from "vite";
import { previewBackup } from "../../../scripts/preview-data/backup.mjs";
import { CROPS, SHOT_SCALE, SHOT_SIZE, SHOT_VIEWPORT } from "../src/shots.ts";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const OUT = here("../public/shots/");
// O relógio fica parado na segunda, 14/12/2026, às 10:40 em São Paulo, o dia dos dados de exemplo.
const TODAY = "2026-12-14";
const NOW = new Date("2026-12-14T13:40:00Z");
mkdirSync(OUT, { recursive: true });

const desktop = await createServer({ root: here("../../desktop/"), configFile: here("../../desktop/vite.config.ts"), server: { port: 1432, strictPort: true }, logLevel: "warn" });
await desktop.listen();
const landing = await createServer({ root: here("../"), configFile: here("../vite.config.ts"), server: { port: 1443, strictPort: true }, logLevel: "warn" });
await landing.listen();
const APP = "http://127.0.0.1:1432/";
const browser = await chromium.launch();

async function save(buffer, name, crop) {
  const image = sharp(buffer);
  if (crop) image.extract(crop);
  const webp = { quality: 78, effort: 6 };
  const view = name.split("-").at(-1);
  if (view !== "mobile") {
    await image.clone().webp(webp).toFile(`${OUT}${name}-full.webp`);
  }
  const size = SHOT_SIZE[view] ?? SHOT_SIZE.screen;
  await image.resize({ width: size.width }).webp(webp).toFile(`${OUT}${name}.webp`);
  console.log(`public/shots/${name}.webp`);
}

async function capture(locale) {
  const L = locale === "en" ? (_pt, en) => en : (pt) => pt;
  const prefix = locale === "en" ? "en" : "pt";
  const context = await browser.newContext({
    viewport: SHOT_VIEWPORT, deviceScaleFactor: SHOT_SCALE, colorScheme: "light", locale,
    timezoneId: "America/Sao_Paulo", reducedMotion: "reduce",
  });
  await context.addInitScript((value) => {
    if (sessionStorage.getItem("shots")) return;
    sessionStorage.setItem("shots", "1");
    localStorage.setItem("feito:ambience", JSON.stringify({ face: "cozy", seasonalAccessories: false, alternate: { seasonalAccessories: false } }));
    localStorage.setItem("feito:onboarded", "1");
    localStorage.setItem("feito:locale", value);
  }, locale);
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  page.on("pageerror", (error) => console.error("pageerror", error.message));
  const settle = (ms = 900) => page.waitForTimeout(ms);

  async function shot(name, { crop, wait = 900 } = {}) {
    await settle(wait);
    await page.mouse.move(2, 790);
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await settle(300);
    await save(await page.screenshot({ type: "png" }), `${prefix}-${name}`, crop);
  }

  // Dados de exemplo pelo fluxo real de restauração, no espaço local em memória.
  await page.goto(`${APP}#/today`);
  await settle(1500);
  await page.goto(`${APP}#/spaces`);
  await settle(1000);
  const backup = JSON.stringify(previewBackup(locale, { today: TODAY }));
  await page.locator("#import-file").setInputFiles({ name: `feito-${locale}.json`, mimeType: "application/json", buffer: Buffer.from(backup) });
  await settle(1500);
  const replace = page.getByRole("radio", { name: new RegExp(L("Substituir", "Replace")) });
  if (await replace.count()) await replace.first().check();
  await page.getByRole("button", { name: new RegExp(`^${L("(Restaurar|Substituir)", "(Restore|Replace)")}$`) }).click();
  await page.locator(".dialog-wrap").getByRole("button", { name: L("Restaurar", "Restore"), exact: true }).click();
  await settle(6000);

  async function setFace(face) {
    await page.goto(`${APP}#/settings`);
    await settle(600);
    await page.getByRole("tab", { name: L("Ambiente", "Ambience") }).click();
    await settle(400);
    await page.getByText(face === "cozy"
      ? L("Papel de parede, mascote e saudação.", "Wallpaper, mascot and greeting.")
      : L("O Feito de sempre, liso e direto.", "The usual Feito, plain and direct.")).click();
    await settle(400);
  }
  async function layout(name) {
    await page.getByRole("button", { name: new RegExp(`^${L("Mostrar", "Show")}:`) }).first().click();
    await page.getByRole("radio", { name }).click();
    await page.keyboard.press("Escape");
    await settle(700);
  }

  for (const face of ["cozy", "classic"]) {
    await setFace(face);
    for (const theme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: theme });
      const look = `${face}-${theme}`;
      await page.goto(`${APP}#/today`); await shot(`${look}-today`);
      await page.getByRole("link", { name: new RegExp(L("Casa nova", "New home")) }).first().click(); await shot(`${look}-board`);
      await layout(L("Lista", "List")); await shot(`${look}-list`);
      await layout(L("Calendário", "Calendar")); await shot(`${look}-calendar`);
      await layout(L("Tabela", "Table")); await shot(`${look}-table`);
      await layout(L("Painel", "Board"));
      await page.getByText(L("Montar o guarda-roupa do quarto", "Assemble the bedroom wardrobe")).first().click();
      await shot(`${look}-detail`, { crop: CROPS.detail, wait: 1300 });
      await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
      await page.goto(`${APP}#/focus`); await shot(`${look}-focus`, { crop: CROPS.focus, wait: 1300 });
      await page.goto(`${APP}#/completed`); await settle(900);
      await page.getByRole("radio", { name: L("Mês", "Month") }).or(page.getByRole("button", { name: L("Mês", "Month"), exact: true })).first().click();
      await shot(`${look}-completed`, { crop: CROPS.completed, wait: 1300 });
    }
  }
  // Celular: Hoje em cada estilo e tema. O estilo muda na largura de desktop, onde os Ajustes têm abas.
  for (const face of ["cozy", "classic"]) {
    await page.setViewportSize(SHOT_VIEWPORT);
    await setFace(face);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const theme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto(`${APP}#/today`); await shot(`${face}-${theme}-mobile`);
    }
  }
  await context.close();
}

async function openGraph(locale) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.goto(`http://127.0.0.1:1443/og-${locale}.html`);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  writeFileSync(here(`../public/og-${locale}.png`), await sharp(await page.locator(".lp-og").screenshot({ type: "png" })).png({ compressionLevel: 9 }).toBuffer());
  console.log(`public/og-${locale}.png`);
  await page.close();
}
const settle = (page) => page.waitForTimeout(400);

try {
  for (const locale of ["pt-BR", "en"]) {
    await openGraph(locale);
    await capture(locale);
  }
} finally {
  await browser.close();
  await desktop.close();
  await landing.close();
}
