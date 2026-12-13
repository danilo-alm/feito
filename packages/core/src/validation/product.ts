import { z } from "zod";
import { Temporal } from "@js-temporal/polyfill";
import { PROJECT_COLORS, PROJECT_ICONS } from "./project-style";

export const entityId = z.uuid().transform((value) => value.toLowerCase());
export const revision = z.number().int().min(1).max(2147483647);
export const position = z.number().int().nonnegative();
function boundedText(schema: z.ZodString, max: number) {
  return schema.refine((value) => value.isWellFormed() && [...value].length <= max);
}

export const name = boundedText(z.string().trim().min(1), 120);
export const defaultSectionName = name.nullable().optional();
export const title = boundedText(z.string().trim().min(1), 500);
export const description = boundedText(z.string(), 10_000);
export const PROJECT_DESCRIPTION_LIMIT = 500;
export const projectDescription = boundedText(z.string(), PROJECT_DESCRIPTION_LIMIT);
export const priority = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
export const civilDate = z.iso.date().refine((value) => {
  try {
    Temporal.PlainDate.from(value);
    return true;
  } catch {
    return false;
  }
});
export const localTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
export const instant = z.iso.datetime();
const frequency = z.enum(["daily", "weekly", "weekdays", "monthly", "yearly"]);
/** Minutes the task takes, starting at its time. */
export const taskDuration = z.number().int().min(1).max(24 * 60);
/**
 * How the series advances. Absent means every 1 unit, counted from the scheduled date, with no end.
 * `interval` does not apply to `weekdays`. `basis: "completion"` counts from the day the task was completed.
 * `endsAtDeadline` stops the series after the last occurrence on or before the task's deadline.
 */
const recurrenceOptions = {
  interval: z.number().int().min(1).max(999).optional(),
  basis: z.enum(["scheduled", "completion"]).optional(),
  endsAtDeadline: z.boolean().optional(),
};
const recurrenceInput = z.strictObject({
  frequency,
  anchorDate: civilDate.optional(),
  time: localTime.nullable().optional(),
  ...recurrenceOptions,
});
export const recurrenceRule = z.strictObject({
  frequency,
  anchorDate: civilDate,
  time: localTime.nullable(),
  nominalDate: civilDate,
  interval: z.number().int().min(2).max(999).optional(),
  basis: z.literal("completion").optional(),
  endsAtDeadline: z.literal(true).optional(),
});

const recurrenceChange = z.strictObject({
  frequency,
  anchorDate: civilDate,
  time: localTime.nullable().optional(),
  ...recurrenceOptions,
});
export const setRecurrenceInput = recurrenceChange.extend({ revision });

/** One move of the due date to a later day. `at` is when the person moved it. */
export const postponement = z.strictObject({ from: civilDate, to: civilDate, at: instant });
export const postponements = z.array(postponement).max(100);

export const completedOccurrencePayload = z.strictObject({
  nominalDate: civilDate,
  dueDate: civilDate,
  dueTime: localTime.nullable(),
  completedAt: instant,
  postponements: postponements.optional(),
  nextOccurrenceId: entityId.optional(),
});

export const projectView = z.strictObject({
  layout: z.enum(["list", "board", "calendar", "table"]),
  sortMode: z.enum(["manual", "date", "priority"]),
  showCompleted: z.boolean(),
});
/** Drop the retired chart preference from stored projects and backups. */
export const storedProjectView = projectView.extend({ showActivity: z.boolean().optional() })
  .transform(({ layout, sortMode, showCompleted }) => ({ layout, sortMode, showCompleted }));
export const defaultsForView: z.infer<typeof projectView> = {
  layout: "list", sortMode: "manual", showCompleted: false,
};
export const projectColor = z.enum(PROJECT_COLORS);
export const projectIcon = z.enum(PROJECT_ICONS);
export const projectPayload = z.strictObject({
  name,
  defaultSectionName,
  description: description.default(""),
  color: projectColor.nullable().default(null),
  icon: projectIcon.default("hash"),
  archived: z.boolean(),
  view: storedProjectView,
  createdAt: instant.default("1970-01-01T00:00:00Z"),
  position: position.optional(),
  parentId: entityId.optional(),
});
export const sectionPayload = z.strictObject({ name, description: description.default(""), position });
export const labelPayload = z.strictObject({ name, position: position.optional() });
export const taskPayload = z.strictObject({
  title,
  description,
  priority,
  position,
  createdAt: instant,
  completedAt: instant.nullable().default(null),
  dueDate: civilDate.nullable().default(null),
  dueTime: localTime.nullable().default(null),
  /** Minutes the task takes from its time. Only a task with a time has one. */
  durationMinutes: taskDuration.nullable().default(null),
  /** Last day to finish the task. The due date is the day it is planned for. */
  deadline: civilDate.nullable().default(null),
  recurrenceRule: recurrenceRule.nullable().default(null),
  /** Absent while the date was never moved to a later day. */
  postponements: postponements.optional(),
}).refine((task) => task.dueTime === null || task.dueDate !== null)
  .refine((task) => task.durationMinutes === null || task.dueTime !== null);

