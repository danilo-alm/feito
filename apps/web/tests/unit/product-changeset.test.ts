import { describe, expect, it } from "vitest";
import {
  childrenOf, fullScope, groupKey, groupTasks, orderedSections, recordExists, ScopeMiss, taskDescendants,
  type Coverage, type Product, type Task,
} from "@feito/core/domain/product";
import { productChangeset } from "@feito/core/product/changeset";
import { asProduct, newWorkspace } from "@feito/core/product/local-workspace";
import { labelDto, projectCounts, projectSummary, sectionDto } from "@feito/core/product/product-dto";

// Dados sintéticos: um espaço em memória com uma árvore de três níveis.
const ids = {
  root: "0b7f6a1e-1c2d-4e3f-8a9b-0c1d2e3f4a01",
  child: "0b7f6a1e-1c2d-4e3f-8a9b-0c1d2e3f4a02",
  grandchild: "0b7f6a1e-1c2d-4e3f-8a9b-0c1d2e3f4a03",
  sibling: "0b7f6a1e-1c2d-4e3f-8a9b-0c1d2e3f4a04",
  section: "0b7f6a1e-1c2d-4e3f-8a9b-0c1d2e3f4a05",
  label: "0b7f6a1e-1c2d-4e3f-8a9b-0c1d2e3f4a06",
  fresh: "0b7f6a1e-1c2d-4e3f-8a9b-0c1d2e3f4a07",
};

function task(id: string, projectId: string, parentId: string | null, position: number, completed = false): Task {
  return {
    id, revision: 1, projectId, sectionId: null, parentId, occurrenceId: null,
    data: {
      title: id.slice(-2), description: "", priority: 4, createdAt: "2026-03-10T12:00:00Z",
      completedAt: completed ? "2026-03-10T13:00:00Z" : null, dueDate: null, dueTime: null, durationMinutes: null, deadline: null, position, recurrenceRule: null,
    },
  };
}

function sample() {
  const workspace = newWorkspace();
  const inbox = workspace.projects[0];
  workspace.tasks = [
    task(ids.root, inbox.id, null, 0),
    task(ids.child, inbox.id, ids.root, 0),
    task(ids.grandchild, inbox.id, ids.child, 0, true),
    task(ids.sibling, inbox.id, null, 1),
  ];
  workspace.sections = [{ id: ids.section, revision: 1, projectId: inbox.id, data: { name: "Seção", description: "", position: 0 } }];
  workspace.labels = [{ id: ids.label, revision: 1, data: { name: "casa" } }];
  workspace.taskLabels = [[ids.root, [ids.label]]];
  return { workspace, inbox, product: asProduct(workspace) };
}

function partial(product: Product, coverage: Partial<Coverage> = {}, extra: Partial<Product> = {}): Product {
  return { ...product, ...extra, coverage: { ...fullScope.coverage, ...coverage, all: false } };
}

describe("productChangeset", () => {
  it("lista o que mudou e remove dependentes antes dos pais", () => {
    const { product: original } = sample();
    const draft = {
      ...original, tasks: new Map(original.tasks), taskLabels: new Map(original.taskLabels), labels: new Map(original.labels),
    };
    for (const id of [ids.root, ids.child, ids.grandchild]) draft.tasks.delete(id);
    draft.taskLabels.delete(ids.root);
    const renamed = { ...original.labels.get(ids.label)!, revision: 2, data: { name: "lar" } };
    draft.labels.set(ids.label, renamed);
    const completion = {
      taskId: ids.sibling, occurrenceId: ids.fresh,
      data: {
        nominalDate: "2026-03-10", dueDate: "2026-03-10", dueTime: null, completedAt: "2026-03-10T13:00:00Z",
        nextOccurrenceId: ids.fresh,
      },
    };
    const removeOccurrence = { taskId: ids.sibling, occurrenceId: ids.section };

    expect(productChangeset(original, draft, { completion }, { removeOccurrence })).toEqual({
      projects: { upsert: [], remove: [] },
      sections: { upsert: [], remove: [] },
      tasks: { upsert: [], remove: [ids.grandchild, ids.child, ids.root] },
      labels: { upsert: [renamed], remove: [] },
      taskLabels: { upsert: [], remove: [ids.root] },
      occurrences: { insert: completion, remove: removeOccurrence },
    });
  });

  it("devolve um plano vazio quando nada muda", () => {
    const { product } = sample();
    expect(productChangeset(product, { ...product, tasks: new Map(product.tasks) })).toEqual({
      projects: { upsert: [], remove: [] }, sections: { upsert: [], remove: [] }, tasks: { upsert: [], remove: [] },
      labels: { upsert: [], remove: [] }, taskLabels: { upsert: [], remove: [] }, occurrences: {},
    });
  });
});

