import "server-only";
import { sql, type SQLWrapper } from "drizzle-orm";
import {
  bigint, boolean, check, customType, foreignKey, index, integer, jsonb, pgPolicy, pgSchema,
  primaryKey, smallint, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

import type { ImportCounts } from "@/validation/portability";
import type { AdminAction, AdminActorKind, AdminEventDetails, LimitOverrides } from "@feito/core/admin";
import type { PasswordNotice } from "@feito/core/types";
import type { DesktopJournalReferences } from "./desktop-journal";
import type { PreferenceClocks, TaskFieldClocks } from "./desktop-sync";

export const identity = pgSchema("identity");
export const domain = pgSchema("domain");

const timestampUtc = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/**
 * What a set of accounts may use. A null size has no limit of its own; a file never passes the
 * maximum of the server configuration. The group of the installation starts without a name, and the
 * interface shows it translated.
 */
export const limitGroup = identity.table("limit_group", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name"),
  isDefault: boolean("is_default").notNull().default(false),
  attachments: boolean("attachments").notNull().default(true),
  storageBytes: bigint("storage_bytes", { mode: "number" }),
  fileBytes: bigint("file_bytes", { mode: "number" }),
  mcp: boolean("mcp").notNull().default(true),
  publicLinks: boolean("public_links").notNull().default(true),
  createdAt: timestampUtc("created_at").notNull().defaultNow(),
}, (row) => [
  uniqueIndex("limit_group_name").on(sql`lower(${row.name})`),
  uniqueIndex("limit_group_default").on(row.isDefault).where(sql`${row.isDefault}`),
  check("limit_group_sizes", sql`${row.storageBytes} > 0 AND ${row.fileBytes} > 0`),
]);

