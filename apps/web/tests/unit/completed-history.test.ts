import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Activity, PostponedTask } from "@feito/core/types";
import { activityLevel, activityWeeks, DAY_LEVELS, entriesByDay, HISTORY_TABS, historySummary, postponedDates, sayPhrase } from "@feito/ui/client/completed-history";

const english = JSON.parse(readFileSync(new URL("../../../../packages/ui/src/i18n/en.json", import.meta.url), "utf8")) as Record<string, string>;

const project = (id: string) => ({ id, name: id, isInbox: false, color: null, icon: "hash" }) as Activity["projects"][number];
const activity: Activity = {
  start: "2026-11-30",
  projects: [project("a"), project("b")],
  days: [
    { date: "2026-12-01", projectId: "a", count: 2 },
    { date: "2026-12-02", projectId: "b", count: 1 },
    { date: "2026-12-08", projectId: "a", count: 1 },
    { date: "2026-12-09", projectId: "b", count: 3 },
  ],
} as Activity;

describe("resumo das concluídas", () => {
  it("compara a semana atual com o mesmo ponto da anterior", () => {
    const summary = historySummary(activity, { mode: "week", anchor: "2026-12-09", today: "2026-12-09", projectId: null });
    expect(summary).toMatchObject({ from: "2026-12-07", to: "2026-12-13", last: "2026-12-09", current: true, previous: "2026-11-30", total: 4 });
    // Até quarta: 3 na semana passada, 4 nesta.
    expect(summary.comparison).toEqual({ key: "{0} a mais que {1}.", params: [1, "no mesmo ponto da semana passada"] });
    expect(summary.ranking.map(({ project: { id }, count, share }) => [id, count, share])).toEqual([["b", 3, 1], ["a", 1, 1 / 3]]);
  });

  it("filtra pelo projeto e não compara antes do início do histórico", () => {
    const summary = historySummary(activity, { mode: "week", anchor: "2026-12-01", today: "2026-12-09", projectId: "a" });
    expect(summary).toMatchObject({ total: 2, current: false, previous: null });
    expect(summary.comparison).toEqual({ key: "Sem período anterior para comparar." });
    expect(summary.count("2026-12-02")).toBe(0);
  });

  it("usa só frases que existem no catálogo e traduz também os parâmetros", () => {
    const keys = [
      ...HISTORY_TABS.map(({ label }) => label),
      ...(["week", "month"] as const).flatMap((mode) => ["2026-12-09", "2026-12-20"].flatMap((today) => {
        const { comparison } = historySummary(activity, { mode, anchor: "2026-12-09", today, projectId: null });
        return [comparison.key, ...(comparison.params ?? []).filter((value) => typeof value === "string")];
      })),
    ];
    for (const key of keys) expect(Object.hasOwn(english, key), key).toBe(true);
    expect(sayPhrase((key, params) => `${key}|${params?.join(",") ?? ""}`.replace("na semana", "NA SEMANA"),
      { key: "O mesmo que {0}.", params: ["na semana anterior"] })).toBe("O mesmo que {0}.|NA SEMANA anterior|");
  });

  it("agrupa por dia, pinta o mapa e guarda as datas de uma tarefa adiada", () => {
    const entry = (taskId: string, date: string) => ({ taskId, date }) as Parameters<typeof entriesByDay>[0][number];
    expect(entriesByDay([entry("x", "2026-12-09"), entry("y", "2026-12-09"), entry("z", "2026-12-08")]).map(([date, items]) => [date, items.length]))
      .toEqual([["2026-12-09", 2], ["2026-12-08", 1]]);
    expect([0, 1, 3, 5, 7, 20].map((count) => activityLevel(count, DAY_LEVELS))).toEqual([0, 1, 2, 3, 4, 4]);
    expect(activityWeeks("2026-11-30", "2026-12-15")).toEqual(["2026-11-30", "2026-12-07", "2026-12-14"]);
    expect(activityWeeks("2026-11-30", "2026-12-15", 2)).toEqual(["2026-12-07", "2026-12-14"]);
    const task = { postponements: [{ from: "2026-12-01", to: "2026-12-03" }, { from: "2026-12-03", to: "2026-12-10" }] } as PostponedTask;
    expect(postponedDates(task, "2026-12-10")).toEqual(["2026-12-01", "2026-12-03", "2026-12-10"]);
    expect(postponedDates(task, null)).toEqual(["2026-12-01", "2026-12-03", "2026-12-10"]);
  });
});
