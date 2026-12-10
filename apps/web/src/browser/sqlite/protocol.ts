import type { QueueEntry } from "@feito/core/product/queue-entries";
import type {
  BrowserClaim, BrowserProductRequest, BrowserProductResult, BrowserReconcileResult, BrowserReconcileUpdate,
  BrowserDraftRequest, BrowserRecord, BrowserSummary, BrowserUpdate,
} from "../storage";
import type { StoredDraft } from "@feito/ui/client/task-drafts";

export type StorageRequest =
  | { id: number; action: "read" | "summary" | "queue" }
  | { id: number; action: "claim"; epoch: string; done: readonly string[] }
  | { id: number; action: "reconcile"; epoch: string; update: BrowserReconcileUpdate }
  | { id: number; action: "commit"; generation: number; update: BrowserUpdate }
  | { id: number; action: "product"; request: BrowserProductRequest }
  | { id: number; action: "draft"; request: BrowserDraftRequest };

export type StorageValue =
  | BrowserRecord | boolean | BrowserSummary | BrowserProductResult | QueueEntry[] | BrowserClaim | BrowserReconcileResult
  | StoredDraft | null;
export type StorageResponse = { id: number; value: StorageValue } | { id: number; error: string };
