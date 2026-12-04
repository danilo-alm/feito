import type { QueueEntry } from "@feito/core/product/queue-entries";
import type { BrowserClaim, BrowserProductRequest, BrowserProductResult, BrowserRecord, BrowserSummary, BrowserUpdate } from "../storage";

export type StorageRequest =
  | { id: number; action: "read" | "summary" | "queue" }
  | { id: number; action: "claim"; epoch: string; done: readonly string[] }
  | { id: number; action: "commit"; generation: number; update: BrowserUpdate }
  | { id: number; action: "product"; request: BrowserProductRequest };

export type StorageValue = BrowserRecord | boolean | BrowserSummary | BrowserProductResult | QueueEntry[] | BrowserClaim;
export type StorageResponse = { id: number; value: StorageValue } | { id: number; error: string };
