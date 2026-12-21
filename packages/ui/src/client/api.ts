import { translateMessage, translate as t } from "./locale";
// Cliente HTTP da API /api/v1. Usado pela interface no navegador e pelos testes de integração.
import type {
  Activity, AttachmentRemoval, AttachmentRemovalPreview, AttachmentRetentionDays, AttachmentStorage, CompletedPage, FocusHistory, FocusSession, FocusSessionView, CompleteResponse, CreatedMcpKey, CreateTask, EditTask, Frequency, RecurrenceOptions, ImportPreview, ImportResult, Label, LabelTasks,
  Locale, McpKey, Me, MoveResponse, MoveTarget, NamedDetails, Navigation, OrderAnchor, ProjectDetails, ProjectMove, Preferences, ProjectPage, ProjectShare, ProjectSummary, ProjectView,
  PostponedPage, PublicProjectPage, ReopenResponse, RestoreOptions,
  SearchInput, SearchResult, Section, Session, SourceImportPreview, SourceImportResult, TaskAttachment, TaskAttachments,
  TaskComment, TaskComments,
  TaskDetail, TaskHistory, TaskMutation,
  TodayView, UndoCompletionInput, UndoCompletionResponse, UpcomingView,
} from "@feito/core/types";
import type {
  AccountLinkInfo, AdminAccountDetail, AdminEventFilter, AdminEventPage, AdminHistory, AdminInstallation, AdminLink, AdminOverview, LimitGroup,
  LimitOverrides,
} from "@feito/core/admin";
import type { EditFocusInput, StartFocusInput } from "@feito/core/validation/focus";

import { cacheScope } from "./store";

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiFailure";
  }
}

/** Um arquivo a importar: um Blob, ou os bytes no celular, onde o Blob do React Native não se lê. */
export type ImportBody = Blob | Uint8Array<ArrayBuffer>;

/** `onProgress` recebe a fração enviada, de 0 a 1. O transporte que não mede o envio a ignora. */
export type ApiInit = RequestInit & { onProgress?: (fraction: number) => void };

type Config = {
  base: string;
  fetch: (input: string, init: ApiInit) => Promise<Response>;
  onAuthFailure?: (code: "UNAUTHENTICATED" | "PASSWORD_CHANGE_REQUIRED") => void;
  /** Grava um download fora do navegador e informa o nome usado. Sem ele, o navegador baixa o arquivo. */
  saveFile?: (name: string, file: Blob) => Promise<string>;
  /** Arrasta um arquivo para outro app pelo sistema e termina quando ele é solto. `preview` acompanha o cursor; vazio, o app escolhe. */
  dragFile?: (name: string, file: Blob, preview: Uint8Array) => Promise<void>;
  /** Grava o backup do espaço aberto com os anexos dele. Devolve `undefined` quando não há um para gravar. */
  saveBackup?: () => Promise<string | undefined>;
  /** O espaço sem conta também guarda anexos, em arquivos deste computador. */
  localAttachments?: boolean;
};

const config: Config = {
  base: "/api/v1",
  fetch: (input, init) => globalThis.fetch(input, init),
};

export function configureApi(next: Partial<Config>) {
  Object.assign(config, next);
}

export const hasLocalAttachments = () => config.localAttachments === true;

/** O app arrasta arquivos para outros apps pelo sistema, em vez do arrasto da página. */
export const canDragFiles = () => !!config.dragFile;

export const dragFile = (name: string, file: Blob, preview: Uint8Array) =>
  config.dragFile ? config.dragFile(name, file, preview) : Promise.resolve();

const AUTH_PATHS = new Set(["/auth/login", "/auth/password", "/auth/session"]);