export const user = identity.table("user", {
  id: uuid("id").primaryKey(),
  tenantId: uuid("tenant_id").notNull().defaultRandom().unique(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  enabled: boolean("enabled").notNull().default(true),
  mustChangePassword: boolean("must_change_password").notNull().default(true),
  /** Preferences of the workspace created on first access. Later changes live in the encrypted preferences. */
  credentialRevision: integer("credential_revision").notNull().default(1),
  isAdmin: boolean("is_admin").notNull().default(false),
  /** Null follows the group for new accounts. */
  groupId: uuid("group_id").references(() => limitGroup.id),
  /** Only the limits this account does not take from its group. */
  limitOverrides: jsonb("limit_overrides").$type<LimitOverrides>().notNull().default({}),
  /** E-mail of who invited the account. */
  createdBy: text("created_by"),
  /** Set when a link from an administrator changed the password, until the person sees the notice. */
  passwordNotice: jsonb("password_notice").$type<PasswordNotice>(),
  createdAt: timestampUtc("created_at").notNull(),
  updatedAt: timestampUtc("updated_at").notNull(),
}, (row) => [check("canonical_email", sql`${row.email} = lower(btrim(${row.email}))`)]);

export const account = identity.table("account", {
  id: uuid("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: uuid("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestampUtc("access_token_expires_at"),
  refreshTokenExpiresAt: timestampUtc("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestampUtc("created_at").notNull(),
  updatedAt: timestampUtc("updated_at").notNull(),
}, (row) => [uniqueIndex("account_credential_unique").on(row.userId, row.providerId)]);

export const session = identity.table("session", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  expiresAt: timestampUtc("expires_at").notNull(),
  token: text("token").notNull().unique(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: timestampUtc("created_at").notNull(),
  updatedAt: timestampUtc("updated_at").notNull(),
  /** Until when this session may use the administration, after confirming the password. */
  adminUntil: timestampUtc("admin_until"),
}, (row) => [index("session_user_idx").on(row.userId)]);

/** Kept apart from the account so that recording an access never waits for its lock. */
export const accountActivity = identity.table("account_activity", {
  userId: uuid("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  lastSeenAt: timestampUtc("last_seen_at").notNull(),
});

/** Invitations and new-password links. Only the hash of the token is stored, and using a link removes it. */
export const accountLink = identity.table("account_link", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind").$type<"invite" | "password">().notNull(),
  tokenHash: bytea("token_hash").notNull().unique(),
  /** Account of a password link. */
  userId: uuid("user_id").references(() => user.id, { onDelete: "cascade" }),
  /** E-mail of an invitation, or null when the person chooses it. */
  email: text("email"),
  groupId: uuid("group_id").references(() => limitGroup.id),
  createdBy: text("created_by").notNull(),
  createdAt: timestampUtc("created_at").notNull().defaultNow(),
  expiresAt: timestampUtc("expires_at").notNull(),
  expiryRecorded: boolean("expiry_recorded").notNull().default(false),
}, (row) => [
  uniqueIndex("account_link_invite_email").on(row.email).where(sql`${row.kind} = 'invite'`),
  uniqueIndex("account_link_password_user").on(row.userId).where(sql`${row.kind} = 'password'`),
  check("account_link_kind", sql`(${row.kind} = 'invite' AND ${row.userId} IS NULL) OR (${row.kind} = 'password' AND ${row.userId} IS NOT NULL)`),
  check("account_link_hash_size", sql`octet_length(${row.tokenHash}) = 32`),
]);

/** What was done in the administration. Has no foreign keys: the record outlives the account. */
export const adminEvent = identity.table("admin_event", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  at: timestampUtc("at").notNull().defaultNow(),
  actorKind: text("actor_kind").$type<AdminActorKind>().notNull(),
  actor: text("actor"),
  action: text("action").$type<AdminAction>().notNull(),
  targetId: uuid("target_id"),
  target: text("target"),
  /** Link of the event, to give an invitation to the account it creates. */
  linkId: uuid("link_id"),
  details: jsonb("details").$type<AdminEventDetails>().notNull().default({}),
}, (row) => [
  index("admin_event_at_idx").on(row.at.desc(), row.id.desc()),
  index("admin_event_target_idx").on(row.targetId, row.at.desc()),
  check("admin_event_actor", sql`${row.actorKind} IN ('account', 'terminal', 'automatic')`),
]);

/** One row, written by the backup service when it finishes. */
export const backupStatus = identity.table("backup_status", {
  id: boolean("id").primaryKey().default(true),
  finishedAt: timestampUtc("finished_at").notNull(),
}, (row) => [check("backup_status_single", sql`${row.id}`)]);

/** Keys that let an assistant use the account over MCP. Only the hash of the secret is stored. */
export const mcpKey = identity.table("mcp_key", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  secretHash: bytea("secret_hash").notNull().unique(),
  createdAt: timestampUtc("created_at").notNull().defaultNow(),
  lastUsedAt: timestampUtc("last_used_at"),
}, (row) => [
  index("mcp_key_user_idx").on(row.userId),
  check("mcp_key_hash_size", sql`octet_length(${row.secretHash}) = 32`),
]);

export const verification = identity.table("verification", {
  id: uuid("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestampUtc("expires_at").notNull(),
  createdAt: timestampUtc("created_at").notNull(),
  updatedAt: timestampUtc("updated_at").notNull(),
}, (row) => [index("verification_identifier_idx").on(row.identifier)]);

export const loginLimits = identity.table("login_limits", {
  key: text("key").primaryKey(),
  attempts: integer("attempts").notNull(),
  expiresAt: timestampUtc("expires_at").notNull(),
}, (row) => [index("login_limits_expiry_idx").on(row.expiresAt)]);

export const authSchema = { user, account, session, verification };

const tenantPolicy = (tenantId: SQLWrapper) => {
  const scope = sql`${tenantId} = domain.current_tenant()`;
  return pgPolicy("tenant_scope", { to: "feito_app", using: scope, withCheck: scope });
};

export const tenants = domain.table("tenants", {
  id: uuid("id").primaryKey(),
  activeDekVersion: integer("active_dek_version").notNull().default(1),
  productRevision: integer("product_revision").notNull().default(0),
  /** Days after completion when the attachments of a task leave. Null keeps them. Not content, so in the clear. */
  attachmentRetentionDays: smallint("attachment_retention_days"),
  /** The account was deleted, and the tenant only waits for the storage to drop its last objects. */
  closedAt: timestamp("closed_at", { withTimezone: true }),
}, (row) => [
  tenantPolicy(row.id),
  check("tenant_attachment_retention", sql`${row.attachmentRetentionDays} IN (30, 90, 180, 365)`),
  // The table owner runs the function that lists accounts for the storage jobs.
  pgPolicy("storage_owner", { for: "select", to: "feito_migrator", using: sql`true` }),
]).enableRLS();

const cipherColumns = () => ({
  nonce: bytea("nonce").notNull(),
  tag: bytea("tag").notNull(),
  ciphertext: bytea("ciphertext").notNull(),
});

export const tenantKeys = domain.table("tenant_keys", {
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
  version: integer("version").notNull(),
  kekVersion: integer("kek_version").notNull(),
  ...cipherColumns(),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.version] }),
  check("key_versions_positive", sql`${row.version} > 0 AND ${row.kekVersion} > 0`),
  check("wrapped_key_lengths", sql`octet_length(${row.nonce}) = 12 AND octet_length(${row.tag}) = 16 AND octet_length(${row.ciphertext}) = 32`),
  tenantPolicy(row.tenantId),
]).enableRLS();

