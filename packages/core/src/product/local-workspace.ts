import { Temporal } from "@js-temporal/polyfill";
import type { Locale, Preferences } from "../types";
import { deviceTimezone } from "../domain/timezones";
import { defaultPreferences, referenceDate } from "../domain/preferences";
import {
  agendaDate, childrenByParent, countComments, fullScope, groupKey, inboxName, isActive, sameGroup, type CompletedOccurrence,
  type Label, type OccurrenceReference, type Product, type Project, type Section, type Task, type TaskComment, type TaskGroup,
} from "../domain/product";
import { walkTaskTree } from "../domain/task-tree";
import type { FocusSession } from "../domain/focus";
import { applyChangeset, productChangeset, type ProductChangeset } from "./changeset";
import type {
  CommentTarget, CommentWrite, CommentContext, FocusContext, FocusWrite, HistoryView, MutationHistory, MutationScope,
  ProductCalendar, ProductProjection, ProductSummary, TaskView, TaskViewScope,
} from "./port";
import { notFound } from "./errors";
import { defaultsForView, storedProjectView } from "../validation/product";

export type Workspace = {
  preferences: Preferences;
  projects: Project[];
  sections: Section[];
  tasks: Task[];
  labels: Label[];
  taskLabels: [string, string[]][];
  occurrences: CompletedOccurrence[];
  comments: TaskComment[];
  focusSessions: FocusSession[];
  /**
   * Attachment count per task with attachments. The server reports it to replicas; the desktop keeps
   * it for the files of its own workspace. Never part of a backup.
   */
  attachmentCounts: [string, number][];
};

/** Empty workspace: only the Inbox. Without `locale`, the default language and time zone. The starter comes with the first access. */
export function newWorkspace(locale?: Locale): Workspace {
  const preferences = locale ? { ...defaultPreferences, locale, timezone: deviceTimezone() ?? defaultPreferences.timezone } : { ...defaultPreferences };
  return {
    preferences,
    projects: [{
      id: globalThis.crypto.randomUUID(), revision: 1, isInbox: true,
      data: {
        name: inboxName, description: "", color: null, icon: "hash", archived: false,
        view: { ...defaultsForView }, createdAt: Temporal.Now.instant().toString(),
      },
    }],
    sections: [], tasks: [], labels: [], taskLabels: [], occurrences: [], comments: [], focusSessions: [], attachmentCounts: [],
  };
}

function records<T extends { id: string }>(items: T[]) {
  return new Map(items.map((item) => [item.id, item]));
}

function projectRecords(projects: Project[]) {
  return records(projects.map((project) => {
    const { view } = project.data;
    return "showActivity" in view
      ? { ...project, data: { ...project.data, view: storedProjectView.parse(view) } }
      : project;
  }));
}

export function asProduct(workspace: Workspace, now = Temporal.Now.instant()): Product {
  const { timezone } = workspace.preferences;
  return {
    projects: projectRecords(workspace.projects), sections: records(workspace.sections),
    tasks: records(workspace.tasks), labels: records(workspace.labels), taskLabels: new Map(workspace.taskLabels),
    commentCounts: countComments(workspace.comments), attachmentCounts: new Map(workspace.attachmentCounts), ...fullScope, now, timezone, referenceDate: referenceDate(timezone, now),
  };
}

export function copyProduct(product: Product): Product {
  return {
    ...product,
    projects: new Map(product.projects), sections: new Map(product.sections), tasks: new Map(product.tasks),
    labels: new Map(product.labels), taskLabels: new Map(product.taskLabels),
  };
}

/** Raw JSON payload returned by `load-scope.sql`, turned into a partial `Product` with exact `Coverage`. */
export type SqliteScopePayload = {
  preferences: Preferences;
  projects: Project[];
  sections: Section[];
  tasks: Task[];
  labels: Label[];
  taskLabels: [string, string[]][];
  commentCounts: [string, number][];
  attachmentCounts: [string, number][];
  existing: string[];
  counts: {
    activeByProject: [string, number][];
    totalByProject: [string, number][];
    bySection: [string, number][];
    activeByLabel: [string, number][];
  };
  previousCompletion?: CompletedOccurrence | null;
};

