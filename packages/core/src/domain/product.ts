import { Temporal } from "@js-temporal/polyfill";
import type {
  CompletedOccurrencePayload, LabelPayload, ProjectPayload, SectionPayload, TaskCommentPayload, TaskPayload,
} from "../validation/product";
import { walkTaskTree } from "./task-tree";

// Nome gravado no projeto da Entrada (dados e importação); a interface mostra “Entrada”.
export const inboxName = "Caixa de entrada";

type RecordData<T> = { id: string; revision: number; data: T };
export type Project = RecordData<ProjectPayload> & { isInbox: boolean };
export type Section = RecordData<SectionPayload> & { projectId: string };
export type Label = RecordData<LabelPayload>;
export type TaskGroup = { projectId: string; sectionId: string | null; parentId: string | null };
export type Task = RecordData<TaskPayload> & TaskGroup & { occurrenceId: string | null };

export type OccurrenceReference = { taskId: string; occurrenceId: string };
export type CompletedOccurrence = OccurrenceReference & { data: CompletedOccurrencePayload };
/** Comments live beside the product records: task deletion removes them, and only their count joins task reads. */
export type TaskComment = RecordData<TaskCommentPayload> & { taskId: string };

/**
 * Sets loaded in full. Projects, labels and preferences are always whole; tasks, sections and task
 * labels may be partial. Helpers that walk one of these sets check it first and raise `ScopeMiss`.
 */
export type Coverage = {
  /** Every record is loaded, as in the adapters that still read the whole account. */
  all: boolean;
  /** Task groups with every member, keyed by `groupKey`. */
  groups: ReadonlySet<string>;
  /** Tasks with every direct child loaded. */
  children: ReadonlySet<string>;
  /** Tasks with every descendant loaded. */
  subtrees: ReadonlySet<string>;
  /** Projects with every section loaded. */
  sections: ReadonlySet<string>;
  /** Sections with every task loaded, at any depth. */
  sectionTasks: ReadonlySet<string>;
  /** Projects with every task loaded, at any depth and in any section. */
  projectTasks: ReadonlySet<string>;
  /** Labels with every task link loaded. */
  labelLinks: ReadonlySet<string>;
  /** Generated IDs checked against stored records. The ones found are in `existing`. */
  ids: ReadonlySet<string>;
};

/** Counts computed by the storage without loading the tasks. A missing entry means the count was not read. */
export type ProductCounts = {
  activeByProject: ReadonlyMap<string, number>;
  totalByProject: ReadonlyMap<string, number>;
  /** Tasks of the section at any depth, completed or not. */
  bySection: ReadonlyMap<string, number>;
  /** Active tasks with the label in active projects. */
  activeByLabel: ReadonlyMap<string, number>;
};

export type Product = {
  projects: Map<string, Project>;
  sections: Map<string, Section>;
  tasks: Map<string, Task>;
  labels: Map<string, Label>;
  taskLabels: Map<string, string[]>;
  /** Comment count per task. Readers that never build a task detail may leave it empty. */
  commentCounts: ReadonlyMap<string, number>;
  /** Attachment count per task, under the same rule as `commentCounts`. A missing entry means none. */
  attachmentCounts: ReadonlyMap<string, number>;
  coverage: Coverage;
  counts: ProductCounts;
  /** Checked IDs (see `Coverage.ids`) that belong to a stored record outside the loaded maps. */
  existing: ReadonlySet<string>;
  referenceDate: string;
  timezone: string;
  now: Temporal.Instant;
};

const none = new Set<string>();
const noCounts = new Map<string, number>();

/** Scope fields of a product read in full: helpers walk the maps and compute the counts from them. */
export const fullScope: Pick<Product, "coverage" | "counts" | "existing"> = {
  coverage: {
    all: true, groups: none, children: none, subtrees: none, sections: none, sectionTasks: none, projectTasks: none, labelLinks: none, ids: none,
  },
  counts: { activeByProject: noCounts, totalByProject: noCounts, bySection: noCounts, activeByLabel: noCounts },
  existing: none,
};

/** A command read a set it did not declare. This is a programming error, never a client error. */
export class ScopeMiss extends Error {
  constructor(set: string, key: string) {
    super(`Conjunto fora do escopo carregado: ${set} ${key}.`);
    this.name = "ScopeMiss";
  }
}

export function requireCoverage(product: Pick<Product, "coverage">, set: Exclude<keyof Coverage, "all">, key: string) {
  if (!product.coverage.all && !product.coverage[set].has(key)) throw new ScopeMiss(set, key);
}

/** A count from `counts`, or computed from the maps when everything is loaded. */
export function scopedCount(
  product: Pick<Product, "coverage">, counts: ReadonlyMap<string, number>, name: string, id: string, compute: () => number,
) {
  const known = counts.get(id);
  if (known !== undefined) return known;
  if (!product.coverage.all) throw new ScopeMiss(name, id);
  return compute();
}

/** Whether `id` is taken in `records`. Partial products must have checked the ID beforehand. */
export function recordExists(product: Pick<Product, "coverage" | "existing">, records: ReadonlyMap<string, unknown>, id: string) {
  if (records.has(id) || product.existing.has(id)) return true;
  requireCoverage(product, "ids", id);
  return false;
}

export function countComments(comments: Iterable<Pick<TaskComment, "taskId">>) {
  const counts = new Map<string, number>();
  for (const { taskId } of comments) counts.set(taskId, (counts.get(taskId) ?? 0) + 1);
  return counts;
}

export function compareComments(a: TaskComment, b: TaskComment) {
  return Temporal.Instant.compare(a.data.createdAt, b.data.createdAt) || a.id.localeCompare(b.id);
}

