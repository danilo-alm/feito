import type { FocusSession } from "../domain/focus";
import type { CompletedOccurrence, OccurrenceReference, Product, Project, Task, TaskComment, TaskGroup } from "../domain/product";
import type { TaskChanges } from "../types";

export type TaskSelector =
  | { task: string }
  | { family: string }
  | { groupOf: string }
  | { parentGroupOf: string }
  | { group: TaskGroup }
  | { inboxRoot: true }
  | { sectionProjectRoot: string }
  | { subtree: string }
  | { ancestors: string }
  | { section: string }
  | { project: string };

export type IdCheck = { collection: "tasks" | "projects" | "sections" | "labels"; id: string };

export type CountScope = {
  activeByProject?: string[];
  totalByProject?: string[];
  bySection?: string[];
  activeByLabel?: string[];
};

/**
 * Records a product mutation needs before running. Relative selectors (group of a task,
 * descendants, ancestors) are resolved by the storage in one round trip.
 */
export type MutationScope = {
  /** Whole-document commands (such as source import) still load every table. */
  all?: boolean;
  tasks?: TaskSelector[];
  /** Generated IDs checked against stored records to reject duplicates. */
  ids?: IdCheck[];
  /** Projects whose sections are all loaded. */
  sectionsOf?: string[];
  /** Sections whose parent project's sections are all loaded. */
  sectionsOfSection?: string[];
  /** Individual sections to load when present (e.g. validation or anchor checks). */
  sections?: string[];
  /** Labels whose `taskLabels` links are all loaded. */
  labelLinks?: string[];
  counts?: CountScope;
  occurrence?: OccurrenceReference;
};

export type TaskField = "title" | "description" | "priority" | "schedule" | "placement" | "labels" | "completion";
export type TaskAccess<Access> = Access & { receiveChanges?: (changes: TaskChanges) => void };

export type MutationHistory = {
  recorded: boolean;
  previousCompletion?: CompletedOccurrence;
  completion?: CompletedOccurrence;
  canEditTaskField?: (field: TaskField) => boolean;
  touchedTaskFields?: { id: string; fields: TaskField[] };
};

export type ProductProjection = "navigation" | "projects:active" | "projects:archived" | "labels";
export type ProductCalendar = Pick<Product, "referenceDate" | "timezone">;
export type ProductSummary = Pick<Product, "projects" | "labels"> & {
  projectCounts: Map<string, number>;
  labelCounts: Map<string, number>;
  todayCount: number;
};

export type TaskViewScope = {
  projectId?: string;
  labelId?: string;
  skipTasks?: boolean;
} & (
  | { operation: "today"; includeCompleted?: boolean }
  | { operation: "upcoming"; start?: string }
  | { operation: "search"; taskIds?: string[]; projectIds?: string[]; doneIds?: string[]; postponedOnly?: boolean }
  | { operation: "label"; labelId: string; page: { after: () => string | undefined; limit: number } }
);

export type TaskView = ProductCalendar & {
  candidates: ReadonlyMap<string, Task>;
  contextFor: (results: Task[]) => Promise<Product>;
};

/** Everything a completion report needs. Archived projects are included: their work was done all the same. */
export type HistoryView = ProductCalendar & Pick<Product, "projects" | "tasks"> & { occurrences: CompletedOccurrence[] };

export type ProductPort<Access> = {
  requiresTaskRevision: (access: Access) => boolean;
  allocateId: (access: Access, slot: number) => string;
  mutateProduct<T>(
    access: Access,
    scope: MutationScope,
    apply: (draft: Product, original: Product, history: MutationHistory, revision: number) => T,
    options?: { removeOccurrence?: OccurrenceReference },
  ): Promise<T>;
  readProjectView(access: Access, id: string): Promise<{ product: Product; project: Project }>;
  readTaskDetail(access: Access, id: string): Promise<{ product: Product; task: Task }>;
  readProductSummary<T>(
    access: Access, projection: ProductProjection, select: (summary: ProductSummary, calendar: ProductCalendar | undefined) => T,
  ): Promise<T>;
  readTaskView<T>(access: Access, scope: TaskViewScope, run: (view: TaskView) => Promise<T>): Promise<T>;
  /** With `taskId`, only that task and its occurrences. A missing task raises NOT_FOUND. */
  readHistory(access: Access, taskId?: string): Promise<HistoryView>;
};

export type CommentTarget = { taskId: string } | { commentId: string };

/** State read for one comment write. `comment` is present when the target names a comment. */
export type CommentContext = {
  task: Task;
  project: Project;
  comment?: TaskComment;
  /** Comments already on the task. */
  count: number;
  /** Instant of the write: the authoring time of a queued desktop operation, otherwise now. */
  now: string;
};

export type CommentWrite<T> = { value: T; upsert?: TaskComment; remove?: TaskComment };

export type CommentPort<Access> = {
  allocateId: (access: Access, slot: number) => string;
  /** Comments of an existing task, in any order. Missing tasks raise NOT_FOUND. */
  readComments(access: Access, taskId: string): Promise<TaskComment[]>;
  /** Missing tasks or comments raise NOT_FOUND. A write advances the product revision. */
  mutateComments<T>(access: Access, target: CommentTarget, apply: (context: CommentContext) => CommentWrite<T>): Promise<T>;
};

/** State read for one focus write. `session` is present when the write names a session. */
export type FocusContext = {
  session?: FocusSession;
  /** Sessions still running, other than `session`. */
  active: FocusSession[];
  /** Instant of the write: the authoring time of a queued operation, otherwise now. */
  now: string;
};

export type FocusWrite<T> = { value: T; upsert?: FocusSession[]; remove?: FocusSession };

export type FocusPort<Access> = {
  allocateId: (access: Access, slot: number) => string;
  /** Every session of the account, in any order. */
  readFocusSessions(access: Access): Promise<FocusSession[]>;
  /** A missing session raises NOT_FOUND. A write advances the product revision. */
  mutateFocus<T>(access: Access, sessionId: string | null, apply: (context: FocusContext) => FocusWrite<T>): Promise<T>;
} & Pick<ProductPort<Access>, "readHistory" | "readTaskView">;