/** Reconstructs a partial `Product` and its `Coverage` from the rows returned by `load-scope.sql`. */
export function buildScopedProduct(
  payload: SqliteScopePayload, scope: MutationScope, now = Temporal.Now.instant(),
): { product: Product; previousCompletion?: CompletedOccurrence } {
  const { timezone } = payload.preferences;
  const projects = projectRecords(payload.projects);
  const sections = records(payload.sections);
  const tasks = records(payload.tasks);
  const labels = records(payload.labels);
  const taskLabels = new Map(payload.taskLabels);
  const commentCounts = new Map(payload.commentCounts);
  const attachmentCounts = new Map(payload.attachmentCounts);
  const existing = new Set(payload.existing);
  const byParent = childrenByParent(payload.tasks);

  const coverage = {
    all: Boolean(scope.all),
    groups: new Set<string>(),
    children: new Set<string>(),
    subtrees: new Set<string>(),
    sections: new Set<string>(),
    sectionTasks: new Set<string>(),
    projectTasks: new Set<string>(),
    labelLinks: new Set<string>(),
    ids: new Set<string>(),
  };

  if (!scope.all) {
    const markGroup = (group: TaskGroup) => {
      coverage.groups.add(groupKey(group));
      if (group.parentId) coverage.children.add(group.parentId);
      for (const task of payload.tasks) {
        if (sameGroup(task, group)) coverage.children.add(task.id);
      }
    };

    for (const selector of scope.tasks ?? []) {
      if ("family" in selector) {
        coverage.children.add(selector.family);
        const task = tasks.get(selector.family);
        if (!task) continue;
        coverage.groups.add(groupKey({ projectId: task.projectId, sectionId: task.sectionId, parentId: task.id }));
        for (const child of byParent.get(task.id) ?? []) coverage.children.add(child.id);
      } else if ("groupOf" in selector) {
        const task = tasks.get(selector.groupOf);
        if (task) markGroup({ projectId: task.projectId, sectionId: task.sectionId, parentId: task.parentId });
      } else if ("parentGroupOf" in selector) {
        const task = tasks.get(selector.parentGroupOf);
        const parent = task?.parentId ? tasks.get(task.parentId) : undefined;
        if (parent) markGroup({ projectId: parent.projectId, sectionId: parent.sectionId, parentId: parent.parentId });
      } else if ("group" in selector) {
        markGroup(selector.group);
      } else if ("inboxRoot" in selector) {
        const inbox = payload.projects.find((project) => project.isInbox);
        if (inbox) markGroup({ projectId: inbox.id, sectionId: null, parentId: null });
      } else if ("sectionProjectRoot" in selector) {
        const section = sections.get(selector.sectionProjectRoot);
        if (section) markGroup({ projectId: section.projectId, sectionId: null, parentId: null });
      } else if ("subtree" in selector) {
        coverage.subtrees.add(selector.subtree);
        coverage.children.add(selector.subtree);
        const root = tasks.get(selector.subtree);
        if (!root) continue;
        coverage.groups.add(groupKey({ projectId: root.projectId, sectionId: root.sectionId, parentId: root.id }));
        for (const { task: child } of walkTaskTree(byParent.get(root.id) ?? [], (item) => byParent.get(item.id) ?? [])) {
          coverage.children.add(child.id);
          coverage.groups.add(groupKey({ projectId: child.projectId, sectionId: child.sectionId, parentId: child.id }));
        }
      } else if ("ancestors" in selector) {
        let current = tasks.get(selector.ancestors);
        const seen = new Set<string>();
        while (current?.parentId && !seen.has(current.parentId)) {
          seen.add(current.parentId);
          const parent = tasks.get(current.parentId);
          if (!parent) break;
          coverage.children.add(parent.id);
          current = parent;
        }
      } else if ("section" in selector) {
        coverage.sectionTasks.add(selector.section);
        const section = sections.get(selector.section);
        if (section) coverage.groups.add(groupKey({ projectId: section.projectId, sectionId: section.id, parentId: null }));
      } else if ("project" in selector) {
        coverage.projectTasks.add(selector.project);
      }
    }

    for (const projectId of scope.sectionsOf ?? []) coverage.sections.add(projectId);
    for (const sectionId of scope.sectionsOfSection ?? []) {
      const section = sections.get(sectionId);
      if (section) coverage.sections.add(section.projectId);
    }
    for (const labelId of scope.labelLinks ?? []) coverage.labelLinks.add(labelId);
    for (const { id } of scope.ids ?? []) coverage.ids.add(id);
  }

  return {
    product: {
      projects, sections, tasks, labels, taskLabels, commentCounts, attachmentCounts, coverage, existing,
      counts: {
        activeByProject: new Map(payload.counts.activeByProject),
        totalByProject: new Map(payload.counts.totalByProject),
        bySection: new Map(payload.counts.bySection),
        activeByLabel: new Map(payload.counts.activeByLabel),
      },
      now, timezone, referenceDate: referenceDate(timezone, now),
    },
    previousCompletion: payload.previousCompletion ?? undefined,
  };
}

