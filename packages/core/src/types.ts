// Tipos de resposta da API /api/v1 (docs/02-backend-endpoints.md, seção 2).
import type { FocusScope, FocusSegment, FocusSettings } from "./validation/focus";
import type { ProjectColor, ProjectIcon } from "./validation/project-style";

export type Priority = 1 | 2 | 3 | 4;
export type Frequency = "daily" | "weekly" | "weekdays" | "monthly" | "yearly";
/** Every 1 unit, counted from the scheduled date and without an end, unless set otherwise. */
export type RecurrenceOptions = { interval?: number; basis?: "scheduled" | "completion"; endsAtDeadline?: boolean };
/** What a list shows of a series: how often it repeats. */
export type RecurrenceSummary = { frequency: Frequency; interval?: number; basis?: "completion" };
export type Theme = "light" | "dark" | "system";
// Temas com nome: o modo (Theme) escolhe entre o tema claro e o escuro das preferências.
export const LIGHT_THEMES = [
  "feito-light", "github-light", "catppuccin-latte", "one-light", "ayu-light", "everforest-light", "gruvbox-light",
  "rose-pine-dawn", "solarized-light",
] as const;
export const DARK_THEMES = [
  "feito-dark", "feito-darker", "feito-black", "github-dark", "catppuccin-mocha", "catppuccin-macchiato", "monokai-pro-spectrum",
  "dracula",
  "nord", "tokyo-night", "night-owl", "ayu-mirage", "kanagawa-wave", "everforest-dark", "gruvbox-dark", "one-dark",
  "rose-pine", "solarized-dark", "material-oceanic", "palenight", "nightfox", "winter-is-coming", "cobalt2",
  "shades-of-purple", "synthwave-84",
] as const;
export type LightTheme = typeof LIGHT_THEMES[number];
export type DarkTheme = typeof DARK_THEMES[number];
/** Cores de destaque dos temas do Feito; verde é o padrão. */
export const ACCENTS = [
  "green", "teal", "mint", "lime", "cyan", "sky", "blue", "indigo", "violet", "lavender",
  "purple", "magenta", "pink", "red", "coral", "orange", "terracotta", "amber", "yellow", "graphite",
] as const;
export type PresetAccent = (typeof ACCENTS)[number];
export type HexAccent = `#${string}`;
export type Accent = PresetAccent | HexAccent;
export const isHexAccent = (value: unknown): value is HexAccent =>
  typeof value === "string" && value.length === 7 && /^#[0-9a-f]{6}$/i.test(value);
export type Layout = "list" | "board" | "calendar" | "table";
export type SortMode = "manual" | "date" | "priority";

export type Origin = {
  projectName: string;
  isInbox: boolean;
  sectionName: string | null;
  parentTitle: string | null;
};

export type TaskItem = {
  id: string;
  revision: number;
  title: string;
  descriptionExcerpt: string | null;
  priority: Priority;
  status: "active" | "completed";
  completedAt: string | null;
  dueDate: string | null;
  dueTime: string | null;
  /** Minutes the task takes from its time. Only a task with a time has one. */
  durationMinutes: number | null;
  /** Last day to finish the task. Today and Upcoming list it by the earlier of this and the due date. */
  deadline: string | null;
  overdue: boolean;
  recurrence: RecurrenceSummary | null;
  recurrenceRule?: RecurrenceRule | null;
  occurrenceId: string | null;
  projectId: string;
  sectionId: string | null;
  parentId: string | null;
  childIds: string[];
  subtasks: { total: number; completed: number };
  labels: { id: string; name: string }[];
  /** Attachments of this task. Load them with `GET /tasks/{id}/attachments`. */
  attachmentCount: number;
  origin?: Origin;
};

export type RecurrenceRule = {
  frequency: Frequency;
  anchorDate: string;
  time: string | null;
  nominalDate: string;
  /** Absent for every 1 unit. */
  interval?: number;
  /** Absent when the series follows the scheduled date. */
  basis?: "completion";
  /** The series stops after the last occurrence on or before the deadline. */
  endsAtDeadline?: true;
};