async function send(method: string, path: string, init: Pick<ApiInit, "body" | "headers" | "signal" | "onProgress"> = {}) {
  let response: Response;
  try {
    response = await config.fetch(config.base + path, {
      ...init,
      method,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new ApiFailure(0, "NETWORK_ERROR", "Sem conexão com o servidor. Tente de novo.");
  }
  if (response.ok) return response;

  let body: { error?: { code?: string; message?: string; details?: Record<string, unknown> } } | null = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const failure = new ApiFailure(
    response.status,
    body?.error?.code ?? "INTERNAL_ERROR",
    body?.error?.message ?? "Não foi possível concluir a operação.",
    body?.error?.details,
  );
  const [pathname] = path.split("?");
  if (failure.code === "UNAUTHENTICATED" && !AUTH_PATHS.has(pathname)) config.onAuthFailure?.("UNAUTHENTICATED");
  if (failure.code === "PASSWORD_CHANGE_REQUIRED") config.onAuthFailure?.("PASSWORD_CHANGE_REQUIRED");
  throw failure;
}

async function request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await send(method, path, { headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

const enc = encodeURIComponent;
const query = (values: Record<string, string | number | boolean | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value !== undefined) params.set(key, String(value));
  const text = params.toString();
  return text ? `?${text}` : "";
};

const downloadUrls = new Set<string>();

export function clearDownloadUrls() {
  for (const url of downloadUrls) URL.revokeObjectURL(url);
  downloadUrls.clear();
}

/** Retorna o nome do arquivo quando o app o grava em Downloads por conta própria. */
async function download(path: string, fallback: string): Promise<string | undefined> {
  const scope = cacheScope();
  const response = await send("GET", path);
  const blob = await response.blob();
  if (scope !== cacheScope()) throw new ApiFailure(409, "WORKSPACE_CHANGED", "O espaço de trabalho mudou.");
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const fileName = encoded ? decodeURIComponent(encoded) : /filename="([^"]+)"/i.exec(disposition)?.[1] ?? fallback;
  if (config.saveFile) {
    try {
      return await config.saveFile(fileName, blob);
    } catch {
      throw new ApiFailure(0, "DOWNLOAD_FAILED", "Não foi possível salvar o arquivo em Downloads.");
    }
  }
  const url = URL.createObjectURL(blob);
  downloadUrls.add(url);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => {
    if (downloadUrls.delete(url)) URL.revokeObjectURL(url);
  }, 1000);
}

function projectExportPath(projectId: string, format: string, options: Record<string, boolean>) {
  return `/projects/${enc(projectId)}/export?${new URLSearchParams({ format, ...Object.fromEntries(
    Object.entries(options).map(([name, value]) => [name, String(value)])) })}`;
}

async function attachmentBytes(id: string, signal?: AbortSignal) {
  const response = await send("GET", `/attachments/${enc(id)}/content`, { signal });
  return response.arrayBuffer();
}