/** Loads only the records declared by `scope`, with `coverage.all = false` so missing sets raise `ScopeMiss`. */
export function loadScopedProduct(workspace: Workspace, scope: MutationScope, now = Temporal.Now.instant()): Product {
  if (scope.all) return asProduct(workspace, now);
  const { timezone } = workspace.preferences;
  const allProjects = projectRecords(workspace.projects);
  const allLabels = records(workspace.labels);
  const allSections = records(workspace.sections);
  const allTasks = records(workspace.tasks);
  const allTaskLabels = new Map(workspace.taskLabels);
  const byParent = childrenByParent(workspace.tasks);

  const tasks = new Map<string, Task>();
  const sections = new Map<string, Section>();
  const taskLabels = new Map<string, string[]>();
  const commentCounts = new Map<string, number>();
  const attachmentCounts = new Map<string, number>();
  const existing = new Set<string>();
  const coverage = {
    all: false,
    groups: new Set<string>(),
    children: new Set<string>(),
    subtrees: new Set<string>(),
    sections: new Set<string>(),
    sectionTasks: new Set<string>(),
    projectTasks: new Set<string>(),
    labelLinks: new Set<string>(),
    ids: new Set<string>(),
  };
  const counts = {
    activeByProject: new Map<string, number>(),
    totalByProject: new Map<string, number>(),
    bySection: new Map<string, number>(),
    activeByLabel: new Map<string, number>(),
  };

  const addTask = (task: Task) => { tasks.set(task.id, task); };
  const addChildrenOf = (id: string) => {
    coverage.children.add(id);
    for (const child of byParent.get(id) ?? []) addTask(child);
  };
  const addGroup = (group: TaskGroup) => {
    coverage.groups.add(groupKey(group));
    if (group.parentId) coverage.children.add(group.parentId);
    for (const task of workspace.tasks) {
      if (!sameGroup(task, group)) continue;
      addTask(task);
      addChildrenOf(task.id);
    }
  };

  for (const selector of scope.tasks ?? []) {
    if ("task" in selector) {
      const task = allTasks.get(selector.task);
      if (task) addTask(task);
    } else if ("family" in selector) {
      coverage.children.add(selector.family);
      const task = allTasks.get(selector.family);
      if (!task) continue;
      addTask(task);
      coverage.groups.add(groupKey({ projectId: task.projectId, sectionId: task.sectionId, parentId: task.id }));
      if (task.parentId) {
        const parent = allTasks.get(task.parentId);
        if (parent) {
          addTask(parent);
          if (parent.parentId) {
            const grandparent = allTasks.get(parent.parentId);
            if (grandparent) addTask(grandparent);
          }
        }
      }
      for (const child of byParent.get(task.id) ?? []) {
        addTask(child);
        addChildrenOf(child.id);
      }
    } else if ("groupOf" in selector) {
      const task = allTasks.get(selector.groupOf);
      if (task) addGroup({ projectId: task.projectId, sectionId: task.sectionId, parentId: task.parentId });
    } else if ("parentGroupOf" in selector) {
      const task = allTasks.get(selector.parentGroupOf);
      const parent = task?.parentId ? allTasks.get(task.parentId) : undefined;
      if (parent) addGroup({ projectId: parent.projectId, sectionId: parent.sectionId, parentId: parent.parentId });
    } else if ("group" in selector) {
      addGroup(selector.group);
    } else if ("inboxRoot" in selector) {
      const inbox = workspace.projects.find((project) => project.isInbox);
      if (inbox) addGroup({ projectId: inbox.id, sectionId: null, parentId: null });
    } else if ("sectionProjectRoot" in selector) {
      const section = allSections.get(selector.sectionProjectRoot);
      if (section) addGroup({ projectId: section.projectId, sectionId: null, parentId: null });
    } else if ("subtree" in selector) {
      coverage.subtrees.add(selector.subtree);
      coverage.children.add(selector.subtree);
      const root = allTasks.get(selector.subtree);
      if (!root) continue;
      addTask(root);
      coverage.groups.add(groupKey({ projectId: root.projectId, sectionId: root.sectionId, parentId: root.id }));
      for (const { task: child } of walkTaskTree(byParent.get(root.id) ?? [], (item) => byParent.get(item.id) ?? [])) {
        addTask(child);
        coverage.children.add(child.id);
        coverage.groups.add(groupKey({ projectId: child.projectId, sectionId: child.sectionId, parentId: child.id }));
      }
    } else if ("ancestors" in selector) {
      let current = allTasks.get(selector.ancestors);
      const seen = new Set<string>();
      while (current?.parentId && !seen.has(current.parentId)) {
        seen.add(current.parentId);
        const parent = allTasks.get(current.parentId);
        if (!parent) break;
        addTask(parent);
        addChildrenOf(parent.id);
        current = parent;
      }
    } else if ("section" in selector) {
      coverage.sectionTasks.add(selector.section);
      const section = allSections.get(selector.section);
      if (section) coverage.groups.add(groupKey({ projectId: section.projectId, sectionId: section.id, parentId: null }));
      for (const task of workspace.tasks) {
        if (task.sectionId === selector.section) addTask(task);
      }
    } else if ("project" in selector) {
      coverage.projectTasks.add(selector.project);
      for (const task of workspace.tasks) {
        if (task.projectId === selector.project) addTask(task);
      }
    }
  }

  for (const projectId of scope.sectionsOf ?? []) {
    coverage.sections.add(projectId);
    for (const section of workspace.sections) if (section.projectId === projectId) sections.set(section.id, section);
  }
  for (const sectionId of scope.sectionsOfSection ?? []) {
    const section = allSections.get(sectionId);
    if (!section) continue;
    coverage.sections.add(section.projectId);
    for (const other of workspace.sections) if (other.projectId === section.projectId) sections.set(other.id, other);
  }
  for (const sectionId of scope.sections ?? []) {
    const section = allSections.get(sectionId);
    if (section) sections.set(section.id, section);
  }
  for (const task of tasks.values()) {
    if (!task.sectionId) continue;
    const section = allSections.get(task.sectionId);
    if (section) sections.set(section.id, section);
  }

  for (const taskId of tasks.keys()) {
    const ids = allTaskLabels.get(taskId);
    if (ids) taskLabels.set(taskId, ids);
  }
  for (const labelId of scope.labelLinks ?? []) {
    coverage.labelLinks.add(labelId);
    for (const [taskId, ids] of allTaskLabels) {
      if (ids.includes(labelId)) taskLabels.set(taskId, ids);
    }
  }

  for (const comment of workspace.comments) {
    if (tasks.has(comment.taskId)) commentCounts.set(comment.taskId, (commentCounts.get(comment.taskId) ?? 0) + 1);
  }
  for (const [taskId, total] of workspace.attachmentCounts) {
    if (tasks.has(taskId)) attachmentCounts.set(taskId, total);
  }

  const collections = { tasks: allTasks, projects: allProjects, sections: allSections, labels: allLabels };
  for (const { collection, id } of scope.ids ?? []) {
    coverage.ids.add(id);
    if (collections[collection].has(id)) existing.add(id);
  }

  for (const id of scope.counts?.activeByProject ?? []) {
    counts.activeByProject.set(id, workspace.tasks.filter((task) => task.projectId === id && isActive(task)).length);
  }
  for (const id of scope.counts?.totalByProject ?? []) {
    counts.totalByProject.set(id, workspace.tasks.filter((task) => task.projectId === id).length);
  }
  for (const id of scope.counts?.bySection ?? []) {
    counts.bySection.set(id, workspace.tasks.filter((task) => task.sectionId === id).length);
  }
  for (const id of scope.counts?.activeByLabel ?? []) {
    counts.activeByLabel.set(id, workspace.tasks.filter((task) =>
      allTaskLabels.get(task.id)?.includes(id) && isActive(task) && allProjects.get(task.projectId)?.data.archived === false,
    ).length);
  }

  return {
    projects: allProjects, sections, tasks, labels: allLabels, taskLabels, commentCounts, attachmentCounts,
    coverage, counts, existing, now, timezone, referenceDate: referenceDate(timezone, now),
  };
}

