import type { QueueEntry } from "@feito/core/product/queue-entries";
import type {
  ProfileClaim, ProfileProductRequest, ProfileProductResult, ProfileReconcileResult, ProfileReconcileUpdate,
  ProfileDraftRequest, ProfileRecord, ProfileSummary, ProfileUpdate,
} from "@feito/core/sqlite/profile";
import type { StoredDraft } from "@feito/core/types";

export type StorageRequest =
  | { id: number; action: "read" | "summary" | "queue" }
  | { id: number; action: "claim"; epoch: string; done: readonly string[] }
  | { id: number; action: "reconcile"; epoch: string; update: ProfileReconcileUpdate }
  | { id: number; action: "commit"; generation: number; update: ProfileUpdate }
  | { id: number; action: "product"; request: ProfileProductRequest }
  | { id: number; action: "draft"; request: ProfileDraftRequest };

export type StorageValue =
  | ProfileRecord | boolean | ProfileSummary | ProfileProductResult | QueueEntry[] | ProfileClaim | ProfileReconcileResult
  | StoredDraft | null;
export type StorageResponse = { id: number; value: StorageValue } | { id: number; error: string };
