import { defaultPreferences } from "../domain/preferences";
import { inboxName } from "../domain/product";
import { asProduct, type Workspace } from "../product/local-workspace";
import { isUntouchedStarter } from "../product/starter";
import { defaultsForView } from "../validation/product";
import type { PortableDocument } from "./document";
import { exportDocument } from "./export";
import { matchingLabels, mergeForImport, mergeTarget } from "./merge";
import { remapForImport } from "./remap";
import type { RestoreDestination, RestoreOptions } from "../types";

export function exportLocalWorkspace(workspace: Workspace) {
  return exportDocument(asProduct(workspace), workspace.preferences, workspace.occurrences, workspace.comments, workspace.focusSessions);
}

/** An empty workspace has only the Inbox, or also the initial content while nobody has changed it or attached files. */
export function localDestinationIsEmpty(workspace: Workspace) {
  const inbox = workspace.projects.find((project) => project.isInbox);
  if (!inbox || workspace.labels.length || workspace.taskLabels.length || workspace.occurrences.length
    || workspace.comments.length || workspace.focusSessions.length || workspace.attachmentCounts.length) return false;
  const projects = workspace.projects.filter((project) => !project.isInbox);
  const { sections, tasks } = workspace;
  if ((projects.length || sections.length || tasks.length) && !isUntouchedStarter({ projects, sections, tasks })) return false;
  const { preferences } = workspace;
  const { data } = inbox;
  return preferences.theme === defaultPreferences.theme
    && !data.archived && data.name === inboxName && !data.description
    && !data.defaultSectionName && data.color === null && data.icon === "hash"
    && data.view.layout === defaultsForView.layout && data.view.sortMode === defaultsForView.sortMode
    && data.view.showCompleted === defaultsForView.showCompleted;
}

/** The open space as the restoration preview shows it. */
export function localDestination(workspace: Workspace, document?: PortableDocument): RestoreDestination {
  return {
    empty: localDestinationIsEmpty(workspace),
    projects: workspace.projects.filter((project) => !project.isInbox).length,
    tasks: workspace.tasks.length,
    attachments: workspace.attachmentCounts.reduce((total, [, count]) => total + count, 0),
    sharedProjects: 0,
    matchingLabels: document ? matchingLabels(document, workspace.labels) : 0,
  };
}

function taskLabelPairs(links: { taskId: string; labelId: string }[]) {
  const taskLabels = new Map<string, string[]>();
  for (const { taskId, labelId } of links) {
    const labels = taskLabels.get(taskId);
    if (labels) labels.push(labelId);
    else taskLabels.set(taskId, [labelId]);
  }
  return [...taskLabels];
}

/**
 * Restores a backup in the open space. An empty space, or a replacement, takes the backup in place of everything;
 * a merge adds it. `replaced` says the previous records, attachments included, are gone.
 */
export function restoreLocalWorkspace(
  workspace: Workspace, document: PortableDocument, { mode, preferences }: RestoreOptions, now = new Date().toISOString(),
): { workspace: Workspace; taskIds: Map<string, string>; replaced: boolean } {
  const allocateId = () => globalThis.crypto.randomUUID();
  const inbox = workspace.projects.find((project) => project.isInbox)!;
  const kept = preferences === "current" ? workspace.preferences : document.preferences;
  if (mode === "replace" || localDestinationIsEmpty(workspace)) {
    const { taskIds, ...data } = remapForImport(document, inbox.id, inbox.revision, allocateId);
    return {
      taskIds, replaced: true,
      workspace: { ...data, preferences: kept, taskLabels: taskLabelPairs(data.taskLabels), attachmentCounts: [] },
    };
  }
  const target = mergeTarget(inbox.id, workspace.projects, workspace.labels,
    workspace.sections.filter((section) => section.projectId === inbox.id),
    workspace.tasks.filter((task) => task.projectId === inbox.id && task.sectionId === null && task.parentId === null));
  const merged = mergeForImport(document, target, allocateId, now);
  const numbered = new Map(target.numbered.map((project) => [project.id, project]));
  const links = new Map(workspace.taskLabels);
  for (const [taskId, labelIds] of taskLabelPairs(merged.taskLabels)) links.set(taskId, labelIds);
  return {
    taskIds: merged.taskIds, replaced: false,
    workspace: {
      ...workspace,
      preferences: kept,
      projects: [...workspace.projects.map((project) => numbered.get(project.id) ?? project), ...merged.projects],
      sections: [...workspace.sections, ...merged.sections],
      tasks: [...workspace.tasks, ...merged.tasks],
      labels: [...workspace.labels, ...merged.labels],
      taskLabels: [...links],
      occurrences: [...workspace.occurrences, ...merged.occurrences],
      comments: [...workspace.comments, ...merged.comments],
      focusSessions: [...workspace.focusSessions, ...merged.focusSessions],
    },
  };
}