export type ProductAccess = {
  workspace: Workspace;
  revision: number;
  authoredAt?: string;
  amends?: string;
  /** Loads only `MutationScope` with `coverage.all = false` to verify every command's declared scope. */
  strict?: boolean;
  changeset?: ProductChangeset;
  allocateId: (slot: number) => string;
};

/** The next revision counts from `original`, so stepping it back keeps the current one. */
export function holdRevision<T extends { revision: number }>(records: Map<string, T>, id: string) {
  const record = records.get(id);
  if (record) records.set(id, { ...record, revision: record.revision - 1 });
}

function occurrenceMatches(record: OccurrenceReference, reference: OccurrenceReference) {
  return record.taskId === reference.taskId && record.occurrenceId === reference.occurrenceId;
}

// Shared callbacks use copy-on-write on the record maps. Publish a workspace
// only after the whole callback (including its invariant checks) succeeds.
export async function mutateProduct<T>(
  access: ProductAccess,
  scope: MutationScope,
  apply: (draft: Product, original: Product, history: MutationHistory, revision: number) => T,
  options: { removeOccurrence?: OccurrenceReference } = {},
): Promise<T> {
  const workspace = access.workspace;
  const now = access.authoredAt ? Temporal.Instant.from(access.authoredAt) : Temporal.Now.instant();
  const original = access.strict ? loadScopedProduct(workspace, scope, now) : asProduct(workspace, now);
  const draft = copyProduct(original);
  if (access.amends) {
    holdRevision(original.projects, access.amends);
    holdRevision(original.sections, access.amends);
    holdRevision(original.tasks, access.amends);
    holdRevision(original.labels, access.amends);
  }
  const occurrence = scope.occurrence;
  const previousCompletion = occurrence
    ? workspace.occurrences.find((record) => occurrenceMatches(record, occurrence)) : undefined;
  const history: MutationHistory = { recorded: previousCompletion !== undefined, previousCompletion };
  const value = apply(draft, original, history, access.revision);
  const changes = productChangeset(original, draft, history, options);
  access.changeset = changes;
  access.workspace = applyChangeset(workspace, changes);
  return value;
}

