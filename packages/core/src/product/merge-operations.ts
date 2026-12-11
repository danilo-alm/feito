import type { Operation } from "./replica";

/** Fields whose last value is all that matters. Placement, hierarchy and recurrence depend on the order of the queue. */
const editableFields: Record<string, readonly string[]> = {
  tasks: ["title", "description", "priority", "dueDate", "dueTime", "durationMinutes", "deadline", "labelIds"],
  projects: ["name", "description", "color", "icon", "defaultSectionName"],
  sections: ["name", "description"],
  labels: ["name"],
};

type Fields = Record<string, unknown>;
type Edit = { collection: string; id?: string; fields: Fields };

/**
 * Position of the pending operation that absorbs the new one. Without `operation`, the new one undoes the creation
 * and neither is sent. `entityId` is the record whose revision the server will advance only once.
 */
export type OperationMerge = { index: number; operation?: Operation; entityId?: string };

function asFields(body: unknown): Fields {
  return body !== null && typeof body === "object" && !Array.isArray(body) ? body as Fields : {};
}

function segments(operation: Operation) {
  return operation.path.split("?")[0].slice(1).split("/");
}

function readEdit(operation: Operation): Edit | undefined {
  if (operation.method !== "PATCH") return undefined;
  const [collection, id, action] = segments(operation);
  const { revision: _revision, ...fields } = asFields(operation.body);
  if (collection === "preferences" || (collection === "projects" && action === "view")) return { collection, id, fields };
  const allowed = Object.hasOwn(editableFields, collection) ? editableFields[collection] : undefined;
  if (!allowed || action || !Object.keys(fields).every((field) => allowed.includes(field))) return undefined;
  return { collection, id, fields };
}

function readCreation(operation: Operation) {
  if (operation.method !== "POST") return undefined;
  const [root, parent, action] = segments(operation);
  const collection = root === "projects" && action === "sections" ? "sections"
    : !parent && ["tasks", "projects", "labels"].includes(root) ? root : undefined;
  const id = operation.generatedIds?.[0];
  return collection && id ? { collection, id } : undefined;
}

/** Removing the date also clears the time. The union has to keep that effect. */
function explicit(fields: Fields) {
  return fields.dueDate === null && fields.dueTime === undefined ? { ...fields, dueTime: null } : fields;
}

function foldIntoCreation(created: Operation, edit: Edit): Operation | undefined {
  const body = asFields(created.body);
  // The creation derives the rule from the date, while an edit leaves the rule as it is.
  if (body.recurrence && ("dueDate" in edit.fields || "dueTime" in edit.fields)) return undefined;
  if ("defaultSectionName" in edit.fields) return undefined;
  return { ...created, body: { ...body, ...explicit(edit.fields) } };
}

/** Each move to a later day is a postponement in the history, so two dates in a row stay as two changes. */
function changesDateAgain(earlier: Operation, edit: Edit, creates: boolean) {
  const { dueDate } = asFields(earlier.body);
  return edit.collection === "tasks" && "dueDate" in edit.fields
    && (creates ? !!dueDate && edit.fields.dueDate !== null : dueDate !== undefined);
}

function mentions(operation: Operation, ids: readonly string[]) {
  if (!ids.length) return false;
  const text = JSON.stringify([operation.path, operation.body, operation.generatedIds]);
  return ids.some((id) => text.includes(id));
}

/** Whether moving the edit to before this operation could change the result of either. */
function dependsOn(edit: Edit, between: Operation) {
  const [collection] = segments(between);
  // Label names are unique, so another label may have just released or taken this one.
  if (edit.collection === "labels" && collection === "labels") return true;
  // The time zone defines the next occurrence, and the sort mode, where a new task goes.
  if (edit.collection === "preferences" && "timezone" in edit.fields) return true;
  if (edit.collection === "projects" && "sortMode" in edit.fields && collection === "tasks") return true;
  const labelIds = Array.isArray(edit.fields.labelIds) ? edit.fields.labelIds as string[] : [];
  return mentions(between, edit.id ? [edit.id, ...labelIds] : labelIds);
}

function mergeEdit(pending: readonly Operation[], operation: Operation, edit: Edit): OperationMerge | undefined {
  for (let index = pending.length - 1; index >= 0; index--) {
    const earlier = pending[index];
    const previous = earlier.method === operation.method && earlier.path === operation.path ? readEdit(earlier) : undefined;
    const created = readCreation(earlier);
    const creates = created !== undefined && created.id === edit.id && created.collection === edit.collection
      && segments(operation).length === 2;
    if (previous || creates) {
      if (earlier.sent || changesDateAgain(earlier, edit, creates)) return undefined;
      const merged = previous
        // The last value was written now. With the first time it would lose to a change made elsewhere in between.
        ? { ...earlier, authoredAt: operation.authoredAt, body: { ...asFields(earlier.body), ...explicit(previous.fields), ...explicit(edit.fields) } }
        // The time of a creation is the record's `createdAt`, and nobody else has seen the record yet.
        : foldIntoCreation(earlier, edit);
      return merged && { index, operation: merged, entityId: edit.id };
    }
    if (dependsOn(edit, earlier)) return undefined;
  }
  return undefined;
}

function cancelCreation(pending: readonly Operation[], operation: Operation): OperationMerge | undefined {
  const [collection, id, action] = segments(operation);
  if (operation.method !== "DELETE" || !id || action) return undefined;
  for (let index = pending.length - 1; index >= 0; index--) {
    const earlier = pending[index];
    const created = readCreation(earlier);
    if (created?.id === id && created.collection === collection) {
      const { parentId, beforeSectionId, afterSectionId } = asFields(earlier.body);
      // Creating these also renumbers their siblings, whose revisions the server checks.
      const movesSiblings = collection !== "tasks" && (parentId || beforeSectionId || afterSectionId);
      return earlier.sent || movesSiblings ? undefined : { index };
    }
    if (mentions(earlier, [id])) return undefined;
  }
  return undefined;
}

/**
 * Finds the unsent operation that can absorb the new one without changing what the server ends up with.
 * An operation already sent is never rewritten: the server ties its ID to its content.
 */
export function findMerge(pending: readonly Operation[], operation: Operation): OperationMerge | undefined {
  const edit = readEdit(operation);
  return edit ? mergeEdit(pending, operation, edit) : cancelCreation(pending, operation);
}