export type TaskDetail = TaskItem & {
  description: string;
  createdAt: string;
  recurrenceRule: RecurrenceRule | null;
  children: TaskItem[];
  /** Comments on this task. Load them with `GET /tasks/{id}/comments`. */
  commentCount: number;
};

/**
 * Comment on a task. Accounts have a single user, so the author is always the account owner
 * (`Me.user`); local workspaces have no account.
 */
export type TaskComment = {
  id: string;
  taskId: string;
  revision: number;
  body: string;
  createdAt: string;
  /** Instant of the latest edit, or null when never edited. */
  editedAt: string | null;
};

/** Comments of one task, oldest first. */
export type TaskComments = { comments: TaskComment[] };

/** How the interface can present an attachment. The server derives it from the content type. */
export type AttachmentKind = "image" | "audio" | "video" | "file";

/** File attached to a task. Read the bytes from `GET /attachments/{id}/content`. */
export type TaskAttachment = {
  id: string;
  taskId: string;
  name: string;
  contentType: string;
  kind: AttachmentKind;
  /** Size of the original file in bytes. */
  size: number;
  /** Duration informed by the client for audio and video, or null. */
  durationMs: number | null;
  /** Small JPEG of an image in base64, made by the client, or null until it arrives. */
  thumbnail: string | null;
  createdAt: string;
  revision: number;
  /** Only in the desktop app, for server attachments. The API never sends it. */
  copy?: {
    /** The file is on this computer. */
    stored: boolean;
    /** The file was added here and has not reached the server. */
    pending: boolean;
    /** Why the server refused a pending file. */
    error?: string;
  };
};

/** Attachments of one task, oldest first, with the limits of this installation. */
export type TaskAttachments = {
  attachments: TaskAttachment[]; maxBytes: number; maxPerTask: number;
  /** The administration turned off new attachments for this account. */
  disabled?: boolean;
  /** Only in the desktop app: the server did not answer and the list is what this computer knows. */
  offline?: boolean;
};

/** Days after completion when the server removes the attachments of a task. */
export const ATTACHMENT_RETENTION_DAYS = [30, 90, 180, 365] as const;
export type AttachmentRetentionDays = (typeof ATTACHMENT_RETENTION_DAYS)[number];

/** An attachment in the storage summary, with the task it belongs to. */
export type StoredAttachment = {
  id: string; taskId: string; name: string; size: number; taskTitle: string; completedAt: string | null;
};

/**
 * Space taken by the attachments of the account, in bytes of the original files. `measuring` counts
 * attachments whose size the server is still reading from the storage, left out of the sums.
 */
export type AttachmentStorage = {
  bytes: number; count: number; taskCount: number;
  open: number; completed: number; archived: number; measuring: number;
  largest: StoredAttachment[];
  retentionDays: AttachmentRetentionDays | null;
  /** Space the account may use, or null without a limit. */
  limitBytes: number | null;
  /** False when the administration turned off new attachments. */
  allowed: boolean;
};

/**
 * Attachments of tasks completed `olderThanDays` days or more before today, in the account's time
 * zone. Recurring tasks and archived projects stay out.
 */
export type AttachmentRemovalPreview = {
  olderThanDays: AttachmentRetentionDays; count: number; bytes: number; taskCount: number; largest: StoredAttachment[];
};
export type AttachmentRemoval = { count: number; bytes: number };

export type NamedDetails = { name: string; description: string };
export type Section = NamedDetails & { id: string; revision: number; taskCount: number };
export type ProjectView = {
  layout: Layout; sortMode: SortMode; showCompleted: boolean;
};

export type ProjectStyle = { color: ProjectColor | null; icon: ProjectIcon };
export type ProjectDetails = NamedDetails & ProjectStyle;

export type ProjectSummary = ProjectDetails & {
  id: string;
  revision: number;
  defaultSectionName: string | null;
  /** Parent project shown in the sidebar, or null at the top level. */
  parentId: string | null;
  isInbox: boolean;
  status: "active" | "archived";
  activeCount: number;
};

export type ProjectPage = {
  referenceDate: string;
  project: Omit<ProjectSummary, "parentId"> & { view: ProjectView };
  sections: Section[];
  groups: { sectionId: string | null; rootIds: string[] }[];
  tasks: TaskItem[];
};

