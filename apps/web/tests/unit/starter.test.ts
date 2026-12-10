import { Temporal } from "@js-temporal/polyfill";
import { describe, expect, it, vi } from "vitest";
import { defaultPreferences } from "@feito/core/domain/preferences";
import { exportLocalWorkspace, localDestinationIsEmpty, restoreLocalWorkspace } from "@feito/core/portability/local";
import { parseDocument } from "@feito/core/portability/validate";
import { handleLocal, newWorkspace, type Workspace } from "@feito/core/product/local-executor";
import { starterContent, starterCounts, starterIdCount } from "@feito/core/product/starter";
import type { Locale } from "@feito/core/types";
import type { TodayView } from "@feito/core/types";
import { locales } from "@feito/core/validation/preferences";

async function run(workspace: Workspace, method: string, path: string, body?: unknown) {
  const result = await handleLocal(workspace, { method, path, body });
  expect(result.status).toBeLessThan(400);
  return result;
}

const ids = () => Array.from({ length: starterIdCount }, () => crypto.randomUUID());

/** Espaço novo depois do fim do primeiro acesso, que adiciona o conteúdo no idioma escolhido. */
async function starterWorkspace(locale: Locale = "en") {
  // O primeiro acesso usa o fuso do espaço, que também define o Hoje.
  const workspace = newWorkspace(locale);
  return (await run(workspace, "POST", "/starter", { locale, timezone: workspace.preferences.timezone, ids: ids() })).workspace;
}

