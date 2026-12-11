// Depois do `vite build`: escreve o HTML estático de cada idioma, o esqueleto da demo e os ícones em dist/.
// LANDING_URL é o endereço público do site (para links canônicos e a imagem do Open Graph) e LANDING_BASE o caminho.
// A versão do Feito é lida aqui, uma vez, da API do GitHub; FEITO_RELEASE_TAG escolhe uma versão específica.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import sharp from "sharp";
import { createServer } from "vite";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const dist = here("../dist/");
const base = process.env.LANDING_BASE ?? "/";
const site = (process.env.LANDING_URL ?? "").replace(/\/$/, "");
if (!site) console.warn("LANDING_URL vazio: os links canônicos e a imagem do Open Graph saem sem o domínio.");

const vite = await createServer({ root: here("../"), configFile: here("../vite.config.ts"), server: { middlewareMode: true }, appType: "custom", logLevel: "warn" });
try {
  const render = await vite.ssrLoadModule("/src/render.tsx");
  const manifest = JSON.parse(readFileSync(`${dist}.vite/manifest.json`, "utf8"));

  // O tamanho que a demo baixa ao abrir: o JavaScript e o CSS que o quadro carrega de início, com gzip.
  const seen = new Set();
  const walk = (key) => {
    const chunk = manifest[key];
    if (!chunk || seen.has(chunk.file)) return;
    seen.add(chunk.file);
    for (const css of chunk.css ?? []) seen.add(css);
    for (const imported of chunk.imports ?? []) walk(imported);
  };
  walk("demo.html");
  const bytes = [...seen].reduce((sum, file) => sum + gzipSync(readFileSync(dist + file)).length, 0);
  const demoSize = `${Math.round(bytes / 1024 / 10) * 10} KB`;

  const assets = readdirSync(`${dist}assets`);
  const font = (pattern) => {
    const file = assets.find((name) => pattern.test(name));
    return file && `${base}assets/${file}`;
  };
  const fonts = {
    body: font(/^inter-latin-wght-normal-.*\.woff2$/),
    cozy: font(/^fraunces-latin-opsz-normal-.*\.woff2$/),
    classic: font(/^inter-tight-latin-600-normal-.*\.woff2$/),
  };

  const release = await render.fetchRelease();
  const template = readFileSync(`${dist}index.html`, "utf8");
  for (const locale of render.PAGE_LOCALES) {
    const folder = dist + render.pagePath("/", locale).slice(1);
    mkdirSync(folder, { recursive: true });
    writeFileSync(`${folder}index.html`, render.renderLanding(template, { locale, base, site, release, demoSize, fonts }));
    console.log(`${render.pagePath(base, locale)} (${locale})`);
  }
  writeFileSync(`${dist}demo.html`, render.renderDemo(readFileSync(`${dist}demo.html`, "utf8")));

  const brand = (name) => readFileSync(here(`../../../docs/brand/svg/${name}`));
  writeFileSync(`${dist}favicon.svg`, brand("favicon.svg"));
  await sharp(brand("app-icon-512.svg")).resize(180).png().toFile(`${dist}apple-touch-icon.png`);
  rmSync(`${dist}.vite`, { recursive: true });

  console.log(`Versão: ${release?.version ?? "indisponível (estado de erro)"} · demo: ${demoSize}`);
  if (!existsSync(`${dist}shots`)) console.warn("Sem public/shots: rode pnpm shots antes da build para a página ter as fotos do app.");
} finally {
  await vite.close();
}