export async function readComments(access: ProductAccess, taskId: string) {
  if (!access.workspace.tasks.some((task) => task.id === taskId)) throw notFound();
  return access.workspace.comments.filter((comment) => comment.taskId === taskId);
}

export async function mutateComments<T>(
  access: ProductAccess, target: CommentTarget, apply: (context: CommentContext) => CommentWrite<T>,
): Promise<T> {
  const workspace = access.workspace;
  const comments = workspace.comments;
  const comment = "commentId" in target ? comments.find(({ id }) => id === target.commentId) : undefined;
  const taskId = "taskId" in target ? target.taskId : comment?.taskId;
  const task = workspace.tasks.find(({ id }) => id === taskId);
  const project = task && workspace.projects.find(({ id }) => id === task.projectId);
  if (!task || !project) throw notFound();
  const now = access.authoredAt ? Temporal.Instant.from(access.authoredAt) : Temporal.Now.instant();
  const { value, upsert, remove } = apply({
    task, project, comment, now: now.toString(), count: comments.filter((item) => item.taskId === task.id).length,
  });
  // Replaying a creation the server already confirmed keeps the confirmed comment.
  const replayed = upsert?.revision === 1 && comments.some(({ id }) => id === upsert.id);
  if ((upsert && !replayed) || remove) {
    const replaced = comments.filter(({ id }) => id !== upsert?.id && id !== remove?.id);
    access.workspace = { ...workspace, comments: upsert ? [...replaced, upsert] : replaced };
  }
  return value;
}

