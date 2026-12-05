import "server-only";
import { createFocusService } from "@feito/core/product/focus";
import { mutateFocus, readFocusSessions } from "@/server/db/focus";
import type { ProductAccess } from "@/server/db/product";
import { readHistory, readTaskView } from "@/server/db/task-views";
import { allocateId } from "./product-id";

export const {
  getCurrentFocus, getFocusSession, getFocusHistory, startFocus, commandFocus, editFocus, deleteFocus,
} = createFocusService<ProductAccess>({ allocateId, readFocusSessions, mutateFocus, readHistory, readTaskView });