/** Comment text: trimmed and non-empty, with the same limit as task descriptions. */
export const commentBody = boundedText(z.string().trim().min(1), 10_000);
export const taskCommentPayload = z.strictObject({
  body: commentBody,
  createdAt: instant,
  editedAt: instant.nullable().default(null),
});
export const createCommentInput = z.strictObject({ body: commentBody });
export const editCommentInput = z.strictObject({ revision, body: commentBody });

/** File name without path separators or control characters. */
export const attachmentName = boundedText(z.string().trim().min(1).regex(/^[^/\\\p{Cc}]+$/u), 255);
export const attachmentDuration = z.number().int().min(0).max(7 * 24 * 60 * 60 * 1000);
export const attachmentUpload = z.strictObject({
  id: entityId, name: attachmentName, durationMs: attachmentDuration.nullable().default(null),
});
/** JPEG in base64. It travels in the attachment list, so it must stay small. */
export const attachmentThumbnail = z.base64().startsWith("/9j/").max(32_768);
export const attachmentThumbnailInput = z.strictObject({ thumbnail: attachmentThumbnail });
export const renameAttachmentInput = z.strictObject({ name: attachmentName, revision });

export const nameInput = z.strictObject({ name });
export const editNameInput = z.strictObject({ name, revision });
export const createNamedDetailsInput = z.strictObject({ name, description: description.default("") });
export const editNamedDetailsInput = z.strictObject({ revision, name: name.optional(), description: description.optional() })
  .refine((input) => input.name !== undefined || input.description !== undefined);
export const createProjectInput = createNamedDetailsInput.extend({
  description: projectDescription.default(""),
  color: projectColor.nullable().default(null),
  icon: projectIcon.default("hash"),
  parentId: entityId.nullable().default(null),
});
export const editProjectInput = z.strictObject({
  revision, name: name.optional(), description: projectDescription.optional(),
  defaultSectionName,
  color: projectColor.nullable().optional(), icon: projectIcon.optional(),
  parentId: entityId.nullable().optional(),
}).refine((input) => Object.keys(input).length > 1);
export const revisionInput = z.strictObject({ revision });
export const projectViewPatch = projectView.partial();
const queryBool = z.enum(["true", "false"]).transform((value) => value === "true");
const revisionQuery = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(revision);
export const projectListQuery = z.strictObject({ status: z.enum(["active", "archived"]).default("active") });
export const projectPageQuery = z.strictObject({ includeCompleted: queryBool.optional() });
export const deleteQuery = z.strictObject({ revision: revisionQuery });
export const taskDeleteQuery = deleteQuery.extend({ withChildren: queryBool.optional() });
export const projectDeleteQuery = deleteQuery.extend({ withTasks: queryBool.optional() });

const sectionAnchor = { afterSectionId: entityId.optional(), beforeSectionId: entityId.optional() };
const atMostOneSectionAnchor = (input: { afterSectionId?: string; beforeSectionId?: string }) =>
  !(input.afterSectionId && input.beforeSectionId);
export const createSectionInput = createNamedDetailsInput.extend(sectionAnchor)
  .refine(atMostOneSectionAnchor, { path: ["beforeSectionId"] });
export const sectionMoveInput = z.strictObject({ revision, ...sectionAnchor })
  .refine(atMostOneSectionAnchor, { path: ["beforeSectionId"] });

// Projects and labels: place the record before or after a sibling, or at the end without an anchor.
export const orderMoveInput = z.strictObject({ beforeId: entityId.optional(), afterId: entityId.optional() })
  .refine((input) => !(input.beforeId && input.afterId), { path: ["beforeId"] });
// Projects can also change parent: `parentId: null` moves to the top level, absent keeps the parent.
export const projectMoveInput = z.strictObject({
  beforeId: entityId.optional(), afterId: entityId.optional(), parentId: entityId.nullable().optional(),
}).refine((input) => !(input.beforeId && input.afterId), { path: ["beforeId"] });