export const dekUsage = domain.table("dek_usage", {
  tenantId: uuid("tenant_id").notNull(),
  dekVersion: integer("dek_version").notNull(),
  invocations: integer("invocations").notNull(),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.dekVersion] }),
  foreignKey({ columns: [row.tenantId, row.dekVersion], foreignColumns: [tenantKeys.tenantId, tenantKeys.version] }),
  check("dek_usage_budget", sql`${row.invocations} >= 0 AND ${row.invocations} < 16777216`),
  tenantPolicy(row.tenantId),
]).enableRLS();

const payloadColumns = () => ({
  dekVersion: integer("dek_version").notNull(),
  payloadVersion: integer("payload_version").notNull(),
  revision: integer("revision").notNull(),
  ...cipherColumns(),
});

export const preferences = domain.table("preferences", {
  tenantId: uuid("tenant_id").primaryKey(),
  ...payloadColumns(),
}, (row) => [
  foreignKey({ columns: [row.tenantId, row.dekVersion], foreignColumns: [tenantKeys.tenantId, tenantKeys.version] }),
  tenantPolicy(row.tenantId),
]).enableRLS();

export const projects = domain.table("projects", {
  tenantId: uuid("tenant_id").notNull(),
  id: uuid("id").notNull(),
  isInbox: boolean("is_inbox").notNull(),
  ...payloadColumns(),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.id] }),
  uniqueIndex("project_inbox_unique").on(row.tenantId).where(sql`${row.isInbox}`),
  foreignKey({ columns: [row.tenantId, row.dekVersion], foreignColumns: [tenantKeys.tenantId, tenantKeys.version] }),
  tenantPolicy(row.tenantId),
]).enableRLS();

export const projectShares = domain.table("project_shares", {
  tenantId: uuid("tenant_id").notNull(),
  projectId: uuid("project_id").notNull(),
  token: uuid("token").notNull().unique(),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.projectId] }),
  foreignKey({ columns: [row.tenantId, row.projectId], foreignColumns: [projects.tenantId, projects.id] })
    .onDelete("cascade"),
  tenantPolicy(row.tenantId),
  pgPolicy("public_link", {
    for: "select", to: "feito_app",
    using: sql`domain.current_tenant() IS NULL AND ${row.token}::text = current_setting('feito.project_share_token', true)`,
  }),
  // The table owner runs the function that counts the public links of each account.
  pgPolicy("usage_owner", { for: "select", to: "feito_migrator", using: sql`true` }),
]).enableRLS();

export const sections = domain.table("sections", {
  tenantId: uuid("tenant_id").notNull(),
  projectId: uuid("project_id").notNull(),
  id: uuid("id").notNull(),
  ...payloadColumns(),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.id] }),
  uniqueIndex("section_project_identity").on(row.tenantId, row.projectId, row.id),
  foreignKey({ columns: [row.tenantId, row.projectId], foreignColumns: [projects.tenantId, projects.id] })
    .onDelete("cascade"),
  foreignKey({ columns: [row.tenantId, row.dekVersion], foreignColumns: [tenantKeys.tenantId, tenantKeys.version] }),
  tenantPolicy(row.tenantId),
]).enableRLS();

