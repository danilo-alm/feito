import type { Workspace } from "@feito/core/product/local-executor";
import type { QueueEntry } from "@feito/core/product/queue-entries";
import type { Operation, Replica, ReplicaUpdate } from "@feito/core/product/replica";
import type { ImportResult, User } from "@feito/core/types";
import type { StoredDraft } from "@feito/ui/client/task-drafts";

export type Space = { kind: "none" } | { kind: "local" } | { kind: "account"; user: User };
export type LocalSpace = { workspace: Workspace; imports?: Record<string, { binding: string; result: ImportResult }> };
export type SpaceData = LocalSpace | Replica;
export type Selection = {
  epoch: string;
  space: Space;
  discoverSession: boolean;
  revokeSession?: string;
};
export type BrowserRecord = {
  generation: number;
  selection: Selection;
  data?: SpaceData;
};
export type BrowserUpdate = {
  selection?: Selection;
  data?: SpaceData;
  localIfMissing?: LocalSpace;
  deleteAccount?: string;
};
export type BrowserSummary = Pick<BrowserRecord, "generation" | "selection"> & { loaded: boolean; pending: number; notice?: string };
export type BrowserProductRequest = {
  epoch: string;
  method: string;
  path: string;
  read: boolean;
  id?: string;
  authoredAt: string;
  body?: unknown;
  taskChanges: boolean;
};
export type BrowserProductResult = {
  status: number;
  body: unknown;
  summary: BrowserSummary;
  committed?: boolean;
};

/** `advanced` says whether marking the operation as sent created a new generation. */
export type BrowserClaim = { operation?: Operation; advanced: boolean; summary: BrowserSummary };

export type BrowserReconcileUpdate = Omit<ReplicaUpdate, "removed"> & { removed?: readonly string[] };
export type BrowserReconcileResult =
  | { applied: boolean; summary: BrowserSummary }
  | { conflict: true }
  | { syncError: { state: "login" | "offline" | "error"; message: string; blocked?: string; identityChanged?: boolean } };

/** Rascunho de tarefa do espaço aberto na seleção `epoch`; só neste navegador. */
export type BrowserDraftRequest = { spaceId: string; epoch: string; context: string } & (
  | { kind: "read" }
  | { kind: "write"; draft: StoredDraft }
  | { kind: "remove" }
);

export type BrowserStorage = {
  read(): Promise<BrowserRecord>;
  summary?(): Promise<BrowserSummary>;
  product?(request: BrowserProductRequest): Promise<BrowserProductResult>;
  queue?(): Promise<QueueEntry[]>;
  claim?(epoch: string, done: readonly string[]): Promise<BrowserClaim>;
  reconcile?(epoch: string, update: BrowserReconcileUpdate): Promise<BrowserReconcileResult>;
  commit(generation: number, update: BrowserUpdate): Promise<boolean>;
  draft?(request: BrowserDraftRequest): Promise<StoredDraft | null>;
};

export function accountReplica(record: BrowserRecord) {
  return record.selection.space.kind === "account" ? record.data as Replica | undefined : undefined;
}

export function localSpace(record: BrowserRecord) {
  return record.selection.space.kind === "local" ? record.data as LocalSpace | undefined : undefined;
}