describe("cobertura do produto", () => {
  it("percorre os mapas quando tudo foi carregado", () => {
    const { product, inbox } = sample();
    expect(childrenOf(product, ids.root).map(({ id }) => id)).toEqual([ids.child]);
    expect(Array.from(taskDescendants(product, ids.root), ({ task }) => task.id)).toEqual([ids.child, ids.grandchild]);
    expect(groupTasks(product, { projectId: inbox.id, sectionId: null, parentId: null })).toHaveLength(2);
    expect(orderedSections(product, inbox.id)).toHaveLength(1);
    expect(projectCounts(product, inbox.id)).toEqual({ activeCount: 3, completedCount: 1 });
    expect(labelDto(product, product.labels.get(ids.label)!).activeCount).toBe(1);
    expect(recordExists(product, product.tasks, ids.fresh)).toBe(false);
  });

  it("recusa conjuntos fora do escopo carregado", () => {
    const { product, inbox } = sample();
    const scoped = partial(product);
    const rootGroup = { projectId: inbox.id, sectionId: null, parentId: null };
    expect(() => childrenOf(scoped, ids.root)).toThrow(ScopeMiss);
    expect(() => taskDescendants(scoped, ids.root)).toThrow(ScopeMiss);
    expect(() => groupTasks(scoped, rootGroup)).toThrow(ScopeMiss);
    expect(() => orderedSections(scoped, inbox.id)).toThrow(ScopeMiss);
    expect(() => projectCounts(scoped, inbox.id)).toThrow(ScopeMiss);
    expect(() => sectionDto(scoped, product.sections.get(ids.section)!)).toThrow(ScopeMiss);
    expect(() => labelDto(scoped, product.labels.get(ids.label)!)).toThrow(ScopeMiss);
    expect(() => recordExists(scoped, product.tasks, ids.fresh)).toThrow(ScopeMiss);

    const covered = partial(product, {
      children: new Set([ids.root]), subtrees: new Set([ids.root]), groups: new Set([groupKey(rootGroup)]),
      sections: new Set([inbox.id]), ids: new Set([ids.fresh]),
    });
    expect(childrenOf(covered, ids.root)).toHaveLength(1);
    expect(Array.from(taskDescendants(covered, ids.root))).toHaveLength(2);
    expect(groupTasks(covered, rootGroup)).toHaveLength(2);
    expect(orderedSections(covered, inbox.id)).toHaveLength(1);
    expect(recordExists(covered, product.tasks, ids.fresh)).toBe(false);
    expect(recordExists(partial(product, {}, { existing: new Set([ids.fresh]) }), product.tasks, ids.fresh)).toBe(true);
  });

  it("lê as contagens do armazenamento num produto parcial", () => {
    const { product, inbox } = sample();
    const scoped = partial(product, {}, {
      counts: {
        activeByProject: new Map([[inbox.id, 7]]), totalByProject: new Map([[inbox.id, 10]]),
        bySection: new Map([[ids.section, 4]]), activeByLabel: new Map([[ids.label, 2]]),
      },
    });
    expect(projectCounts(scoped, inbox.id)).toEqual({ activeCount: 7, completedCount: 3 });
    expect(projectSummary(scoped, inbox).activeCount).toBe(7);
    expect(sectionDto(scoped, product.sections.get(ids.section)!).taskCount).toBe(4);
    expect(labelDto(scoped, product.labels.get(ids.label)!).activeCount).toBe(2);
  });
});