export function byPosition<T extends { id: string; data: { position: number } }>(a: T, b: T) {
  return a.data.position - b.data.position || a.id.localeCompare(b.id);
}

/** Manual order of projects and labels: positioned records first, then those never moved. */
function byManualPosition(a: { data: { position?: number } }, b: { data: { position?: number } }) {
  const left = a.data.position;
  const right = b.data.position;
  if (left === undefined || right === undefined) return Number(left === undefined) - Number(right === undefined);
  return left - right;
}

export function compareProjects(a: Project, b: Project) {
  return byManualPosition(a, b) || Temporal.Instant.compare(a.data.createdAt, b.data.createdAt) || a.id.localeCompare(b.id);
}

/**
 * Parent shown for a project. A missing parent, the Inbox, a parent with another archive state or a
 * cycle (possible after merging edits from two devices) leaves the project at the top level.
 */
export function projectParentId(projects: ReadonlyMap<string, Project>, project: Project): string | null {
  const seen = new Set([project.id]);
  let current = project;
  let parentId: string | null = null;
  for (;;) {
    const parent = current.data.parentId ? projects.get(current.data.parentId) : undefined;
    if (!parent || parent.isInbox || parent.data.archived !== current.data.archived) return parentId ?? null;
    if (seen.has(parent.id)) return null;
    parentId ??= parent.id;
    seen.add(parent.id);
    current = parent;
  }
}

/** Projects in tree order: each parent followed by its children, siblings in manual order. */
export function projectTreeOrder(projects: ReadonlyMap<string, Project>, selected: Project[]) {
  const children = new Map<string | null, Project[]>();
  for (const project of [...selected].sort(compareProjects)) {
    const parentId = projectParentId(projects, project);
    children.set(parentId, [...children.get(parentId) ?? [], project]);
  }
  const ordered: Project[] = [];
  const visit = (parentId: string | null) => {
    for (const project of children.get(parentId) ?? []) {
      ordered.push(project);
      visit(project.id);
    }
  };
  visit(null);
  return ordered;
}

/** True when `candidateId` is `project` itself or one of its descendants. */
export function isProjectInSubtree(projects: ReadonlyMap<string, Project>, project: Project, candidateId: string) {
  let current = projects.get(candidateId);
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    if (current.id === project.id) return true;
    seen.add(current.id);
    const parentId = projectParentId(projects, current);
    current = parentId ? projects.get(parentId) : undefined;
  }
  return false;
}

export function compareLabels(a: Label, b: Label) {
  return byManualPosition(a, b) || a.data.name.localeCompare(b.data.name, "pt-BR") || a.id.localeCompare(b.id);
}

export const isActive = (task: Task) => task.data.completedAt === null;
/**
 * Day a task shows up in Today and Upcoming: the earlier of the planned date and the deadline, so a
 * deadline brings forward a later plan and lists a task that has no date.
 */
export function agendaDate({ dueDate, deadline }: { dueDate: string | null; deadline: string | null }) {
  if (dueDate === null) return deadline;
  return deadline !== null && deadline < dueDate ? deadline : dueDate;
}
export const isOverdue = (task: Task, today: string) => {
  const date = agendaDate(task.data);
  return isActive(task) && date !== null && date < today;
};

export function sameGroup(left: TaskGroup, right: TaskGroup) {
  return left.projectId === right.projectId && left.sectionId === right.sectionId && left.parentId === right.parentId;
}

export function childrenByParent(tasks: Iterable<Task>) {
  const children = new Map<string, Task[]>();
  for (const task of tasks) {
    if (!task.parentId) continue;
    const siblings = children.get(task.parentId);
    if (siblings) siblings.push(task);
    else children.set(task.parentId, [task]);
  }
  for (const siblings of children.values()) siblings.sort(byPosition);
  return children;
}

export function groupKey({ projectId, sectionId, parentId }: TaskGroup) {
  return JSON.stringify([projectId, sectionId, parentId]);
}

export function childrenOf(product: Product, id: string) {
  requireCoverage(product, "children", id);
  return [...product.tasks.values()].filter((task) => task.parentId === id).sort(byPosition);
}

export function taskDescendants(product: Product, id: string) {
  requireCoverage(product, "subtrees", id);
  const children = childrenByParent(product.tasks.values());
  return walkTaskTree(children.get(id) ?? [], (task) => children.get(task.id) ?? []);
}

export function groupTasks(product: Product, group: TaskGroup) {
  requireCoverage(product, "groups", groupKey(group));
  return [...product.tasks.values()].filter((task) => sameGroup(task, group)).sort(byPosition);
}

export function orderedSections(product: Product, projectId: string) {
  requireCoverage(product, "sections", projectId);
  return [...product.sections.values()].filter((section) => section.projectId === projectId).sort(byPosition);
}

export function orderedRoots(roots: Task[], mode: ProjectPayload["view"]["sortMode"]) {
  return [...roots].sort((a, b) => {
    if (mode === "priority") return a.data.priority - b.data.priority || byPosition(a, b);
    if (mode === "date") {
      const dateOrder = Number(a.data.dueDate === null) - Number(b.data.dueDate === null)
        || (a.data.dueDate ?? "").localeCompare(b.data.dueDate ?? "");
      const timeOrder = (a.data.dueTime ?? "24:00").localeCompare(b.data.dueTime ?? "24:00");
      return dateOrder || timeOrder || byPosition(a, b);
    }
    return byPosition(a, b);
  });
}

export function normalizeLabelName(name: string) {
  return name.trim().normalize("NFC").toLowerCase().normalize("NFC");
}
