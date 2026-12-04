// Gera apps/web/public/third-party-licenses.txt com os avisos do que vai nos apps distribuídos: pacotes npm de
// produção, crates dos alvos publicados e os ícones do Tabler. O arquivo acompanha o web, os instaladores e as imagens.
// Rode na raiz com Node 24 depois de pnpm install, ao adicionar ou atualizar dependências (precisa de cargo e internet):
//   node scripts/generate-licenses.mjs
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const SPDX = "https://raw.githubusercontent.com/spdx/license-list-data/v3.27.0/text";
const TARGETS = ["aarch64-apple-darwin", "x86_64-apple-darwin", "aarch64-pc-windows-msvc", "x86_64-pc-windows-msvc",
  "aarch64-unknown-linux-gnu", "x86_64-unknown-linux-gnu"];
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

// npm: segue dependencies e optionalDependencies a partir dos workspaces, sem as peers que só servem ao desenvolvimento.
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
    // Binários por plataforma: a licença é a mesma, e a máquina que gera não define a lista.
    const name = manifest.name.replace(/-(darwin|linux|linuxmusl|win32)-.+$/, "-*");
    packages.push({ name: `${name} ${manifest.version}`, license, texts: licenseTexts(dir, license), owner: author ?? `${manifest.name} contributors` });
  }
  for (const name of Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies })) {
    const found = locate(dir, name);
    if (found) visit(found);
    else if (!manifest.optionalDependencies?.[name]) throw new Error(`Dependência ausente: ${name} em ${manifest.name}`);
  }
}
for (const app of ["apps/web", "apps/desktop"]) visit(join(root, app));
// Só é devDependency porque o build copia os arquivos prontos.
visit(locate(join(root, "apps/web"), "@sqlite.org/sqlite-wasm"));
// O Next.js traz dependências já compiladas dentro do próprio pacote.
const compiled = join(locate(join(root, "apps/web"), "next"), "dist/compiled");
for (const file of readdirSync(compiled, { recursive: true }).filter((path) => /(^|\/)LICENSE[^/]*$/i.test(path)).sort()) {
  packages.push({ name: `next/${dirname(file)}`, license: "", texts: [read(join(compiled, file))], owner: "" });
}

// Rust: dependências normais dos seis alvos publicados.
const crates = new Map();
const reached = new Set();
for (const target of TARGETS) {
  const metadata = JSON.parse(execFileSync("cargo", ["metadata", "--locked", "--format-version", "1", "--filter-platform", target],
    { cwd: join(root, "apps/desktop/src-tauri"), maxBuffer: 1 << 28 }));
  for (const crate of metadata.packages) crates.set(crate.id, crate);
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const visited = new Set();
  const queue = [metadata.resolve.root];
  while (queue.length) {
    const id = queue.pop();
    if (visited.has(id)) continue;
    visited.add(id);
    if (id !== metadata.resolve.root) reached.add(id);
    for (const dep of nodes.get(id).deps) if (dep.dep_kinds.some(({ kind }) => kind === null)) queue.push(dep.pkg);
  }
}
for (const id of reached) {
  const { name, version, license, authors, manifest_path: manifest } = crates.get(id);
  packages.push({ name: `${name} ${version}`, license: license ?? "", texts: licenseTexts(dirname(manifest), license ?? ""), owner: authors.join(", ") || `${name} contributors` });
}
// C embutido nos binários: SQLCipher em todos os sistemas e OpenSSL no Windows.
for (const [crate, name, file] of [["libsqlite3-sys", "SQLCipher", "sqlcipher/LICENSE"], ["openssl-src", "OpenSSL", "openssl/LICENSE.txt"]]) {
  const { manifest_path: manifest } = [...crates.values()].find((entry) => entry.name === crate);
  packages.push({ name, license: "", texts: [read(join(dirname(manifest), file))], owner: "" });
}

const tabler = readFileSync(join(root, "packages/ui/src/client/project-icon-paths.ts"), "utf8").match(/\/\*! (Tabler Icons \S+)\n\n([\s\S]+?)\n\*\//);
packages.push({ name: tabler[1], license: "MIT", texts: [tabler[2]], owner: "" });

// Alguns pacotes declaram a licença sem trazer o texto: usa o da lista SPDX, com o autor declarado.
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
    // A LGPL complementa a GPL e só vale acompanhada dela.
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
const sections = [...groups.values()].map(({ text, names }) => ({ text, names: [...names].sort(order) })).sort((a, b) => order(a.names[0], b.names[0]));
const rule = "=".repeat(80);
const output = `Feito - Third-party licenses\n\nFeito includes the software and fonts below, under their own licenses.\nTheir source code, unmodified, is available at https://www.npmjs.com and https://crates.io by name and version.\n\n${sections
  .map(({ names, text }) => `${rule}\n${names.join("\n")}\n${"-".repeat(80)}\n\n${text}\n`).join("\n")}`;
writeFileSync(join(root, "apps/web/public/third-party-licenses.txt"), output);
console.log(`${packages.length} componentes, ${sections.length} textos, ${Math.round(output.length / 1024)} KB.`);
