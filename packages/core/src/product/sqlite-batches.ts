import type { ImportReceipt, User } from "../types";
import type { LocalChanges, TouchedRecords } from "./changeset";
import type { Workspace } from "./local-workspace";
import type { Operation, QueueUpdate, Replica } from "./replica";

/** Identity and revision captured with the working rows used to evaluate a command. */
export type SQLiteSelection = {
  spaceId: string;
  epoch: string;
  generation: number;
};

/** The next operation to send. `advanced` says whether marking it as sent created the generation. */
export type SQLiteClaim = { generation: number; operation: Operation; advanced: boolean };

export type SQLiteChangesCommit = {
  selection: SQLiteSelection;
  changes: LocalChanges;
  queue?: QueueUpdate;
  touched?: TouchedRecords;
};

export type SQLiteChangesResult = { generation: number } | "conflict" | "duplicate";


/** Source data for a one-time import into a new, empty SQLite file. */
export type SQLiteProfile = {
  selection: {
    generation: number;
    epoch: string;
    spaceId?: string;
    currentServerId?: string;
    discoverSession: boolean;
    revokeSession?: string;
  };
  local?: {
    id: string;
    workspace: Workspace;
    imports?: Record<string, { binding: string; result: ImportReceipt }>;
  };
  accountWithoutReplica?: { id: string; origin: string; user: User };
  remotes: (Replica & { id: string; origin: string; order?: number })[];
};