export async function readFocusSessions(access: ProductAccess) {
  return access.workspace.focusSessions;
}

export async function mutateFocus<T>(
  access: ProductAccess, sessionId: string | null, apply: (context: FocusContext) => FocusWrite<T>,
): Promise<T> {
  const workspace = access.workspace;
  const sessions = workspace.focusSessions;
  const session = sessionId === null ? undefined : sessions.find(({ id }) => id === sessionId);
  if (sessionId !== null && !session) throw notFound();
  const now = access.authoredAt ? Temporal.Instant.from(access.authoredAt) : Temporal.Now.instant();
  const active = sessions.filter((item) => item.data.endedAt === null && item.id !== sessionId);
  const { value, upsert = [], remove } = apply({ session, active, now: now.toString() });
  // Replaying a start the server already confirmed keeps the confirmed session.
  const written = upsert.filter((item) => !(item.revision === 1 && sessions.some(({ id }) => id === item.id)));
  if (written.length < upsert.length) return value;
  if (written.length || remove) {
    const changed = new Map(written.map((item) => [item.id, item]));
    const focusSessions = sessions.filter(({ id }) => id !== remove?.id && !changed.has(id));
    access.workspace = { ...workspace, focusSessions: [...focusSessions, ...changed.values()] };
  }
  return value;
}

export async function readTaskDetail(access: ProductAccess, id: string) {
  const product = asProduct(access.workspace);
  const task = product.tasks.get(id);
  if (!task) throw notFound();
  return { product, task };
}

export async function readProjectView(access: ProductAccess, id: string) {
  const product = asProduct(access.workspace);
  const project = product.projects.get(id);
  if (!project) throw notFound();
  return { product, project };
}

function increment(counts: Map<string, number>, id: string) {
  counts.set(id, (counts.get(id) ?? 0) + 1);
}

export type SqliteSummaryPayload = {
  timezone: string;
  projects: Project[];
  labels: Label[];
  projectCounts: [string, number][];
  labelCounts: [string, number][];
  todayBuckets: [number, number, number];
};

export function summaryDateWindow(now = Temporal.Now.instant()): [string, string, string] {
  const utc = now.toZonedDateTimeISO("UTC").toPlainDate();
  return [utc.subtract({ days: 1 }).toString(), utc.toString(), utc.add({ days: 1 }).toString()];
}

export function buildSqliteSummary(
  payload: SqliteSummaryPayload,
  dates: [string, string, string],
  now = Temporal.Now.instant(),
): { summary: ProductSummary; calendar: ProductCalendar } {
  const ref = referenceDate(payload.timezone, now);
  const [base, today, tomorrow] = payload.todayBuckets;
  const todayCount = ref <= dates[0] ? base : ref === dates[1] ? base + today : base + today + tomorrow;
  return {
    summary: {
      projects: projectRecords(payload.projects),
      labels: new Map(payload.labels.map((l) => [l.id, l])),
      projectCounts: new Map(payload.projectCounts),
      labelCounts: new Map(payload.labelCounts),
      todayCount,
    },
    calendar: { referenceDate: ref, timezone: payload.timezone },
  };
}

