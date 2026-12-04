import { Temporal } from "@js-temporal/polyfill";
import { describe, expect, it, vi } from "vitest";
import { defaultPreferences } from "@feito/core/domain/preferences";
import { exportLocalWorkspace, localDestinationIsEmpty, restoreLocalWorkspace } from "@feito/core/portability/local";
import { parseDocument } from "@feito/core/portability/validate";
import { handleLocal, newWorkspace, type Workspace } from "@feito/core/product/local-executor";
import { starterContent, starterCounts, starterWorkspace } from "@feito/core/product/starter";
import type { TodayView } from "@feito/core/types";
import { locales } from "@feito/core/validation/preferences";

async function run(workspace: Workspace, method: string, path: string, body?: unknown) {
  const result = await handleLocal(workspace, { method, path, body });
  expect(result.status).toBeLessThan(400);
  return result;
}

describe("conteúdo inicial", () => {
  it("é válido, tem algo para hoje e sai inteiro num backup", async () => {
    const workspace = starterWorkspace();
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
    const workspace = starterWorkspace(locale);
    expect(workspace.preferences.locale).toBe(locale);
    const { document } = exportLocalWorkspace(workspace);
    expect(parseDocument(new TextEncoder().encode(JSON.stringify(document))).errors).toEqual([]);
    expect(workspace.tasks).toHaveLength(starterCounts.tasks);
    expect(workspace.sections).toHaveLength(starterCounts.sections);
    expect(localDestinationIsEmpty(workspace)).toBe(true);
    if (locale !== "en") {
      const english = new Set(starterWorkspace("en").tasks.map(({ data }) => data.title));
      expect(workspace.tasks.filter(({ data }) => english.has(data.title))).toEqual([]);
    }
  });

  it("usa o fuso do aparelho e o padrão quando ele é desconhecido", () => {
    const zone = vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions");
    try {
      const options = new Intl.DateTimeFormat("en").resolvedOptions();
      zone.mockReturnValue({ ...options, timeZone: "Asia/Tokyo" });
      const workspace = starterWorkspace("en");
      expect(workspace.preferences.timezone).toBe("Asia/Tokyo");
      expect(localDestinationIsEmpty(workspace)).toBe(true);
      zone.mockReturnValue({ ...options, timeZone: "Etc/Unknown" });
      expect(starterWorkspace("en").preferences.timezone).toBe(defaultPreferences.timezone);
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
    const workspace = starterWorkspace();
    expect(restoreLocalWorkspace(workspace, document).tasks.map(({ data }) => data.title)).toEqual(["Do backup"]);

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
