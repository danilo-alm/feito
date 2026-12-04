import "server-only";
import { createHistoryService } from "@feito/core/product/history";
import type { ProductAccess } from "@/server/db/product";
import { readHistory, readTaskView } from "@/server/db/task-views";

export const {
  getActivity, getCompleted, getPostponed, getTaskHistory,
} = createHistoryService<ProductAccess>({ readHistory, readTaskView });
