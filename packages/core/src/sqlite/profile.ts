import type { Workspace } from "../product/local-executor";
import type { QueueEntry } from "../product/queue-entries";
import type { Operation, Replica, ReplicaUpdate } from "../product/replica";
import type { ImportReceipt, User } from "../types";
import type { StoredDraft } from "../types";

export type Space = { kind: "none" } | { kind: "local" } | { kind: "account"; user: User };
export type LocalSpace = { workspace: Workspace; imports?: Record<string, { binding: string; result: ImportReceipt }> };
export type SpaceData = LocalSpace | Replica;
export type Selection = {
  epoch: string;
  space: Space;
  discoverSession: boolean;
  revokeSession?: string;
};
export type ProfileRecord = {
  generation: number;
  selection: Selection;
  data?: SpaceData;
};
export type ProfileUpdate = {
  selection?: Selection;
  data?: SpaceData;
  localIfMissing?: LocalSpace;
  /** The local space starts over with this one, whichever space is open. */
  replaceLocal?: LocalSpace;
  deleteAccount?: string;
};
/** A server account kept in the profile: who, where it syncs and how many changes wait for it. */
export type StoredAccount = { user: User; origin: string; pending: number };
export type ProfileSummary = Pick<ProfileRecord, "generation" | "selection"> & { loaded: boolean; pending: number; notice?: string };
export type ProfileProductRequest = {
  epoch: string;
  method: string;
  path: string;
  read: boolean;
  id?: string;
  authoredAt: string;
  body?: unknown;
  taskChanges: boolean;
};
export type ProfileProductResult = {
  status: number;
  body: unknown;
  summary: ProfileSummary;
  committed?: boolean;
};

/** `advanced` says whether marking the operation as sent created a new generation. */
export type ProfileClaim = { operation?: Operation; advanced: boolean; summary: ProfileSummary };

export type ProfileReconcileUpdate = Omit<ReplicaUpdate, "removed"> & { removed?: readonly string[] };
export type ProfileReconcileResult =
  | { applied: boolean; summary: ProfileSummary }
  | { conflict: true }
  | { syncError: { state: "login" | "offline" | "error"; message: string; blocked?: string; identityChanged?: boolean } };

/** Rascunho de tarefa do espaço aberto na seleção `epoch`; só neste navegador. */
export type ProfileDraftRequest = { spaceId: string; epoch: string; context: string } & (
  | { kind: "read" }
  | { kind: "write"; draft: StoredDraft }
  | { kind: "remove" }
);

export type ProfileStore = {
  read(): Promise<ProfileRecord>;
  summary?(): Promise<ProfileSummary>;
  product?(request: ProfileProductRequest): Promise<ProfileProductResult>;
  queue?(): Promise<QueueEntry[]>;
  claim?(epoch: string, done: readonly string[]): Promise<ProfileClaim>;
  reconcile?(epoch: string, update: ProfileReconcileUpdate): Promise<ProfileReconcileResult>;
  commit(generation: number, update: ProfileUpdate): Promise<boolean>;
  draft?(request: ProfileDraftRequest): Promise<StoredDraft | null>;
};

export function accountReplica(record: ProfileRecord) {
  return record.selection.space.kind === "account" ? record.data as Replica | undefined : undefined;
}

export function localSpace(record: ProfileRecord) {
  return record.selection.space.kind === "local" ? record.data as LocalSpace | undefined : undefined;
}
