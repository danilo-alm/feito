import { describe, expect, it } from "vitest";
import type { ProjectPage, TaskItem } from "@feito/core/types";
import { carryChanges, carryKey, carrySteps, carryTarget, withCarriedTask } from "@feito/ui/client/task-carry";
import { resolveSlot } from "@feito/ui/client/tree";

const REF = "2026-03-10";
const task = (id: string, fields: Partial<TaskItem> = {}) => ({
  id, projectId: "a", sectionId: null, parentId: null, status: "active", dueDate: null, labels: [], childIds: [], recurrence: null, ...fields,
}) as unknown as TaskItem;
const page = (sortMode = "manual") => ({
  project: { id: "b", view: { layout: "list", sortMode } },
  sections: [{ id: "s", name: "Seção" }],
  tasks: [task("um", { projectId: "b", sectionId: "s" }), task("dois", { projectId: "b", sectionId: "s" })],
  groups: [{ sectionId: null, rootIds: [] }, { sectionId: "s", rootIds: ["um", "dois"] }],
}) as unknown as ProjectPage;

describe("tarefa levada ao menu lateral", () => {
  it("lê de volta o destino escrito na linha e ignora o que não é destino", () => {
    for (const target of [{ kind: "project", id: "a:b" }, { kind: "label", id: "x" }, { kind: "today" }, { kind: "completed" }] as const) {
      expect(carryTarget(carryKey(target))).toEqual(target);
    }
    for (const key of [undefined, "", "project:", "upcoming"]) expect(carryTarget(key)).toBeNull();
  });

  it("só muda a tarefa que ainda não está no destino", () => {
    const project = { kind: "project", id: "a" } as const;
    expect(carryChanges(task("t"), project, REF)).toBe(false);
    expect(carryChanges(task("t", { sectionId: "s" }), project, REF)).toBe(true);
    expect(carryChanges(task("t", { parentId: "pai" }), project, REF)).toBe(true);
    expect(carryChanges(task("t", { dueDate: REF }), { kind: "today" }, REF)).toBe(false);
    expect(carryChanges(task("t", { labels: [{ id: "x", name: "x" }] }), { kind: "label", id: "x" }, REF)).toBe(false);
  });

  it("escolhe a posição na seção de um projeto em que a tarefa ainda não está", () => {
    const result = resolveSlot(withCarriedTask(page(), task("t")), "t", "s", 1, 0);
    expect(result?.plan).toMatchObject({ valid: true, steps: [{ projectId: "b", sectionId: "s", parentId: null, afterId: "um" }] });
    const sorted = resolveSlot(withCarriedTask(page("date"), task("t")), "t", null, 0, 0);
    expect(sorted?.plan).toMatchObject({ valid: true, steps: [{ projectId: "b", sectionId: null, parentId: null }] });
  });

  it("tira a subtarefa de baixo do pai antes de trocar de projeto", () => {
    const step = { type: "position", projectId: "b", sectionId: "s", parentId: null } as const;
    expect(carrySteps(task("t"), [step])).toEqual([step]);
    expect(carrySteps(task("t", { parentId: "pai", sectionId: "x" }), [step]))
      .toEqual([{ type: "position", projectId: "a", sectionId: "x", parentId: null }, step]);
  });
});