export async function readProductSummary<T>(
  access: ProductAccess, projection: ProductProjection, select: (summary: ProductSummary, calendar: ProductCalendar | undefined) => T,
) {
  const product = asProduct(access.workspace);
  const { projects, labels, referenceDate, timezone } = product;
  const summary: ProductSummary = { projects, labels, projectCounts: new Map(), labelCounts: new Map(), todayCount: 0 };
  for (const task of product.tasks.values()) {
    if (!isActive(task) || projects.get(task.projectId)?.data.archived !== false) continue;
    increment(summary.projectCounts, task.projectId);
    const due = agendaDate(task.data);
    if (due && due <= referenceDate) summary.todayCount++;
    for (const id of product.taskLabels.get(task.id) ?? []) increment(summary.labelCounts, id);
  }
  return select(summary, projection === "navigation" ? { referenceDate, timezone } : undefined);
}

export type SqliteTaskViewSpec =
  | { mode: "today"; maxDue: string; includeCompleted: 0 | 1; minCompleted: string; checkProjectId: string | null; checkLabelId: string | null }
  | { mode: "upcoming"; minDue: string; maxDue: string; checkProjectId: string | null; checkLabelId: string | null }
  | { mode: "label"; labelId: string; after: string | null; limit: number; checkProjectId: string | null; checkLabelId: string | null }
  | { mode: "taskIds"; ids: string[]; checkProjectId: string | null; checkLabelId: string | null }
  | { mode: "projectIds"; ids: string[]; doneIds: string[]; checkProjectId: string | null; checkLabelId: string | null }
  | { mode: "postponed"; checkProjectId: string | null; checkLabelId: string | null }
  | { mode: "empty"; checkProjectId: string | null; checkLabelId: string | null };

export type SqliteTaskViewPayload = {
  timezone: string;
  projectExists: number;
  labelExists: number;
  candidateIds: string[];
  tasks: Task[];
  projects: Project[];
  sections: Section[];
  taskLabels: [string, string[]][];
  labels: Label[];
  attachmentCounts: [string, number][];
};

export function taskViewSpec(scope: TaskViewScope, now = Temporal.Now.instant()): SqliteTaskViewSpec {
  const checkProjectId = scope.projectId ?? null;
  const checkLabelId = scope.labelId ?? null;
  if (scope.skipTasks) return { mode: "empty", checkProjectId, checkLabelId };
  const utc = now.toZonedDateTimeISO("UTC").toPlainDate();
  if (scope.operation === "today") {
    return {
      mode: "today",
      maxDue: utc.add({ days: 1 }).toString(),
      includeCompleted: scope.includeCompleted ? 1 : 0,
      minCompleted: `${utc.subtract({ days: 2 }).toString()}T00:00:00.000Z`,
      checkProjectId, checkLabelId,
    };
  }
  if (scope.operation === "upcoming") {
    let minDue = utc.toString();
    let maxDue = utc.add({ days: 8 }).toString();
    if (scope.start) {
      try {
        const first = Temporal.PlainDate.from(scope.start);
        minDue = scope.start;
        maxDue = first.year >= 9999 && first.month === 12 && first.day > 25 ? "9999-12-31" : first.add({ days: 6 }).toString();
      } catch {
        return { mode: "empty", checkProjectId, checkLabelId };
      }
    }
    return { mode: "upcoming", minDue, maxDue, checkProjectId, checkLabelId };
  }
  if (scope.operation === "label") {
    return {
      mode: "label",
      labelId: scope.labelId,
      after: scope.page.after() ?? null,
      limit: scope.page.limit,
      checkProjectId, checkLabelId,
    };
  }
  if (scope.postponedOnly) return { mode: "postponed", checkProjectId, checkLabelId };
  if (scope.taskIds) return { mode: "taskIds", ids: scope.taskIds, checkProjectId, checkLabelId };
  if (scope.projectIds) return { mode: "projectIds", ids: scope.projectIds, doneIds: scope.doneIds ?? [], checkProjectId, checkLabelId };
  return { mode: "empty", checkProjectId, checkLabelId };
}

