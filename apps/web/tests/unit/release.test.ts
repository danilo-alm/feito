import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error O script do CI é JavaScript puro, sem declarações de tipo.
import { apps, bumpBuild, commitsFor, compareVersions, nextVersion, parseCommit, readNotes, renderNotes } from "../../../../scripts/release.mjs";

const commit = (subject: string, touches: string[], body = "") => ({ hash: "a".repeat(40), subject, body, touches });
const descriptions = (app: string, commits: ReturnType<typeof commit>[]) =>
  commitsFor(app, commits).map(({ description }: { description: string }) => description);
const shared = ["server", "desktop", "mobile"];

describe("releases por app", () => {
  it("leva um commit compartilhado a todos os apps que ele toca", () => {
    const commits = [commit("feat: novas etiquetas (#10)", shared), commit("fix(ui): foco no menu (#11)", ["server", "desktop"])];
    expect(descriptions("desktop", commits)).toEqual(["novas etiquetas", "foco no menu"]);
    expect(descriptions("mobile", commits)).toEqual(["novas etiquetas"]);
  });

  it("o escopo de app vale mais que as pastas", () => {
    const commits = [commit("fix(mobile): gesto (#12)", shared), commit("fix(web): cabeçalho", shared), commit("feat(desktop, mobile): ícone", ["server"])];
    expect(descriptions("server", commits)).toEqual(["cabeçalho"]);
    expect(descriptions("desktop", commits)).toEqual(["ícone"]);
    expect(descriptions("mobile", commits)).toEqual(["gesto", "ícone"]);
  });

  it("deixa de fora o que não muda o app para quem usa", () => {
    expect(commitsFor("server", [
      commit("refactor: divide o módulo", shared), commit("chore(release): server 1.2.0", ["server"]),
      commit("feat(landing): nova página", []), commit("sem padrão", shared),
    ])).toEqual([]);
    expect(descriptions("server", [commit("refactor!: retira a rota antiga", shared)])).toEqual(["retira a rota antiga"]);
  });

  it("calcula a próxima versão pelo maior tipo de mudança", () => {
    const next = (...subjects: string[]) => nextVersion("1.4.2", subjects.map((subject) => parseCommit(commit(subject, []))));
    expect(next("fix: a", "perf: b")).toBe("1.4.3");
    expect(next("fix: a", "feat: b")).toBe("1.5.0");
    expect(next("feat: a", "fix!: b")).toBe("2.0.0");
    expect(nextVersion("1.4.2", [parseCommit(commit("fix: a", [], "Texto\n\nBREAKING CHANGE: muda a API"))])).toBe("2.0.0");
    expect(compareVersions("1.10.0", "1.9.9")).toBeGreaterThan(0);
    expect(() => compareVersions("1.0", "1.0.0")).toThrow("Versão inválida");
  });

  it("escreve as notas e as lê de volta do changelog", () => {
    const commits = commitsFor("mobile", [commit("feat(mobile): gesto (#12)", shared), commit("fix(ui): cor", shared)]);
    const notes = renderNotes("mobile", { version: "1.2.0", base: "mobile-v1.1.0", commits, date: "2026-12-21" });
    expect(notes).toContain("compare/mobile-v1.1.0...mobile-v1.2.0) (2026-12-21)");
    const changelog = `# Feito Mobile changelog\n\n${notes}\n\n## [1.1.0](x) (2026-12-01)\n\n### Fixes\n\n* antigo\n`;
    const read = readNotes(changelog, "1.2.0");
    expect(read).toMatch(/^### What's New\n\n\* gesto \(\[#12\]/);
    expect(read).toContain("* **ui:** cor ([aaaaaaa]");
    expect(read).not.toContain("antigo");
    expect(readNotes(changelog, "1.1.0")).toBe("### Fixes\n\n* antigo");
    expect(() => readNotes(changelog, "9.0.0")).toThrow("9.0.0");
  });

  it("aumenta o número de build das duas lojas juntas", () => {
    const first = bumpBuild({ expo: { version: "1.1.0", ios: {}, android: {} } });
    expect(first.expo).toMatchObject({ ios: { buildNumber: "1" }, android: { versionCode: 1 } });
    expect(bumpBuild({ expo: { ios: { buildNumber: "7" }, android: { versionCode: 4 } } }).expo)
      .toMatchObject({ ios: { buildNumber: "8" }, android: { versionCode: 8 } });
  });

  it("os arquivos de cada app guardam a mesma versão", () => {
    for (const { files } of Object.values(apps) as { files: { path: string; pattern: RegExp }[] }[]) {
      const versions = files.map(({ path, pattern }) => {
        const match = pattern.exec(readFileSync(new URL(`../../../../${path}`, import.meta.url), "utf8"))!;
        return match[0].slice(match[1].length, -match[2].length);
      });
      expect(new Set(versions).size).toBe(1);
      expect(versions[0]).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });
});
