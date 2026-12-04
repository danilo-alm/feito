import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const file = (path: string) => readFileSync(new URL(`../../../../${path}`, import.meta.url), "utf8");

// Ao falhar, rode scripts/generate-licenses.mjs.
it("o arquivo de licenças cobre as dependências diretas, os crates e os ícones distribuídos", () => {
  const licenses = file("apps/web/public/third-party-licenses.txt");
  const listed = (name: string) => licenses.includes(`\n${name} `);
  const npm = ["apps/web", "apps/desktop", "packages/core", "packages/ui"]
    .flatMap((path) => Object.keys(JSON.parse(file(`${path}/package.json`)).dependencies as Record<string, string>))
    .filter((name) => !name.startsWith("@feito/"));
  const crates = file("apps/desktop/src-tauri/Cargo.toml").split(/^\[/m)
    .filter((section) => /^(target\..+\.)?dependencies\]/.test(section))
    .flatMap((section) => [...section.matchAll(/^([\w-]+) = /gm)].map((match) => match[1]));
  expect(crates).toContain("tauri");
  expect([...npm, ...crates, "@sqlite.org/sqlite-wasm", "Tabler Icons"].filter((name) => !listed(name))).toEqual([]);
  expect(licenses).toContain("Copyright (c) 2020-2026 Paweł Kuna");
  for (const name of ["SQLCipher", "OpenSSL"]) expect(licenses).toContain(`\n${name}\n`);
});
