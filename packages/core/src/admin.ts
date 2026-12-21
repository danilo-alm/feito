import type { AccountLimits } from "./types";

/** Limits an account does not take from its group. An absent key follows the group. */
export type LimitOverrides = Partial<AccountLimits>;
export type LimitName = keyof AccountLimits;
export const LIMIT_NAMES = ["attachments", "storageBytes", "fileBytes", "mcp", "publicLinks"] as const satisfies readonly LimitName[];

/** A null name is the group every installation starts with. The interface shows it translated. */
export type LimitGroup = AccountLimits & { id: string; name: string | null; isDefault: boolean };

export type AdminAccount = {
  id: string;
  email: string;
  enabled: boolean;
  admin: boolean;
  groupId: string;
  overrides: LimitOverrides;
  createdAt: string;
  createdBy: string | null;
  lastSeenAt: string | null;
  usage: { bytes: number; attachments: number; publicLinks: number };
};

export type AdminInvite = {
  id: string; email: string | null; groupId: string; createdAt: string; expiresAt: string; expired: boolean;
};

export type AdminOverview = {
  accounts: AdminAccount[];
  groups: LimitGroup[];
  invites: AdminInvite[];
  /** Largest file of the server configuration, which no group passes. */
  maxFileBytes: number;
  version: string;
};

export type AdminActorKind = "account" | "terminal" | "automatic";
export const ADMIN_ACTIONS = [
  "admin.opened", "admin.granted", "admin.revoked",
  "account.created", "account.joined", "account.disabled", "account.enabled", "account.deleted", "account.signed_out",
  "account.password_set", "account.group", "account.limits",
  "invite.created", "invite.renewed", "invite.cancelled", "invite.expired",
  "password_link.created", "password_link.used", "password_link.expired",
  "group.created", "group.renamed", "group.limits", "group.default", "group.deleted",
] as const;
export type AdminAction = (typeof ADMIN_ACTIONS)[number];

export type LimitValue = boolean | number | null;
/** One limit that changed. `follows` means it went back to the value of the group. */
export type LimitChange = { limit: LimitName; from: LimitValue; to: LimitValue; follows?: boolean };
/** Group names are kept as they were. Null is the group that starts without a name. */
export type AdminEventDetails = { from?: string | null; to?: string | null; group?: string | null; change?: LimitChange };

export type AdminEvent = {
  id: number; at: string; actorKind: AdminActorKind; actor: string | null;
  action: AdminAction; target: string | null; details: AdminEventDetails;
};

export type AdminAccountDetail = { sessions: number; mcpKeys: number; events: AdminEvent[]; eventCount: number };
export const ACCOUNT_EVENTS_PAGE = 8;
export type AdminEventPage = { events: AdminEvent[]; total: number };
/** `next` continues the search, or null at the end. */
export type AdminHistory = { events: AdminEvent[]; next: string | null };
export const ADMIN_EVENT_FILTERS = ["accounts", "links", "limits", "admin"] as const;
export type AdminEventFilter = (typeof ADMIN_EVENT_FILTERS)[number];

/** The token is only returned here. */
export type AdminLink = { id: string; token: string; email: string | null; expiresAt: string };

export type AdminInstallation = {
  version: string;
  /** Null when GitHub did not answer. */
  release: { version: string; url: string; newer: boolean; checkedAt: string } | null;
  database: { version: string; bytes: number };
  storage: boolean;
  /** Null when the backup service never finished one here. */
  backupAt: string | null;
};

/** What a link shows before it is used. */
export type AccountLinkInfo = { kind: "invite" | "password"; email: string | null; createdBy: string };

export function effectiveLimits(group: AccountLimits, overrides: LimitOverrides, maxFileBytes: number): AccountLimits {
  const { attachments, storageBytes, fileBytes, mcp, publicLinks } = { ...group, ...overrides };
  return { attachments, storageBytes, fileBytes: Math.min(fileBytes ?? maxFileBytes, maxFileBytes), mcp, publicLinks };
}
