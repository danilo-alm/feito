import { endFocusSession } from "../domain/focus";
import {
  compareProjects, normalizeLabelName, projectParentId, type Label, type Project, type Section, type Task,
} from "../domain/product";
import type { PortableDocument } from "./document";
import { remapForImport } from "./remap";

/** What a merge needs from the open space: the Inbox, the labels and the first free position of each list. */
export type MergeTarget = {
  inboxId: string;
  labels: Pick<Label, "id" | "data">[];
  next: { label: number; inboxSection: number; inboxTask: number };
  /** First free position among the top-level projects, active and archived. */
  roots: { active: number; archived: number };
  /** Current top-level projects that receive the position they already show, so the backup comes after them. */
  numbered: Project[];
};

const after = (positions: (number | undefined)[]) =>
  positions.reduce<number>((next, position) => position === undefined ? next : Math.max(next, position + 1), 0);

/** Top-level projects of each list in the order shown, as a project move numbers them. */
function rootLists(projects: Project[]) {
  const byId = new Map(projects.map((project) => [project.id, project]));
  const roots = projects.filter((project) => !project.isInbox && projectParentId(byId, project) === null).sort(compareProjects);
  return { active: roots.filter(({ data }) => !data.archived), archived: roots.filter(({ data }) => data.archived) };
}

export function mergeTarget(
  inboxId: string, projects: Project[], labels: Pick<Label, "id" | "data">[],
  inboxSections: Pick<Section, "data">[], inboxRootTasks: Pick<Task, "data">[],
): MergeTarget {
  const lists = rootLists(projects);
  // Projects never moved have no position and sort after the numbered ones; numbering keeps the order on screen.
  const numbered = [...lists.active, ...lists.archived].flatMap((project) => {
    const list = project.data.archived ? lists.archived : lists.active;
    const position = list.indexOf(project);
    return project.data.position === position ? []
      : [{ ...project, revision: project.revision + 1, data: { ...project.data, position } }];
  });
  return {
    inboxId, labels, numbered,
    roots: { active: lists.active.length, archived: lists.archived.length },
    next: {
      label: after(labels.map(({ data }) => data.position)),
      inboxSection: after(inboxSections.map(({ data }) => data.position)),
      inboxTask: after(inboxRootTasks.map(({ data }) => data.position)),
    },
  };
}

/** Backup labels whose name is already in the space. */
export function matchingLabels(document: PortableDocument, labels: Pick<Label, "data">[]) {
  const names = new Set(labels.map(({ data }) => normalizeLabelName(data.name)));
  return document.labels.filter((label) => names.has(normalizeLabelName(label.name))).length;
}

/**
 * Records that add a backup to a space without changing what is there. Projects come after the current ones,
 * the backup Inbox joins the end of the Inbox, labels with the same name become one and focus sessions arrive ended.
 */
export function mergeForImport(document: PortableDocument, target: MergeTarget, allocateId: () => string, now: string) {
  const { inboxId, next } = target;
  const data = remapForImport(document, inboxId, 0, allocateId);
  const existing = new Map(target.labels.map((label) => [normalizeLabelName(label.data.name), label.id]));
  const labelIds = new Map<string, string>();
  const labels = data.labels.flatMap((label) => {
    const id = existing.get(normalizeLabelName(label.data.name));
    if (id) {
      labelIds.set(label.id, id);
      return [];
    }
    const { position } = label.data;
    return [position === undefined ? label : { ...label, data: { ...label.data, position: position + next.label } }];
  });
  return {
    taskIds: data.taskIds,
    projects: backupProjects(data.projects, target),
    sections: data.sections.map((section) => section.projectId !== inboxId ? section
      : { ...section, data: { ...section.data, position: section.data.position + next.inboxSection } }),
    tasks: data.tasks.map((task) => task.projectId !== inboxId || task.sectionId !== null || task.parentId !== null ? task
      : { ...task, data: { ...task.data, position: task.data.position + next.inboxTask } }),
    labels,
    taskLabels: data.taskLabels.map((link) => ({ ...link, labelId: labelIds.get(link.labelId) ?? link.labelId })),
    occurrences: data.occurrences,
    comments: data.comments,
    focusSessions: data.focusSessions.map((session) => session.data.endedAt ? session
      : { ...session, data: endFocusSession(session.data, now) }),
  };
}

/** Backup projects with their top-level ones after the current ones, in the backup order. */
function backupProjects(projects: Project[], { roots }: MergeTarget) {
  const lists = rootLists(projects);
  const positions = new Map([
    ...lists.active.map(({ id }, index) => [id, roots.active + index] as const),
    ...lists.archived.map(({ id }, index) => [id, roots.archived + index] as const),
  ]);
  return projects.flatMap((project) => {
    if (project.isInbox) return [];
    const position = positions.get(project.id);
    return [position === undefined ? project : { ...project, data: { ...project.data, position } }];
  });
}