export const api = {
  auth: {
    login: (email: string, password: string) => request<Session>("POST", "/auth/login", { email, password }),
    logout: () => request<void>("POST", "/auth/logout"),
    session: () => request<Session>("GET", "/auth/session"),
    changePassword: (currentPassword: string, newPassword: string) =>
      request<void>("POST", "/auth/password", { currentPassword, newPassword }),
    dismissPasswordNotice: () => request<void>("DELETE", "/auth/password-notice"),
    /** The invitation or password link a person received. The token goes in the body, never in the address. */
    readLink: (token: string) => request<AccountLinkInfo>("POST", "/auth/link/read", { token }),
    acceptLink: (input: { token: string; email?: string; password: string }) =>
      request<{ email: string }>("POST", "/auth/link/accept", input),
  },
  /** Administration of the installation, for accounts that manage it. Always asks the server. */
  admin: {
    unlock: (password: string) => request<{ until: string }>("POST", "/admin/unlock", { password }),
    overview: () => request<AdminOverview>("GET", "/admin/overview"),
    account: (id: string) => request<AdminAccountDetail>("GET", `/admin/accounts/${enc(id)}`),
    accountEvents: (id: string, page: number) => request<AdminEventPage>("GET", `/admin/accounts/${enc(id)}/events${query({ page })}`),
    editAccount: (id: string, patch: { groupId: string } | { admin: boolean } | { enabled: boolean } | { overrides: LimitOverrides }) =>
      request<void>("PATCH", `/admin/accounts/${enc(id)}`, patch),
    signOutAccount: (id: string) => request<void>("POST", `/admin/accounts/${enc(id)}/sign-out`),
    createPasswordLink: (id: string) => request<AdminLink>("POST", `/admin/accounts/${enc(id)}/password-link`),
    removeAccount: (id: string) => request<void>("DELETE", `/admin/accounts/${enc(id)}`),
    createGroup: (input: Omit<LimitGroup, "id" | "name" | "isDefault"> & { name: string }) => request<{ id: string }>("POST", "/admin/groups", input),
    editGroup: (id: string, patch: Partial<Omit<LimitGroup, "id" | "name" | "isDefault">> & { name?: string; isDefault?: true }) =>
      request<void>("PATCH", `/admin/groups/${enc(id)}`, patch),
    removeGroup: (id: string) => request<void>("DELETE", `/admin/groups/${enc(id)}`),
    createInvite: (input: { email: string | null; groupId: string; days: 1 | 7 | 30 }) => request<AdminLink>("POST", "/admin/invites", input),
    renewInvite: (id: string) => request<AdminLink>("POST", `/admin/invites/${enc(id)}/renew`),
    cancelInvite: (id: string) => request<void>("DELETE", `/admin/invites/${enc(id)}`),
    history: (search: { account?: string; filter?: AdminEventFilter; cursor?: string }) => request<AdminHistory>("POST", "/admin/events", search),
    installation: () => request<AdminInstallation>("GET", "/admin/installation"),
  },
  me: () => request<Me>("GET", "/me"),
  /** Leitura sem sessão de um projeto compartilhado por link. */
  publicProject: (token: string, includeCompleted?: boolean) =>
    request<PublicProjectPage>("GET", `/public/projects/${enc(token)}${query({ includeCompleted })}`),
  navigation: () => request<Navigation>("GET", "/navigation"),
  preferences: (patch: Partial<Preferences>) => request<Preferences>("PATCH", "/preferences", patch),
  /** Conteúdo inicial, no fim do primeiro acesso. Só entra num espaço que tem apenas a Entrada. */
  starter: (input: { locale: Locale; timezone: string; ids: string[] }) =>
    request<{ added: boolean }>("POST", "/starter", input),

  projects: {
    list: (status: "active" | "archived" = "active") =>
      request<{ projects: ProjectSummary[] }>("GET", `/projects${query({ status })}`),
    create: (details: ProjectDetails & { parentId?: string | null }) => request<ProjectSummary>("POST", "/projects", details),
    get: (id: string, includeCompleted?: boolean) =>
      request<ProjectPage>("GET", `/projects/${enc(id)}${query({ includeCompleted })}`),
    edit: (id: string, revision: number, patch: Partial<ProjectDetails & Pick<ProjectSummary, "defaultSectionName" | "parentId">>) =>
      request<ProjectSummary>("PATCH", `/projects/${enc(id)}`, { revision, ...patch }),
    setView: (id: string, view: Partial<ProjectView>) =>
      request<ProjectView>("PATCH", `/projects/${enc(id)}/view`, view),
    archive: (id: string, revision: number) => request<ProjectSummary>("POST", `/projects/${enc(id)}/archive`, { revision }),
    unarchive: (id: string, revision: number) =>
      request<ProjectSummary>("POST", `/projects/${enc(id)}/unarchive`, { revision }),
    move: (id: string, move: ProjectMove) => request<{ projectIds: string[] }>("POST", `/projects/${enc(id)}/move`, move),
    remove: (id: string, revision: number, withTasks = false) =>
      request<void>("DELETE", `/projects/${enc(id)}${query({ revision, withTasks: withTasks || undefined })}`),
    share: (id: string) => request<ProjectShare>("GET", `/projects/${enc(id)}/share`),
    enableShare: (id: string) => request<ProjectShare>("PUT", `/projects/${enc(id)}/share`),
    disableShare: (id: string) => request<void>("DELETE", `/projects/${enc(id)}/share`),
  },

  mcpKeys: {
    list: () => request<{ keys: McpKey[] }>("GET", "/mcp-keys"),
    create: (name: string) => request<CreatedMcpKey>("POST", "/mcp-keys", { name }),
    revoke: (id: string) => request<void>("DELETE", `/mcp-keys/${enc(id)}`),
  },

  sections: {
    create: (projectId: string, details: NamedDetails, anchor: { afterSectionId?: string; beforeSectionId?: string } = {}) =>
      request<Section>("POST", `/projects/${enc(projectId)}/sections`, { ...details, ...anchor }),
    edit: (id: string, revision: number, patch: Partial<NamedDetails>) =>
      request<Section>("PATCH", `/sections/${enc(id)}`, { revision, ...patch }),
    move: (id: string, revision: number, anchor: { afterSectionId?: string; beforeSectionId?: string }) =>
      request<{ sectionIds: string[] }>("POST", `/sections/${enc(id)}/move`, { revision, ...anchor }),
    remove: (id: string, revision: number) =>
      request<{ movedTaskCount: number }>("DELETE", `/sections/${enc(id)}${query({ revision })}`),
  },

  tasks: {
    create: (input: CreateTask) => request<TaskDetail>("POST", "/tasks", input),
    get: (id: string) => request<TaskDetail>("GET", `/tasks/${enc(id)}`),
    history: (id: string) => request<TaskHistory>("GET", `/tasks/${enc(id)}/history`),
    edit: (id: string, input: EditTask) => request<TaskDetail>("PATCH", `/tasks/${enc(id)}`, input),
    complete: (id: string, input: { revision: number; occurrenceId?: string; includeChildren?: boolean }) =>
      request<CompleteResponse>("POST", `/tasks/${enc(id)}/complete`, input),
    undoCompletion: (id: string, input: UndoCompletionInput) =>
      request<UndoCompletionResponse>("POST", `/tasks/${enc(id)}/undo-completion`, input),
    reopen: (id: string, revision: number) => request<ReopenResponse>("POST", `/tasks/${enc(id)}/reopen`, { revision }),
    remove: (id: string, revision: number, withChildren = false) =>
      request<void>("DELETE", `/tasks/${enc(id)}${query({ revision, withChildren: withChildren || undefined })}`),
    move: (id: string, revision: number, target: MoveTarget) =>
      request<MoveResponse>("POST", `/tasks/${enc(id)}/move`, { revision, target }),
    setRecurrence: (id: string, input: { revision: number; frequency: Frequency; anchorDate: string; time?: string | null } & RecurrenceOptions) =>
      request<TaskDetail>("PUT", `/tasks/${enc(id)}/recurrence`, input),
    clearRecurrence: (id: string, revision: number) =>
      request<TaskDetail>("DELETE", `/tasks/${enc(id)}/recurrence${query({ revision })}`),
  },

  /** Comments of a task. The author is always the account owner (`api.me().user`). */
  comments: {
    list: (taskId: string) => request<TaskComments>("GET", `/tasks/${enc(taskId)}/comments`),
    create: (taskId: string, body: string) => request<TaskComment>("POST", `/tasks/${enc(taskId)}/comments`, { body }),
    edit: (id: string, revision: number, body: string) =>
      request<TaskComment>("PATCH", `/comments/${enc(id)}`, { revision, body }),
    remove: (id: string, revision: number) => request<void>("DELETE", `/comments/${enc(id)}${query({ revision })}`),
  },

  /** Focus sessions. Timer commands name the phase the person saw (`segment`); `end` takes none. */
  focus: {
    current: () => request<FocusSessionView>("GET", "/focus-sessions/current"),
    get: (id: string) => request<FocusSessionView>("GET", `/focus-sessions/${enc(id)}`),
    history: (from: string, to: string) => request<FocusHistory>("GET", `/focus-sessions${query({ from, to })}`),
    start: (input: StartFocusInput) => request<FocusSession>("POST", "/focus-sessions", input),
    command: (id: string, action: "pause" | "resume" | "next" | "end", segment?: number, startPaused = false) =>
      request<FocusSession>("POST", `/focus-sessions/${enc(id)}/${action}`, action === "end" ? undefined
        : action === "next" && startPaused ? { segment, startPaused } : { segment }),
    edit: (id: string, input: EditFocusInput) => request<FocusSession>("PATCH", `/focus-sessions/${enc(id)}`, input),
    remove: (id: string, revision: number) => request<void>("DELETE", `/focus-sessions/${enc(id)}${query({ revision })}`),
  },

  attachments: {
    list: (taskId: string) => request<TaskAttachments>("GET", `/tasks/${enc(taskId)}/attachments`),
    /** Repetir o envio com o mesmo `id` não duplica o anexo. */
    upload: async (taskId: string, upload: { id: string; name: string; file: Blob; durationMs: number | null },
      options: Pick<ApiInit, "signal" | "onProgress"> = {}) => {
      const response = await send("POST", `/tasks/${enc(taskId)}/attachments`, {
        ...options, body: upload.file, headers: {
          "Content-Type": upload.file.type || "application/octet-stream",
          "X-Attachment-Id": upload.id,
          "X-File-Name": enc(upload.name),
          ...(upload.durationMs !== null && { "X-Attachment-Duration-Ms": String(upload.durationMs) }),
        },
      });
      return await response.json() as TaskAttachment;
    },
    bytes: attachmentBytes,
    content: async ({ id, contentType }: TaskAttachment) =>
      new Blob([await attachmentBytes(id)], { type: contentType }),
    download: ({ id, name }: TaskAttachment) => download(`/attachments/${enc(id)}/content?download=1`, name),
    setThumbnail: (id: string, thumbnail: string) =>
      request<TaskAttachment>("PUT", `/attachments/${enc(id)}/thumbnail`, { thumbnail }),
    remove: (id: string) => request<void>("DELETE", `/attachments/${enc(id)}`),
  },

  /** Espaço dos anexos da conta. Só existe no servidor: os espaços locais respondem com erro. */
  storage: {
    read: () => request<AttachmentStorage>("GET", "/storage"),
    previewRemoval: (olderThanDays: AttachmentRetentionDays) =>
      request<AttachmentRemovalPreview>("GET", `/storage/removal${query({ olderThanDays })}`),
    remove: (olderThanDays: AttachmentRetentionDays) => request<AttachmentRemoval>("POST", "/storage/removal", { olderThanDays }),
    setRetention: (days: AttachmentRetentionDays | null) =>
      request<{ retentionDays: AttachmentRetentionDays | null }>("PUT", "/storage/retention", { days }),
  },

  labels: {
    list: () => request<{ labels: Label[] }>("GET", "/labels"),
    create: (name: string) => request<Label>("POST", "/labels", { name }),
    rename: (id: string, revision: number, name: string) => request<Label>("PATCH", `/labels/${enc(id)}`, { revision, name }),
    move: (id: string, anchor: OrderAnchor) => request<{ labelIds: string[] }>("POST", `/labels/${enc(id)}/move`, anchor),
    remove: (id: string, revision: number) => request<void>("DELETE", `/labels/${enc(id)}${query({ revision })}`),
    tasks: (id: string, cursor?: string) => request<LabelTasks>("GET", `/labels/${enc(id)}/tasks${query({ cursor })}`),
  },

  views: {
    today: (includeCompleted = false) =>
      request<TodayView>("GET", `/views/today${query({ includeCompleted: includeCompleted || undefined })}`),
    upcoming: (start?: string) => request<UpcomingView>("GET", `/views/upcoming${query({ start })}`),
    activity: () => request<Activity>("GET", "/views/activity"),
    completed: (from: string, to: string) => request<CompletedPage>("GET", `/views/completed${query({ from, to })}`),
    postponed: () => request<PostponedPage>("GET", "/views/postponed"),
  },

  search: (input: SearchInput) => request<SearchResult>("POST", "/search", input),

  portability: {
    exportUrl: () => `${config.base}/export`,
    /** Download de um projeto num modelo de `exportFormats`. */
    projectExportUrl: (projectId: string, format: string, options: Record<string, boolean>) =>
      config.base + projectExportPath(projectId, format, options),
    downloadBackup: async () => await config.saveBackup?.() ?? download("/export", "feito-dados.json"),
    downloadProject: (projectId: string, format: string, options: Record<string, boolean>, fallback: string) =>
      download(projectExportPath(projectId, format, options), fallback),
    preview: async (file: ImportBody, operationId: string) => {
      const response = await send("POST", "/import/preview", {
        body: file, headers: { "Content-Type": "application/json", "X-Operation-Id": operationId },
      });
      return await response.json() as ImportPreview;
    },
    confirm: async (file: ImportBody, previewToken: string, operationId: string, options: RestoreOptions) => {
      const response = await send("POST", "/import/confirm", {
        body: file,
        headers: {
          "Content-Type": "application/json", "X-Preview-Token": previewToken, "X-Operation-Id": operationId,
          "X-Restore-Mode": options.mode, "X-Restore-Preferences": options.preferences,
        },
      });
      return await response.json() as ImportResult;
    },
    operation: (operationId: string) =>
      request<ImportResult & { status: "completed" }>("GET", `/import/operations/${enc(operationId)}`),
    /** Corpo das importações de outros apps. Reenvie o mesmo Blob na confirmação. */
    sourceBody: async (files: File[], projectId?: string) => new Blob([JSON.stringify({
      files: await Promise.all(files.map(async (file) => ({ name: file.name, content: await file.text() }))),
      ...(projectId && { projectId }),
    })], { type: "application/json" }),
    sourcePreview: async (source: string, body: ImportBody, operationId: string) => {
      const response = await send("POST", `/import/sources/${enc(source)}/preview`, {
        body, headers: { "Content-Type": "application/json", "X-Operation-Id": operationId },
      });
      return await response.json() as SourceImportPreview;
    },
    sourceConfirm: async (source: string, body: ImportBody, previewToken: string, operationId: string) => {
      const response = await send("POST", `/import/sources/${enc(source)}/confirm`, {
        body,
        headers: { "Content-Type": "application/json", "X-Preview-Token": previewToken, "X-Operation-Id": operationId },
      });
      return await response.json() as SourceImportResult;
    },
  },
};

