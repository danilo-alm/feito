import type { DraftFields } from "@feito/core/types";

/** Only send modified text fields so a concurrent edit to the other field survives. */
export function taskTextPatch(task: Required<DraftFields>, draft: DraftFields): DraftFields {
  const title = draft.title?.trim();
  return {
    ...title && title !== task.title && { title },
    ...draft.description !== undefined && draft.description !== task.description && { description: draft.description },
  };
}