export const tasks = domain.table("tasks", {
  tenantId: uuid("tenant_id").notNull(),
  id: uuid("id").notNull(),
  projectId: uuid("project_id").notNull(),
  sectionId: uuid("section_id"),
  parentId: uuid("parent_id"),
  occurrenceId: uuid("occurrence_id"),
  ...payloadColumns(),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.id] }),
  uniqueIndex("task_project_identity").on(row.tenantId, row.projectId, row.id),
  index("task_parent_idx").on(row.tenantId, row.parentId),
  index("task_section_idx").on(row.tenantId, row.projectId, row.sectionId),
  check("task_not_own_parent", sql`${row.parentId} IS DISTINCT FROM ${row.id}`),
  foreignKey({ columns: [row.tenantId, row.projectId], foreignColumns: [projects.tenantId, projects.id] }),
  foreignKey({ columns: [row.tenantId, row.projectId, row.sectionId], foreignColumns: [sections.tenantId, sections.projectId, sections.id] }),
  foreignKey({
    name: "task_parent_in_project",
    columns: [row.tenantId, row.projectId, row.parentId],
    foreignColumns: [row.tenantId, row.projectId, row.id],
  }).onDelete("cascade"),
  foreignKey({ columns: [row.tenantId, row.dekVersion], foreignColumns: [tenantKeys.tenantId, tenantKeys.version] }),
  tenantPolicy(row.tenantId),
]).enableRLS();

export const labels = domain.table("labels", {
  tenantId: uuid("tenant_id").notNull(),
  id: uuid("id").notNull(),
  ...payloadColumns(),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.id] }),
  foreignKey({ columns: [row.tenantId, row.dekVersion], foreignColumns: [tenantKeys.tenantId, tenantKeys.version] }),
  tenantPolicy(row.tenantId),
]).enableRLS();

export const completedOccurrences = domain.table("completed_occurrences", {
  tenantId: uuid("tenant_id").notNull(),
  taskId: uuid("task_id").notNull(),
  occurrenceId: uuid("occurrence_id").notNull(),
  ...payloadColumns(),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.taskId, row.occurrenceId] }),
  foreignKey({ name: "occurrence_task", columns: [row.tenantId, row.taskId], foreignColumns: [tasks.tenantId, tasks.id] })
    .onDelete("cascade"),
  foreignKey({ name: "occurrence_dek", columns: [row.tenantId, row.dekVersion],
    foreignColumns: [tenantKeys.tenantId, tenantKeys.version] }),
  tenantPolicy(row.tenantId),
]).enableRLS();

export const taskComments = domain.table("task_comments", {
  tenantId: uuid("tenant_id").notNull(),
  id: uuid("id").notNull(),
  taskId: uuid("task_id").notNull(),
  ...payloadColumns(),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.id] }),
  index("task_comment_task_idx").on(row.tenantId, row.taskId),
  foreignKey({ name: "task_comment_task", columns: [row.tenantId, row.taskId], foreignColumns: [tasks.tenantId, tasks.id] })
    .onDelete("cascade"),
  foreignKey({ name: "task_comment_dek", columns: [row.tenantId, row.dekVersion],
    foreignColumns: [tenantKeys.tenantId, tenantKeys.version] }),
  tenantPolicy(row.tenantId),
]).enableRLS();

/** `active` is plain so a start can end the running session without decrypting the history. */
export const focusSessions = domain.table("focus_sessions", {
  tenantId: uuid("tenant_id").notNull(),
  id: uuid("id").notNull(),
  active: boolean("active").notNull(),
  ...payloadColumns(),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.id] }),
  index("focus_session_active_idx").on(row.tenantId).where(sql`${row.active}`),
  foreignKey({ name: "focus_session_dek", columns: [row.tenantId, row.dekVersion],
    foreignColumns: [tenantKeys.tenantId, tenantKeys.version] }),
  tenantPolicy(row.tenantId),
]).enableRLS();

export const taskAttachments = domain.table("task_attachments", {
  tenantId: uuid("tenant_id").notNull(),
  id: uuid("id").notNull(),
  taskId: uuid("task_id").notNull(),
  objectKey: uuid("object_key").notNull(),
  /**
   * Size of the original file, in the clear like the size of its object in the storage. Filled
   * from the storage for attachments sent before the column existed.
   */
  sizeBytes: bigint("size_bytes", { mode: "number" }),
  ...payloadColumns(),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.id] }),
  index("task_attachment_task_idx").on(row.tenantId, row.taskId),
  foreignKey({ name: "task_attachment_task", columns: [row.tenantId, row.taskId], foreignColumns: [tasks.tenantId, tasks.id] })
    .onDelete("cascade"),
  foreignKey({ name: "task_attachment_dek", columns: [row.tenantId, row.dekVersion],
    foreignColumns: [tenantKeys.tenantId, tenantKeys.version] }),
  tenantPolicy(row.tenantId),
  // The table owner runs the function that lists accounts for the storage jobs.
  pgPolicy("storage_owner", { for: "select", to: "feito_migrator", using: sql`true` }),
]).enableRLS();