export type Label = { id: string; revision: number; name: string; activeCount: number };
export type Locale = "pt-BR" | "pt-PT" | "en" | "es" | "fr" | "it" | "de" | "ja" | "pl" | "zh";
export type TimeFormat = "12h" | "24h";
/** Avatares pré-feitos do perfil: os mascotes e os ícones. */
export const AVATARS = ["broto", "novelo", "castanha", "pipoca", "picole", "tux", "livros", "codigo", "computador", "terminal", "cafe", "planta", "musica", "camera", "lua"] as const;
export type Avatar = (typeof AVATARS)[number];
// Ausente nos documentos anteriores à internacionalização: usar o idioma padrão.
export type Preferences = {
  timezone: string; theme: Theme; locale?: Locale; todayLayout?: Layout; upcomingLayout?: Layout;
  // Ausentes: Feito Claro, Feito Escuro e destaque verde.
  lightTheme?: LightTheme; darkTheme?: DarkTheme; accent?: Accent;
  // Hoje abre na Agenda, a menos que seja false (escolheu-se outro layout, guardado em todayLayout).
  todayTimeline?: boolean;
  timeFormat?: TimeFormat; // Padrão: 24h.
  // Perfil: nome, como prefere ser chamado e avatar. Vazios ou ausentes, a saudação não usa nome.
  displayName?: string; nickname?: string; avatar?: Avatar;
};
export type User = { id: string; email: string };

/** Key for assistants that use the account over MCP. The secret is only returned on creation. */
export type McpKey = { id: string; name: string; createdAt: string; lastUsedAt: string | null };
export type CreatedMcpKey = McpKey & { secret: string };

/** What the account may use, already combined from its group and its exceptions. A null size has no limit. */
export type AccountLimits = {
  attachments: boolean; storageBytes: number | null; fileBytes: number | null; mcp: boolean; publicLinks: boolean;
};
/** Someone chose a new password with a link created by `by`. */
export type PasswordNotice = { by: string; at: string };

/** Local spaces have no administration, limits or notice. */
export type Session = {
  user: User; mustChangePassword: boolean;
  /** The account may open the administration of this server. */
  admin?: boolean; limits?: AccountLimits; passwordNotice?: PasswordNotice | null;
};
export type Me = Session & { preferences: Preferences; inboxProjectId: string; referenceDate: string };

export type Navigation = {
  inbox: { projectId: string; activeCount: number };
  todayCount: number;
  projects: ProjectSummary[];
  archivedCount: number;
  labels: Label[];
  referenceDate: string;
};

export type TodayView = {
  referenceDate: string;
  timezone: string;
  overdue: TaskItem[];
  today: TaskItem[];
  completedToday?: TaskItem[];
};

export type UpcomingView = {
  referenceDate: string;
  start: string;
  days: { date: string; tasks: TaskItem[] }[];
};

/** Project of a completion report. Archived projects appear here and not in the navigation. */
export type HistoryProject = ProjectStyle & { id: string; name: string; isInbox: boolean; archived: boolean };
/** Completions of one project on one civil day. `recurring` is the part that came from recurring tasks. */
export type ActivityDay = { date: string; projectId: string; count: number; recurring: number };
export type Activity = {
  referenceDate: string;
  timezone: string;
  /** Monday, 52 weeks before the current week. */
  start: string;
  projects: HistoryProject[];
  days: ActivityDay[];
};

export type CompletedEntry = {
  taskId: string;
  /** Set when the entry is one occurrence of a recurring task. */
  occurrenceId: string | null;
  title: string;
  projectId: string;
  date: string;
  completedAt: string;
  /** Current rule of the task. An occurrence keeps counting as recurring after the rule is removed. */
  recurrence: RecurrenceSummary | null;
  postponed: number;
};
/** Most recent first. */
export type CompletedPage = { referenceDate: string; timezone: string; from: string; to: string; entries: CompletedEntry[] };