const taskFields = {
  title: title.optional(),
  description: description.optional(),
  priority: priority.optional(),
  dueDate: civilDate.nullable().optional(),
  dueTime: localTime.nullable().optional(),
  durationMinutes: taskDuration.nullable().optional(),
  deadline: civilDate.nullable().optional(),
  labelIds: z.array(entityId).optional(),
};
export const createTaskInput = z.strictObject({
  ...taskFields,
  title,
  projectId: entityId.optional(),
  sectionId: entityId.nullable().optional(),
  parentId: entityId.nullable().optional(),
  recurrence: recurrenceInput.nullable().optional(),
  beforeId: entityId.optional(),
  afterId: entityId.optional(),
}).refine((input) => !input.beforeId || !input.afterId, { path: ["beforeId"] });
export const editTaskInput = z.strictObject({
  revision,
  ...taskFields,
  recurrence: recurrenceChange.nullable().optional(),
  destination: z.strictObject({ projectId: entityId, sectionId: entityId.nullable() }).optional(),
});
export const completeTaskInput = z.strictObject({
  revision,
  occurrenceId: entityId.optional(),
  includeChildren: z.boolean().optional(),
});
export const undoTaskCompletionInput = z.strictObject({
  revision,
  occurrenceId: entityId.optional(),
  completedChildIds: z.array(entityId).optional().default([]),
}).refine((input) => !input.occurrenceId || input.completedChildIds.length === 0, {
  path: ["completedChildIds"],
  message: "Uma conclusão recorrente não pode incluir subtarefas.",
}).refine((input) => new Set(input.completedChildIds).size === input.completedChildIds.length, {
  path: ["completedChildIds"],
  message: "Não repita subtarefas.",
});
const positionTarget = z.strictObject({
  type: z.literal("position"),
  projectId: entityId,
  sectionId: entityId.nullable(),
  parentId: entityId.nullable(),
  beforeId: entityId.optional(),
  afterId: entityId.optional(),
}).refine((target) => !(target.beforeId && target.afterId), { path: ["beforeId"] });
export const taskMoveInput = z.strictObject({
  revision,
  target: z.discriminatedUnion("type", [positionTarget, z.strictObject({ type: z.literal("promote") })]),
});
export const labelTasksQuery = z.strictObject({
  cursor: z.string().min(1).max(128).optional(),
  limit: z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().max(200)).optional()
    .transform((value) => value ?? 50),
});

export const todayQuery = z.strictObject({ includeCompleted: queryBool.optional() });
export const upcomingQuery = z.strictObject({ start: civilDate.optional() });
export const completedQuery = z.strictObject({ from: civilDate, to: civilDate });
export const searchDate = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.enum(["today", "overdue", "none"]) }),
  z.strictObject({ kind: z.literal("range"), from: civilDate, to: civilDate })
    .refine(({ from, to }) => from <= to, { path: ["to"] }),
]);
export const searchInput = z.strictObject({
  text: z.string().refine((value) => value.isWellFormed()).optional(),
  projectId: entityId.optional(),
  labelId: entityId.optional(),
  priority: priority.optional(),
  date: searchDate.optional(),
  includeCompleted: z.boolean().default(false),
  order: z.literal("relevance").optional(),
  cursor: z.string().min(1).max(128).optional(),
  limit: z.number().int().min(1).max(200).default(50),
});

export type ProjectPayload = z.infer<typeof projectPayload>;
export type SectionPayload = z.infer<typeof sectionPayload>;
export type TaskPayload = z.infer<typeof taskPayload>;
export type LabelPayload = z.infer<typeof labelPayload>;
export type TaskCommentPayload = z.infer<typeof taskCommentPayload>;
export type CreateCommentInput = z.infer<typeof createCommentInput>;
export type EditCommentInput = z.infer<typeof editCommentInput>;
export type CreateTaskInput = z.infer<typeof createTaskInput>;
export type EditTaskInput = z.infer<typeof editTaskInput>;
export type TaskMoveInput = z.infer<typeof taskMoveInput>;
export type CompleteTaskInput = z.infer<typeof completeTaskInput>;
export type UndoTaskCompletionInput = z.infer<typeof undoTaskCompletionInput>;
export type ProjectView = z.infer<typeof projectView>;
export type RecurrenceRule = z.infer<typeof recurrenceRule>;
export type RecurrenceOptions = { interval?: number; basis?: "scheduled" | "completion"; endsAtDeadline?: boolean };
export type SetRecurrenceInput = z.infer<typeof setRecurrenceInput>;
export type Postponement = z.infer<typeof postponement>;
export type CompletedOccurrencePayload = z.infer<typeof completedOccurrencePayload>;
export type SearchInput = z.infer<typeof searchInput>;