describe("conteúdo inicial", () => {
  it("vem só no fim do primeiro acesso, uma vez, e não entra num espaço que já tem algo", async () => {
    const empty = newWorkspace("fr");
    expect(empty.projects.map(({ isInbox }) => isInbox)).toEqual([true]);
    expect(empty.tasks).toEqual([]);

    const added = await run(empty, "POST", "/starter", { locale: "fr", timezone: "Europe/Paris", ids: ids() });
    expect(added.body).toEqual({ added: true });
    expect(added.workspace.tasks).toHaveLength(starterCounts.tasks);
    const again = await run(added.workspace, "POST", "/starter", { locale: "en", timezone: "UTC", ids: ids() });
    expect(again.body).toEqual({ added: false });
    expect(again.workspace.tasks).toEqual(added.workspace.tasks);

    const written = await run(newWorkspace("fr"), "POST", "/tasks", { title: "Minha tarefa" });
    const kept = await run(written.workspace, "POST", "/starter", { locale: "fr", timezone: "Europe/Paris", ids: ids() });
    expect(kept.body).toEqual({ added: false });
    expect(kept.workspace.tasks.map(({ data }) => data.title)).toEqual(["Minha tarefa"]);

    // Os IDs vêm do aparelho: a fila repete a mesma operação no servidor com os mesmos registros.
    const supplied = ids();
    const replayed = await run(newWorkspace("fr"), "POST", "/starter", { locale: "fr", timezone: "UTC", ids: supplied });
    const { projects, sections, tasks } = replayed.workspace;
    const used = [...projects.filter(({ isInbox }) => !isInbox), ...sections, ...tasks].map(({ id }) => id)
      .concat(tasks.flatMap(({ occurrenceId }) => occurrenceId ? [occurrenceId] : []));
    expect(new Set(used)).toEqual(new Set(supplied));
    const invalid = await handleLocal(newWorkspace("fr"), { method: "POST", path: "/starter", body: { locale: "fr", timezone: "UTC", ids: ids().slice(1) } });
    expect(invalid.status).toBe(422);
  });

  it("é válido, tem algo para hoje e sai inteiro num backup", async () => {
    const workspace = await starterWorkspace();
    const { document } = exportLocalWorkspace(workspace);
    const parsed = parseDocument(new TextEncoder().encode(JSON.stringify(document)));
    expect(parsed.errors).toEqual([]);
    const today = (await run(workspace, "GET", "/views/today")).body as TodayView;
    expect(today.today).toHaveLength(2);

    const recurring = workspace.tasks.find((task) => task.occurrenceId)!;
    const completed = await run(workspace, "POST", `/tasks/${recurring.id}/complete`, {
      revision: 1, occurrenceId: recurring.occurrenceId,
    });
    const next = completed.workspace.tasks.find(({ id }) => id === recurring.id)!;
    expect(next.data.dueDate).toBe(Temporal.PlainDate.from(recurring.data.dueDate!).add({ days: 1 }).toString());
  });

  it.each(locales)("nasce em %s e dá lugar a um backup", async (locale) => {
    const workspace = await starterWorkspace(locale);
    expect(workspace.preferences.locale).toBe(locale);
    const { document } = exportLocalWorkspace(workspace);
    expect(parseDocument(new TextEncoder().encode(JSON.stringify(document))).errors).toEqual([]);
    expect(workspace.tasks).toHaveLength(starterCounts.tasks);
    expect(workspace.sections).toHaveLength(starterCounts.sections);
    expect(localDestinationIsEmpty(workspace)).toBe(true);
    if (locale !== "en") {
      const english = new Set((await starterWorkspace("en")).tasks.map(({ data }) => data.title));
      expect(workspace.tasks.filter(({ data }) => english.has(data.title))).toEqual([]);
    }
  });

  it("o espaço novo usa o fuso do aparelho e o padrão quando ele é desconhecido", () => {
    const zone = vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions");
    try {
      const options = new Intl.DateTimeFormat("en").resolvedOptions();
      zone.mockReturnValue({ ...options, timeZone: "Asia/Tokyo" });
      const workspace = newWorkspace("en");
      expect(workspace.preferences.timezone).toBe("Asia/Tokyo");
      expect(localDestinationIsEmpty(workspace)).toBe(true);
      zone.mockReturnValue({ ...options, timeZone: "Etc/Unknown" });
      expect(newWorkspace("en").preferences.timezone).toBe(defaultPreferences.timezone);
    } finally {
      zone.mockRestore();
    }
  });

  it("calcula as datas no fuso do espaço", () => {
    const now = Temporal.Instant.from("2026-12-05T01:00:00Z");
    const firstDate = (timezone: string) => starterContent(crypto.randomUUID(), { locale: "pt-BR", timezone }, () => crypto.randomUUID(), now).tasks[0].data.dueDate;
    expect(firstDate("America/Maceio")).toBe("2026-12-04");
    expect(firstDate("UTC")).toBe("2026-12-05");
  });

  it("dá lugar a um backup só enquanto ninguém mexeu nele", async () => {
    const source = await run(newWorkspace(), "POST", "/tasks", { title: "Do backup" });
    const { document } = exportLocalWorkspace(source.workspace);
    const workspace = await starterWorkspace();
    expect(restoreLocalWorkspace(workspace, document, { mode: "merge", preferences: "backup" }).workspace.tasks.map(({ data }) => data.title)).toEqual(["Do backup"]);

    const task = workspace.tasks[0];
    const section = workspace.sections[0];
    const project = workspace.projects.find(({ isInbox }) => !isInbox)!;
    const changes: [string, string, unknown?][] = [
      ["POST", "/tasks", { title: "Minha tarefa" }],
      ["PATCH", `/tasks/${task.id}`, { revision: 1, description: "Minha anotação" }],
      ["POST", `/tasks/${task.id}/complete`, { revision: 1 }],
      ["DELETE", `/tasks/${task.id}?revision=1`],
      ["POST", `/tasks/${task.id}/comments`, { body: "Meu comentário" }],
      ["PATCH", `/sections/${section.id}`, { revision: 1, name: "Minha seção" }],
      ["PATCH", `/projects/${project.id}/view`, { layout: "board" }],
      ["POST", "/labels", { name: "casa" }],
    ];
    for (const [method, path, body] of changes) {
      const changed = await run(workspace, method, path, body);
      expect(localDestinationIsEmpty(changed.workspace), `${method} ${path}`).toBe(false);
    }
  });
});