export function buildSqliteTaskView(
  payload: SqliteTaskViewPayload,
  scope: TaskViewScope,
  now = Temporal.Now.instant(),
): TaskView {
  if (!payload.projectExists || !payload.labelExists) throw notFound();
  const ref = referenceDate(payload.timezone, now);
  const allTasks = records(payload.tasks);
  const candidateList = payload.candidateIds
    .flatMap((id) => allTasks.get(id) ?? []);
  if (scope.operation === "label") candidateList.sort((a, b) => a.id.localeCompare(b.id));
  const product: Product = {
    referenceDate: ref,
    timezone: payload.timezone,
    now,
    projects: projectRecords(payload.projects),
    sections: records(payload.sections),
    tasks: allTasks,
    labels: records(payload.labels),
    taskLabels: new Map(payload.taskLabels),
    commentCounts: new Map(),
    attachmentCounts: new Map(payload.attachmentCounts),
    ...fullScope,
  };
  return {
    referenceDate: ref,
    timezone: payload.timezone,
    candidates: records(candidateList),
    contextFor: async () => product,
  };
}

export async function readTaskView<T>(access: ProductAccess, scope: TaskViewScope, run: (view: TaskView) => Promise<T>) {
  const product = asProduct(access.workspace);
  if (scope.projectId && !product.projects.has(scope.projectId)) throw notFound();
  if (scope.labelId && !product.labels.has(scope.labelId)) throw notFound();
  const page = scope.operation === "label" ? scope.page : undefined;
  const after = page?.after();
  const candidates = [...product.tasks.values()].filter((task) =>
    !scope.skipTasks && product.projects.get(task.projectId)?.data.archived === false
    && (!scope.projectId || task.projectId === scope.projectId)
    && (!scope.labelId || product.taskLabels.get(task.id)?.includes(scope.labelId))
    && (!page || (isActive(task) && (!after || task.id > after))),
  );
  const selected = page
    ? candidates.sort((left, right) => left.id.localeCompare(right.id)).slice(0, page.limit) : candidates;
  return run({
    referenceDate: product.referenceDate, timezone: product.timezone,
    candidates: records(selected), contextFor: async () => product,
  });
}

export type SqliteHistoryPayload = {
  timezone: string;
  taskExists: number;
  projects: Project[];
  tasks: Task[];
  occurrences: CompletedOccurrence[];
};

export function buildSqliteHistory(
  payload: SqliteHistoryPayload,
  now = Temporal.Now.instant(),
): HistoryView {
  if (!payload.taskExists) throw notFound();
  return {
    timezone: payload.timezone,
    referenceDate: referenceDate(payload.timezone, now),
    projects: projectRecords(payload.projects),
    tasks: records(payload.tasks),
    occurrences: payload.occurrences,
  };
}

export type SqliteSearchSpec = {
  projectId: string | null;
  labelId: string | null;
  priority: number | null;
  includeCompleted: 0 | 1;
  dateKind: "today" | "overdue" | "none" | "range" | null;
  dateFrom: string | null;
  dateTo: string | null;
  today: string;
  hasText: 0 | 1;
  afterCompleted: 0 | 1 | null;
  afterId: string | null;
  limit: number;
};

export type SqliteSearchPayload = {
  projectExists: number;
  labelExists: number;
  rows: [id: string, title: string, description: string, completed: number][];
};

export async function readHistory({ workspace }: ProductAccess, taskId?: string): Promise<HistoryView> {
  const { projects, tasks, timezone, referenceDate } = asProduct(workspace);
  if (!taskId) return { projects, tasks, timezone, referenceDate, occurrences: workspace.occurrences };
  const task = tasks.get(taskId);
  if (!task) throw notFound();
  return {
    projects, timezone, referenceDate, tasks: new Map([[taskId, task]]),
    occurrences: workspace.occurrences.filter((record) => record.taskId === taskId),
  };
}
