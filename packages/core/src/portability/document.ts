import { z } from "zod";
import { preferences } from "../validation/preferences";
import {
  civilDate, commentBody, defaultSectionName, description, instant, localTime, name, position, postponements, priority, projectColor, projectIcon, recurrenceRule, storedProjectView, taskDuration, title,
} from "../validation/product";
import { focusNote, focusSegment, focusSettings, maxFocusPlanTasks, maxFocusSegments } from "../validation/focus";

export const documentType = "feito-data";
/** Version 3 added focus sessions. Imports read only the current version. */
export const schemaVersion = 3;
const ref = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

export const portableDocument = z.strictObject({
  type: z.literal(documentType),
  schemaVersion: z.literal(schemaVersion),
  exportedAt: instant,
  preferences,
  projects: z.array(z.strictObject({
    id: ref, isInbox: z.boolean(), name, description,
    defaultSectionName,
    color: projectColor.nullable(), icon: projectIcon, archived: z.boolean(), view: storedProjectView, createdAt: instant,
    position: position.optional(),
    parentId: ref.optional(),
  })),
  sections: z.array(z.strictObject({ id: ref, projectId: ref, name, description, position })),
  tasks: z.array(z.strictObject({
    id: ref, projectId: ref, sectionId: ref.nullable(), parentId: ref.nullable(),
    occurrenceId: ref.nullable(), title, description, priority, position, createdAt: instant,
    status: z.enum(["active", "completed"]), completedAt: instant.nullable(), dueDate: civilDate.nullable(),
    dueTime: localTime.nullable(), recurrenceRule: recurrenceRule.nullable(),
    /** Absent while the task has no deadline. */
    deadline: civilDate.optional(),
    /** Absent while the task has no duration. */
    durationMinutes: taskDuration.optional(),
    postponements: postponements.optional(),
  })),
  labels: z.array(z.strictObject({ id: ref, name, position: position.optional() })),
  taskLabels: z.array(z.strictObject({ taskId: ref, labelId: ref })),
  occurrences: z.array(z.strictObject({
    occurrenceId: ref, taskId: ref, nominalDate: civilDate, dueDate: civilDate,
    dueTime: localTime.nullable(), completedAt: instant, postponements: postponements.optional(),
  })),
  comments: z.array(z.strictObject({
    taskId: ref, body: commentBody, createdAt: instant, editedAt: instant.nullable(),
  })),
  /** A plan whose tasks or project are not in the document is exported as a free session. */
  focusSessions: z.array(z.strictObject({
    scope: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("tasks"), taskIds: z.array(ref).min(1).max(maxFocusPlanTasks) }),
      z.strictObject({ kind: z.literal("project"), projectId: ref }),
      z.strictObject({ kind: z.literal("free") }),
    ]),
    settings: focusSettings, startedAt: instant, endedAt: instant.nullable(),
    segments: z.array(focusSegment).min(1).max(maxFocusSegments), note: focusNote,
  })),
});

export type PortableDocument = z.infer<typeof portableDocument>;
export type ImportIssue = { path: string; message: string };

export function countsFor(document: PortableDocument) {
  return {
    projects: document.projects.length,
    archivedProjects: document.projects.filter((project) => project.archived).length,
    sections: document.sections.length,
    tasks: document.tasks.length,
    completedTasks: document.tasks.filter((task) => task.status === "completed").length,
    labels: document.labels.length,
    occurrences: document.occurrences.length,
  };
}