const taskPath = (id: string) => `/tasks/${enc(id)}`;
const taskWrite = <T>(method: string, path: string, body?: unknown) => request<TaskMutation<T>>(
  method, path, body, { "X-Feito-Task-Changes": "1" },
);

export const taskWrites = {
  create: (input: CreateTask) => taskWrite<TaskDetail>("POST", "/tasks", input),
  duplicate: (id: string) => taskWrite<TaskDetail>("POST", `${taskPath(id)}/duplicate`),
  edit: (id: string, input: EditTask) => taskWrite<TaskDetail>("PATCH", taskPath(id), input),
  move: (id: string, revision: number, target: MoveTarget) =>
    taskWrite<MoveResponse>("POST", `${taskPath(id)}/move`, { revision, target }),
  complete: (id: string, input: { revision: number; occurrenceId?: string; includeChildren?: boolean }) =>
    taskWrite<CompleteResponse>("POST", `${taskPath(id)}/complete`, input),
  reopen: (id: string, revision: number) => taskWrite<ReopenResponse>("POST", `${taskPath(id)}/reopen`, { revision }),
  undo: (id: string, input: UndoCompletionInput) =>
    taskWrite<UndoCompletionResponse>("POST", `${taskPath(id)}/undo-completion`, input),
  remove: (id: string, revision: number, withChildren: boolean) => taskWrite<null>(
    "DELETE", taskPath(id) + query({ revision, withChildren: withChildren || undefined }),
  ),
};

export function errorMessage(error: unknown) {
  return error instanceof ApiFailure ? translateMessage(error.message) : t("Não foi possível concluir a operação.");
}