export type PostponedTask = { task: TaskItem; postponements: { from: string; to: string; at: string }[] };
/** Open tasks moved to a later day at least twice, the most postponed first. */
export type PostponedPage = { referenceDate: string; tasks: PostponedTask[] };

/** `pending` is the open occurrence. A daily task has one slot per day; the others, one per occurrence. */
export type HistorySlot = {
  date: string;
  state: "done" | "late" | "missed" | "pending";
  completedAt: string | null;
  daysLate: number;
};
export type TaskHistory = {
  referenceDate: string;
  timezone: string;
  start: string;
  frequency: Frequency | null;
  slots: HistorySlot[];
};

export type SearchDate =
  | { kind: "today" | "overdue" | "none" }
  | { kind: "range"; from: string; to: string };

export type SearchInput = {
  text?: string;
  projectId?: string;
  labelId?: string;
  priority?: Priority;
  date?: SearchDate;
  includeCompleted?: boolean;
  order?: "relevance";
  cursor?: string;
  limit?: number;
};

export type Page<T> = { referenceDate: string; nextCursor: string | null } & T;
export type SearchTask = TaskItem & { descriptionMatch: string | null; matchRank: number };
export type SearchResult = Page<{ results: SearchTask[] }>;
export type LabelTasks = Page<{ tasks: TaskItem[] }>;

export type PositionTarget = {
  type: "position";
  projectId: string;
  sectionId: string | null;
  parentId: string | null;
  beforeId?: string;
  afterId?: string;
};
/** Manual order of projects and labels: before or after a sibling, or at the end without an anchor. */
export type OrderAnchor = { beforeId?: string; afterId?: string };
/** Project move: `parentId: null` moves to the top level, absent keeps the current parent. */
export type ProjectMove = OrderAnchor & { parentId?: string | null };

export type MoveTarget = PositionTarget | { type: "promote" };

export type MoveResponse = {
  task: TaskItem;
  groups: { projectId: string; sectionId: string | null; parentId: string | null; orderedIds: string[] }[];
};

export type CompleteResponse = { task: TaskItem; completedChildIds: string[]; alreadyProcessed: boolean };
export type ReopenResponse = { task: TaskItem; reopenedParentId: string | null };
export type UndoCompletionInput = { revision: number; occurrenceId?: string; completedChildIds: string[] };
export type UndoCompletionResponse = { task: TaskItem; reopenedChildIds: string[]; reopenedParentId: string | null };

export type CreateTask = {
  title: string;
  description?: string;
  projectId?: string;
  sectionId?: string | null;
  parentId?: string | null;
  priority?: Priority;
  dueDate?: string | null;
  dueTime?: string | null;
  durationMinutes?: number | null;
  deadline?: string | null;
  labelIds?: string[];
  recurrence?: { frequency: Frequency; anchorDate?: string; time?: string | null } & RecurrenceOptions | null;
  beforeId?: string;
  afterId?: string;
};

export type TaskState = TaskItem & {
  description?: string;
  createdAt?: string;
};

export type TaskChanges = {
  revision: number;
  rows: { before?: TaskState; after?: TaskState }[];
  groups?: MoveResponse["groups"];
};

export type TaskMutation<T> = { result: T; changes: TaskChanges };

export type EditTask = {
  revision: number;
  title?: string;
  description?: string;
  priority?: Priority;
  dueDate?: string | null;
  dueTime?: string | null;
  durationMinutes?: number | null;
  deadline?: string | null;
  labelIds?: string[];
  recurrence?: { frequency: Frequency; anchorDate: string; time?: string | null } & RecurrenceOptions | null;
  destination?: { projectId: string; sectionId: string | null };
};

export type ImportCounts = {
  projects: number;
  archivedProjects: number;
  sections: number;
  tasks: number;
  completedTasks: number;
  labels: number;
  occurrences: number;
};

/** The open space as a backup restoration sees it. */
export type RestoreDestination = {
  /** Only the Inbox, or the initial content nobody changed: the backup takes its place without a choice. */
  empty: boolean;
  /** What replacing the space removes. `projects` leaves out the Inbox. */
  projects: number;
  tasks: number;
  attachments: number;
  sharedProjects: number;
  /** Backup labels that join a label with the same name when merging. */
  matchingLabels: number;
};

