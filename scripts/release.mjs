#!/usr/bin/env node
// Versões independentes do servidor, do desktop e do mobile. A próxima versão e o changelog de cada um saem dos
// commits da main (Conventional Commits) desde a última tag dele. O workflow release.yml usa estes comandos:
//
//   node scripts/release.mjs plan <app>                 mostra o que falta lançar, sem gravar nada
//   node scripts/release.mjs apply <app> [--version X.Y.Z] [--at-least X.Y.Z]   grava a versão e o changelog
//   node scripts/release.mjs notes <app>                notas da versão atual, tiradas do changelog
//   node scripts/release.mjs version <app>, name <app>  versão atual e nome da release
//   node scripts/release.mjs check <tag>                confere se a tag bate com os arquivos do app
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const repository = "https://github.com/danilo-alm/feito";
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

const json = { pattern: /("version": ")[^"]+(")/ };

/**
 * `paths` são as pastas que mudam o app: um commit sem escopo de app entra no changelog de todos os que ele toca.
 * `files` guardam a versão; o primeiro é o que vale. `since` é o ponto de partida de quem ainda não tem tag própria;
 * sem ele, vale a última versão compartilhada (vX.Y.Z).
 */
export const apps = {
  server: {
    name: "Feito Server", scopes: ["server", "web"], changelog: "apps/web/CHANGELOG.md",
    paths: ["apps/web", "packages/core", "packages/ui", "docker", "Dockerfile", "compose.prod.yaml", "compose.prod.tunnel.yaml"],
    files: [{ path: "apps/web/package.json", ...json }],
  },
  desktop: {
    name: "Feito Desktop", scopes: ["desktop"], changelog: "apps/desktop/CHANGELOG.md",
    paths: ["apps/desktop", "packages/core", "packages/ui"],
    files: [
      { path: "apps/desktop/src-tauri/tauri.conf.json", ...json },
      { path: "apps/desktop/package.json", ...json },
      { path: "apps/desktop/src-tauri/Cargo.toml", pattern: /(^version = ")[^"]+(")/m },
      { path: "apps/desktop/src-tauri/Cargo.lock", pattern: /(name = "feito-desktop"\nversion = ")[^"]+(")/ },
    ],
  },
  mobile: {
    name: "Feito Mobile", scopes: ["mobile"], changelog: "apps/mobile/CHANGELOG.md", since: "v1.0.0",
    // O React Native não usa os componentes nem as telas de packages/ui.
    paths: ["apps/mobile", "packages/core", "packages/ui/src/client", "packages/ui/src/i18n", "packages/ui/src/assets", "packages/ui/src/globals.css"],
    files: [{ path: "apps/mobile/app.json", ...json }, { path: "apps/mobile/package.json", ...json }],
  },
};

const sections = [["feat", "What's New"], ["fix", "Fixes"], ["perf", "Performance"], ["revert", "Reverts"]];

export function parseCommit({ hash, subject, body = "" }) {
  const match = /^([a-z]+)(?:\(([^)]+)\))?(!)?: (.+)$/.exec(subject);
  if (!match) return null;
  const [, type, scope, mark, text] = match;
  const pull = / \(#(\d+)\)$/.exec(text)?.[1];
  return {
    hash, type, scope, pull,
    breaking: !!mark || /^BREAKING[ -]CHANGE: /m.test(body),
    description: pull ? text.slice(0, text.lastIndexOf(" (#")) : text,
  };
}

/** Um escopo de app, como `fix(mobile)`, leva o commit só para ele. Sem um, valem as pastas que o commit tocou. */
export function commitsFor(app, commits) {
  const owners = (scope) => Object.keys(apps).filter((key) => apps[key].scopes.includes(scope));
  return commits.flatMap((commit) => {
    const parsed = parseCommit(commit);
    if (!parsed || (!parsed.breaking && !sections.some(([type]) => type === parsed.type))) return [];
    const named = (parsed.scope ?? "").split(/,\s*/).flatMap(owners);
    return (named.length ? named.includes(app) : commit.touches.includes(app)) ? [parsed] : [];
  });
}

const numbers = (version) => {
  const match = versionPattern.exec(version);
  if (!match) throw new Error(`Versão inválida: ${version}. Use X.Y.Z.`);
  return match.slice(1).map(Number);
};

export function compareVersions(a, b) {
  const [left, right] = [numbers(a), numbers(b)];
  const index = left.findIndex((value, i) => value !== right[i]);
  return index < 0 ? 0 : left[index] - right[index];
}

export function nextVersion(current, commits) {
  const [major, minor, patch] = numbers(current);
  if (commits.some(({ breaking }) => breaking)) return `${major + 1}.0.0`;
  if (commits.some(({ type }) => type === "feat")) return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

export function renderNotes(app, { version, base, commits, date }) {
  const line = ({ hash, scope, description, pull }) => {
    const link = pull ? `[#${pull}](${repository}/pull/${pull})` : `[${hash.slice(0, 7)}](${repository}/commit/${hash})`;
    return `* ${scope && !apps[app].scopes.includes(scope) ? `**${scope}:** ` : ""}${description} (${link})`;
  };
  const groups = [
    ["⚠ Breaking Changes", commits.filter(({ breaking }) => breaking)],
    ...sections.map(([type, title]) => [title, commits.filter((commit) => commit.type === type && !commit.breaking)]),
  ].filter(([, list]) => list.length);
  return [
    `## [${version}](${repository}/compare/${base}...${app}-v${version}) (${date})`,
    ...groups.map(([title, list]) => `### ${title}\n\n${list.map(line).join("\n")}`),
  ].join("\n\n");
}

/** Texto da versão no changelog, sem o título, para a release do GitHub. */
export function readNotes(changelog, version) {
  const start = changelog.indexOf(`## [${version}](`);
  if (start < 0) throw new Error(`O changelog não tem a versão ${version}.`);
  const next = changelog.indexOf("\n## [", start);
  return changelog.slice(changelog.indexOf("\n", start), next < 0 ? undefined : next).trim();
}

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
const read = (path) => readFileSync(root + path, "utf8");

function readVersion({ path, pattern }) {
  const match = pattern.exec(read(path));
  if (!match) throw new Error(`Não há versão em ${path}.`);
  return match[0].slice(match[1].length, -match[2].length);
}

function baseTag(app) {
  const newest = (prefix) => git("tag", "--merged", "HEAD", "--list", `${prefix}*`).split("\n")
    .map((tag) => tag.slice(prefix.length)).filter((version) => versionPattern.test(version)).sort(compareVersions).at(-1);
  const own = newest(`${app}-v`);
  if (own) return `${app}-v${own}`;
  const shared = apps[app].since ?? (newest("v") && `v${newest("v")}`);
  if (!shared) throw new Error("Nenhuma tag de versão encontrada. Busque o histórico e as tags.");
  return shared;
}

function readCommits(base) {
  const range = `${base}..HEAD`;
  const touched = Object.entries(apps).map(([app, { paths }]) => [app, new Set(git("log", "--format=%H", range, "--", ...paths).split("\n"))]);
  return git("log", "--format=%H%x1f%s%x1f%b%x1e", range).split("\x1e").map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    const [hash, subject, body] = entry.split("\x1f");
    return { hash, subject, body, touches: touched.filter(([, hashes]) => hashes.has(hash)).map(([app]) => app) };
  });
}

function plan(app, { version: chosen, atLeast } = {}) {
  const current = readVersion(apps[app].files[0]);
  const base = baseTag(app);
  const commits = commitsFor(app, readCommits(base));
  if (!commits.length && !chosen) return { app, current, base, version: null, notes: "" };
  let version = chosen ?? nextVersion(current, commits);
  // Uma versão já escolhida para o PR aberto não volta atrás quando a main avança.
  if (!chosen && atLeast && compareVersions(atLeast, version) > 0) version = atLeast;
  if (compareVersions(version, current) <= 0) throw new Error(`A versão ${version} precisa ser maior que a atual, ${current}.`);
  return { app, current, base, version, notes: renderNotes(app, { version, base, commits, date: new Date().toISOString().slice(0, 10) }) };
}

/** Cada envio às lojas precisa de um número de build maior, mesmo sem mudar a versão. */
export function bumpBuild(config) {
  const next = Math.max(Number(config.expo.ios.buildNumber ?? 0), config.expo.android.versionCode ?? 0) + 1;
  return {
    ...config,
    expo: { ...config.expo, ios: { ...config.expo.ios, buildNumber: String(next) }, android: { ...config.expo.android, versionCode: next } },
  };
}

function apply(app, options) {
  const result = plan(app, options);
  if (!result.version) return result;
  const { files, changelog, name } = apps[app];
  for (const file of files) {
    readVersion(file);
    writeFileSync(root + file.path, read(file.path).replace(file.pattern, `$1${result.version}$2`));
  }
  if (app === "mobile") {
    writeFileSync(`${root}apps/mobile/app.json`, `${JSON.stringify(bumpBuild(JSON.parse(read("apps/mobile/app.json"))), null, 2)}\n`);
  }
  const title = `# ${name} changelog\n`;
  const previous = existsSync(root + changelog) ? read(changelog) : title;
  if (!previous.startsWith(title)) throw new Error(`O título de ${changelog} deve ser "${title.trim()}".`);
  writeFileSync(root + changelog, `${title}\n${result.notes}\n${previous.slice(title.length)}`);
  return result;
}

function check(tag) {
  const [, app, version] = /^(server|desktop|mobile)-v(.+)$/.exec(tag) ?? [];
  if (!app || !versionPattern.test(version)) throw new Error(`A tag deve ser server-vX.Y.Z, desktop-vX.Y.Z ou mobile-vX.Y.Z: ${tag}`);
  for (const file of apps[app].files) {
    const found = readVersion(file);
    if (found !== version) throw new Error(`A versão em ${file.path} deve ser ${version}, e é ${found}.`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    const [command, target, ...rest] = process.argv.slice(2);
    if (command === "check") check(target ?? "");
    else {
      if (!Object.hasOwn(apps, target ?? "")) throw new Error(`Informe o app: ${Object.keys(apps).join(", ")}.`);
      const option = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined) || undefined;
      const options = { version: option("--version"), atLeast: option("--at-least") };
      if (command === "plan" || command === "apply") {
        const result = (command === "plan" ? plan : apply)(target, options);
        console.log(JSON.stringify(result, null, 2));
      } else if (command === "notes") console.log(readNotes(read(apps[target].changelog), readVersion(apps[target].files[0])));
      else if (command === "version") console.log(readVersion(apps[target].files[0]));
      else if (command === "name") console.log(apps[target].name);
      else throw new Error("Comandos: plan, apply, notes, version, name, check.");
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
