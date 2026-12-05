import "server-only";
import type { FocusSession } from "@feito/core/domain/focus";
import type {
  CompletedOccurrence, Label, OccurrenceReference, Project, Section, Task, TaskComment,
} from "@feito/core/domain/product";
import { PAYLOAD_VERSION, sealPayload, type PayloadContext } from "@/server/crypto/envelope";
import type { Attachment } from "@/validation/attachment";
import type { Transaction } from "./client";
import { completedOccurrences, focusSessions, labels, projects, sections, taskComments, taskLabels, tasks } from "./schema";

type Metadata = Pick<PayloadContext, "tenantId" | "dekVersion" | "payloadVersion" | "revision">;

export function context(row: Metadata & { id: string }, type: PayloadContext["type"], links: PayloadContext["links"] = []) {
  return { ...row, type, links };
}

export function taskContext(row: Metadata & Pick<Task, "id" | "projectId" | "sectionId" | "parentId" | "occurrenceId">) {
  const { projectId, sectionId, parentId, occurrenceId } = row;
  const links = sectionId || parentId || occurrenceId ? [projectId, sectionId, parentId, occurrenceId] : [projectId];
  // Root tasks without other relationships already existed in the Phase 1 format.
  return context(row, "task", links);
}

export function occurrenceContext(row: Metadata & OccurrenceReference) {
  return context({ ...row, id: row.occurrenceId }, "completed_occurrence", [row.taskId]);
}

export function commentContext(row: Metadata & Pick<TaskComment, "id" | "taskId">) {
  return context(row, "task_comment", [row.taskId]);
}

export function focusContext(row: Metadata & Pick<FocusSession, "id">) {
  return context(row, "focus_session");
}

export function attachmentContext(row: Metadata & Pick<Attachment, "id" | "taskId" | "objectKey">) {
  return context(row, "task_attachment", [row.taskId, row.objectKey]);
}

export function productEncoder(tenantId: string, version: number, key: Buffer) {
  const fields = (revision: number) => ({ dekVersion: version, payloadVersion: PAYLOAD_VERSION, revision });
  return {
    project(project: Project) {
      const metadata = fields(project.revision);
      const aad = context({ tenantId, ...metadata, id: project.id }, "project", [project.isInbox]);
      return { ...metadata, ...sealPayload(key, aad, project.data) };
    },
    section(section: Section) {
      const metadata = fields(section.revision);
      const aad = context({ tenantId, ...metadata, id: section.id }, "section", [section.projectId]);
      return { ...metadata, ...sealPayload(key, aad, section.data) };
    },
    label(label: Label) {
      const metadata = fields(label.revision);
      const aad = context({ tenantId, ...metadata, id: label.id }, "label");
      return { ...metadata, ...sealPayload(key, aad, label.data) };
    },
    task(task: Task) {
      const metadata = fields(task.revision);
      const { projectId, sectionId, parentId, occurrenceId } = task;
      const links = { projectId, sectionId, parentId, occurrenceId };
      return {
        ...metadata, ...links,
        ...sealPayload(key, taskContext({ tenantId, ...metadata, ...links, id: task.id }), task.data),
      };
    },
    occurrence(occurrence: CompletedOccurrence) {
      const metadata = fields(1);
      const { taskId, occurrenceId, data } = occurrence;
      const aad = occurrenceContext({ tenantId, ...metadata, taskId, occurrenceId });
      return { ...metadata, taskId, occurrenceId, ...sealPayload(key, aad, data) };
    },
    comment(comment: TaskComment) {
      const metadata = fields(comment.revision);
      const { id, taskId, data } = comment;
      return { ...metadata, id, taskId, ...sealPayload(key, commentContext({ tenantId, ...metadata, id, taskId }), data) };
    },
    focusSession(session: FocusSession) {
      const metadata = fields(session.revision);
      const { id, data } = session;
      return {
        ...metadata, id, active: data.endedAt === null,
        ...sealPayload(key, focusContext({ tenantId, ...metadata, id }), data),
      };
    },
    attachment(attachment: Attachment) {
      const metadata = fields(attachment.revision);
      const { id, taskId, objectKey, data } = attachment;
      const aad = attachmentContext({ tenantId, ...metadata, id, taskId, objectKey });
      return { ...metadata, id, taskId, objectKey, ...sealPayload(key, aad, data) };
    },
  };
}

async function insertBatches<T, Row>(values: T[], encode: (record: T) => Row, insert: (rows: Row[]) => PromiseLike<unknown>) {
  const batchSize = 200;
  for (let start = 0; start < values.length; start += batchSize) {
    await insert(values.slice(start, start + batchSize).map(encode));
  }
}

export type NewProductRecords = {
  projects: Project[];
  sections: Section[];
  tasks: Task[];
  labels?: Label[];
  taskLabels?: { taskId: string; labelId: string }[];
  occurrences?: CompletedOccurrence[];
  comments?: TaskComment[];
  focusSessions?: FocusSession[];
};

/** Inserts records that do not exist yet. The Inbox is created with the account. */
export async function insertProduct(
  tx: Transaction, tenantId: string, encode: ReturnType<typeof productEncoder>, records: NewProductRecords,
) {
  await insertBatches(records.projects,
    (project) => ({ tenantId, id: project.id, isInbox: false, ...encode.project(project) }),
    (rows) => tx.insert(projects).values(rows));
  await insertBatches(records.sections,
    (section) => ({ tenantId, id: section.id, projectId: section.projectId, ...encode.section(section) }),
    (rows) => tx.insert(sections).values(rows));
  await insertBatches(records.labels ?? [], (label) => ({ tenantId, id: label.id, ...encode.label(label) }),
    (rows) => tx.insert(labels).values(rows));
  await insertBatches(records.tasks, (task) => ({ tenantId, id: task.id, ...encode.task(task) }),
    (rows) => tx.insert(tasks).values(rows));
  await insertBatches(records.taskLabels ?? [], (link) => ({ tenantId, ...link }),
    (rows) => tx.insert(taskLabels).values(rows));
  await insertBatches(records.occurrences ?? [], (occurrence) => ({ tenantId, ...encode.occurrence(occurrence) }),
    (rows) => tx.insert(completedOccurrences).values(rows));
  await insertBatches(records.comments ?? [], (comment) => ({ tenantId, ...encode.comment(comment) }),
    (rows) => tx.insert(taskComments).values(rows));
  await insertBatches(records.focusSessions ?? [], (session) => ({ tenantId, ...encode.focusSession(session) }),
    (rows) => tx.insert(focusSessions).values(rows));
}