/** Merging keeps what is in the space and adds the backup; replacing deletes it first. */
export type RestoreMode = "merge" | "replace";
/** Which preferences stay after the restoration. */
export type RestorePreferences = "current" | "backup";
export type RestoreOptions = { mode: RestoreMode; preferences: RestorePreferences };

export type ImportPreview = {
  schemaVersion: number | null;
  counts: ImportCounts | null;
  errors: { path: string; message: string }[];
  destination: RestoreDestination;
  previewToken: string | null;
  expiresAt: string | null;
  /** Only in the desktop app, for a backup with attachments. */
  attachments?: { count: number; size: number };
};

type ImportOutcome = { operationId: string; summary: ImportCounts };
/** `taskIds` maps each backup task ID to the ID it received, so files can follow their tasks. */
export type ImportResult = ImportOutcome & { taskIds: Record<string, string> };
/** What an import leaves behind for a repeated request: a backup also keeps where each of its tasks went. */
export type ImportReceipt = ImportOutcome & { taskIds?: Record<string, string> };

export type SourceImportProject = {
  name: string; layout: Layout; sections: number; tasks: number; subtasks: number; dated: number; recurring: number;
};

export type SourceImportPreview = {
  source: string;
  /** Projeto existente que recebe as tarefas; `null` cria projetos novos. */
  target: { id: string; name: string } | null;
  counts: ImportCounts | null;
  projects: SourceImportProject[];
  warnings: string[];
  errors: { path: string; message: string }[];
  referenceDate: string;
  previewToken: string | null;
  expiresAt: string | null;
};

/** `projectIds` só vem na primeira confirmação; repetições devolvem apenas o resumo. */
export type SourceImportResult = ImportOutcome & { projectIds?: string[] };

// ---------- Compartilhamento público ----------

export type ProjectShare = { enabled: false; token: null } | { enabled: true; token: string };

export type PublicTask = Pick<TaskItem,
  "id" | "sectionId" | "parentId" | "title" | "descriptionExcerpt" | "status" | "completedAt" | "priority"
  | "dueDate" | "dueTime" | "durationMinutes" | "deadline" | "overdue" | "recurrence" | "childIds" | "subtasks" | "labels"> & { description: string };

export type PublicProjectPage = {
  referenceDate: string;
  project: { id: string; name: string; defaultSectionName: string | null; status: "active"; view: ProjectView; activeCount: number };
  sections: { id: string; name: string; taskCount: number }[];
  groups: { sectionId: string | null; rootIds: string[] }[];
  tasks: PublicTask[];
};

// ---------- Sessões de foco ----------

/** A focus session. The timer is derived from its phases with `focusState` (`@feito/core/domain/focus`). */
export type FocusSession = {
  id: string;
  revision: number;
  scope: FocusScope;
  settings: FocusSettings;
  startedAt: string;
  endedAt: string | null;
  segments: FocusSegment[];
  note: string;
};

/** A task completed while the session ran. `planned` says whether it belongs to the session's plan. */
export type FocusCompletion = {
  taskId: string;
  occurrenceId: string | null;
  title: string;
  projectId: string;
  completedAt: string;
  planned: boolean;
  subtask: boolean;
};

export type FocusSessionSummary = FocusSession & { completions: FocusCompletion[] };

/** One session with its plan. `session` is null when the current session was requested and none is running. */
export type FocusSessionView = {
  referenceDate: string;
  timezone: string;
  session: FocusSession | null;
  projects: HistoryProject[];
  /** Planned tasks that still exist, in plan order. A project plan lists its open root tasks. */
  plan: TaskItem[];
  completions: FocusCompletion[];
};

/** Sessions started between `from` and `to`, most recent first. */
export type FocusHistory = {
  referenceDate: string;
  timezone: string;
  from: string;
  to: string;
  projects: HistoryProject[];
  sessions: FocusSessionSummary[];
};

/** Título e descrição de uma tarefa sendo criada ou editada, guardados só no dispositivo até salvar. */
export type DraftFields = { title?: string; description?: string };
export type StoredDraft = DraftFields & { savedAt: string };
