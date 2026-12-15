// Gera src/licenses.generated.json com os avisos do que vai no app do celular: pacotes npm de produção (os
// módulos nativos do Expo vêm neles), o SQLCipher do expo-sqlite e os ícones do Tabler. Segue as regras de
// scripts/generate-licenses.mjs, que faz o mesmo para o web e o desktop. Rode em apps/mobile com Node 24
// depois de pnpm install, ao adicionar ou atualizar dependências (precisa de internet): `node scripts/licenses.mjs`.
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const app = resolve(import.meta.dirname, "..");
const root = resolve(app, "../..");
const SPDX = "https://raw.githubusercontent.com/spdx/license-list-data/v3.27.0/text";
const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense|copyright)/i;

/** @type {{ name: string, license: string, texts: string[], owner: string }[]} */
const packages = [];
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const read = (path) => readFileSync(path, "utf8").replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").trim();
/** Quando o autor oferece MIT como alternativa, basta o texto da MIT, com os avisos à parte. */
function licenseTexts(dir, license) {
  const files = readdirSync(dir, { withFileTypes: true }).filter((file) => file.isFile() && LICENSE_FILE.test(file.name)).map((file) => file.name).sort();
  const mit = /\bOR\b|\//.test(license) && !/\bAND\b/.test(license) ? files.filter((file) => /mit/i.test(file)) : [];
  return (mit.length ? files.filter((file) => mit.includes(file) || /^(notice|copyright)/i.test(file)) : files).map((file) => read(join(dir, file)));
}

const seen = new Set();
function locate(from, name) {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(candidate)) return realpathSync(candidate);
    if (dir === dirname(dir)) return null;
  }
}
function visit(dir) {
  if (seen.has(dir)) return;
  seen.add(dir);
  const manifest = json(join(dir, "package.json"));
  if (!manifest.name.startsWith("@feito/")) {
    const license = typeof manifest.license === "string" ? manifest.license : manifest.license?.type ?? "";
    const author = typeof manifest.author === "string" ? manifest.author : manifest.author?.name;
    const name = manifest.name.replace(/-(darwin|linux|linuxmusl|win32)-.+$/, "-*");
    packages.push({ name: `${name} ${manifest.version}`, license, texts: licenseTexts(dir, license), owner: author ?? `${manifest.name} contributors` });
  }
  for (const name of Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies })) {
    const found = locate(dir, name);
    if (found) visit(found);
    else if (!manifest.optionalDependencies?.[name]) throw new Error(`Dependência ausente: ${name} em ${manifest.name}`);
  }
}
visit(app);

// O expo-sqlite compila o SQLCipher junto; o aviso dele está no próprio código.
const amalgamation = readFileSync(join(locate(app, "expo-sqlite"), "vendor/sqlcipher/sqlite3.c"), "utf8");
const sqlcipher = amalgamation.match(/\*\* (Copyright \(c\) \d{4}-\d{4}, ZETETIC LLC[\s\S]+?)\n\*\*\n\*\//);
if (!sqlcipher) throw new Error("Aviso do SQLCipher não encontrado");
packages.push({ name: "SQLCipher", license: "", texts: [sqlcipher[1].replace(/^\*\* ?/gm, "").trim()], owner: "" });

const tabler = readFileSync(join(root, "packages/ui/src/client/project-icon-paths.ts"), "utf8").match(/\/\*! (Tabler Icons \S+)\n\n([\s\S]+?)\n\*\//);
packages.push({ name: tabler[1], license: "MIT", texts: [tabler[2]], owner: "" });

const spdx = new Map();
async function standardText(id) {
  if (!spdx.has(id)) {
    const response = await fetch(`${SPDX}/${id}.txt`);
    if (!response.ok) throw new Error(`Texto da licença ${id}: HTTP ${response.status}`);
    spdx.set(id, (await response.text()).replace(/\r\n?/g, "\n").trim());
  }
  return spdx.get(id);
}
for (const entry of packages) {
  if (entry.texts.length) continue;
  if (!entry.license) throw new Error(`Sem licença declarada: ${entry.name}`);
  const options = entry.license.replace(/[()]/g, "").split(/\s+OR\s+|\s*\/\s*/);
  const chosen = options.includes("MIT") ? "MIT" : options[0];
  for (const id of chosen.split(/\s+AND\s+/)) {
    const text = await standardText(id.split(" WITH ")[0]);
    entry.texts.push(text.replace(/<year>\s*/g, "").replace(/<(copyright holders|owner)>/g, entry.owner));
    if (id.startsWith("LGPL-3.0")) entry.texts.push(await standardText("GPL-3.0-or-later"));
  }
}

// Textos iguais aparecem uma vez, com todos os pacotes a que se aplicam.
const groups = new Map();
for (const { name, license, texts } of packages) {
  for (const text of texts) {
    const key = text.replace(/\s+/g, " ");
    const group = groups.get(key) ?? { text, names: new Set() };
    group.names.add(license ? `${name} (${license})` : name);
    groups.set(key, group);
  }
}
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sections = [...groups.values()].map(({ text, names }) => ({ names: [...names].sort(order), text })).sort((a, b) => order(a.names[0], b.names[0]));
const output = JSON.stringify(sections);
writeFileSync(join(app, "src/licenses.generated.json"), output + "\n");
console.log(`${packages.length} componentes, ${sections.length} textos, ${Math.round(output.length / 1024)} KB.`);