/**
 * Storage objects without an attachment: uploads in progress, which the insert of the attachment
 * takes off this list, and objects whose attachment was deleted, added by a trigger. The cleanup
 * removes them from the storage after `notBefore`.
 */
export const attachmentObjects = domain.table("attachment_objects", {
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
  objectKey: uuid("object_key").notNull(),
  notBefore: timestampUtc("not_before").notNull().defaultNow(),
  attempts: integer("attempts").notNull().default(0),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.objectKey] }),
  index("attachment_object_due_idx").on(row.notBefore),
  tenantPolicy(row.tenantId),
  // The table owner runs the trigger and the function that lists accounts with due objects.
  pgPolicy("cleanup_owner", { to: "feito_migrator", using: sql`true`, withCheck: sql`true` }),
]).enableRLS();

export const taskLabels = domain.table("task_labels", {
  tenantId: uuid("tenant_id").notNull(),
  taskId: uuid("task_id").notNull(),
  labelId: uuid("label_id").notNull(),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.taskId, row.labelId] }),
  index("task_label_idx").on(row.tenantId, row.labelId, row.taskId),
  foreignKey({ columns: [row.tenantId, row.taskId], foreignColumns: [tasks.tenantId, tasks.id] }).onDelete("cascade"),
  foreignKey({ columns: [row.tenantId, row.labelId], foreignColumns: [labels.tenantId, labels.id] }).onDelete("cascade"),
  tenantPolicy(row.tenantId),
]).enableRLS();

export const importOperations = domain.table("import_operations", {
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
  operationId: uuid("operation_id").notNull(),
  fingerprint: bytea("fingerprint").notNull(),
  summary: jsonb("summary").$type<ImportCounts>().notNull(),
  /** Backup task IDs and the IDs they received, returned again when the operation repeats. */
  // Where each backup task went. Imports from other apps move no backup tasks and leave it empty.
  taskIds: jsonb("task_ids").$type<Record<string, string>>(),
  createdAt: timestampUtc("created_at").notNull().defaultNow(),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.operationId] }),
  check("import_fingerprint_size", sql`octet_length(${row.fingerprint}) = 32`),
  tenantPolicy(row.tenantId),
]).enableRLS();

export const desktopOperations = domain.table("desktop_operations", {
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
  id: uuid("id").notNull(),
  fingerprint: bytea("fingerprint").notNull(),
  ignoredReason: text("ignored_reason"),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.id] }),
  check("desktop_fingerprint_size", sql`octet_length(${row.fingerprint}) = 32`),
  tenantPolicy(row.tenantId),
]).enableRLS();

export const desktopTaskClocks = domain.table("desktop_task_clocks", {
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
  taskId: uuid("task_id").notNull(),
  clocks: jsonb("clocks").$type<TaskFieldClocks>().notNull(),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.taskId] }),
  tenantPolicy(row.tenantId),
]).enableRLS();

export const desktopPreferenceClocks = domain.table("desktop_preference_clocks", {
  tenantId: uuid("tenant_id").primaryKey().references(() => tenants.id),
  clocks: jsonb("clocks").$type<PreferenceClocks>().notNull(),
}, (row) => [tenantPolicy(row.tenantId)]).enableRLS();

export const desktopJournal = domain.table("desktop_journal", {
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id),
  revision: integer("revision").notNull(),
  references: jsonb("references").$type<DesktopJournalReferences>().notNull(),
}, (row) => [
  primaryKey({ columns: [row.tenantId, row.revision] }),
  tenantPolicy(row.tenantId),
]).enableRLS();

export const cryptoOps = pgSchema("crypto_ops");
export const kekUsage = cryptoOps.table("kek_usage", {
  version: integer("version").primaryKey(),
  invocations: integer("invocations").notNull(),
}, (row) => [
  check("kek_usage_budget", sql`${row.version} > 0 AND ${row.invocations} >= 0 AND ${row.invocations} < 16777216`),
]);
