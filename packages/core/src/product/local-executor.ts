import { Temporal } from "@js-temporal/polyfill";
import type { ZodType } from "zod";
import type { FocusSession } from "../domain/focus";
import type { CompletedOccurrence, Product, TaskComment } from "../domain/product";
import type { Me, Preferences, Session, TaskChanges } from "../types";
import { referenceDate } from "../domain/preferences";
import { compareSearchKey, descriptionMatch, normalizeSearchText, searchKey, taskTextMatchRank, type SearchKey } from "../domain/search";
import { ApiError, notFound } from "./errors";
import { inboxProject, taskItemsWithOrigin } from "./product-dto";
import { validation } from "./product-rules";
import { preferencesPatch } from "../validation/preferences";
import { editFocusInput, focusCommandInput, focusHistoryQuery, nextFocusInput, startFocusInput } from "../validation/focus";
import {
  completedQuery, completeTaskInput, createCommentInput, createProjectInput, createSectionInput, createTaskInput, deleteQuery, editNameInput, projectDeleteQuery,
  editCommentInput, editNamedDetailsInput, editProjectInput, editTaskInput, entityId, labelTasksQuery, nameInput, projectListQuery,
  orderMoveInput, projectMoveInput, projectPageQuery, projectViewPatch, revisionInput, searchInput, sectionMoveInput, setRecurrenceInput,
  taskDeleteQuery, taskMoveInput, todayQuery, undoTaskCompletionInput, upcomingQuery,
} from "../validation/product";
import { productChangeset, type LocalChanges, type ProductChangeset } from "./changeset";
import { createAgendaService } from "./agenda";
import { createCommentsService } from "./comments";
import { createFocusService } from "./focus";
import { createHistoryService } from "./history";
import { createLabelsService } from "./labels";
import { createStarterService, starterInput } from "./starter";
import type {
  CommentContext, CommentPort, CommentTarget, FocusContext, FocusPort, HistoryView, MutationHistory, MutationScope,
  ProductCalendar, ProductPort, ProductSummary, TaskAccess, TaskView, TaskViewScope,
} from "./port";
import { createProjectsService } from "./projects";
import { createTasksService } from "./tasks";
import {
  asProduct, copyProduct, holdRevision, mutateComments, mutateFocus, mutateProduct, readComments, readFocusSessions, readHistory,
  readProductSummary, readProjectView, readTaskDetail, readTaskView,
  type ProductAccess, type SqliteSearchPayload, type SqliteSearchSpec, type Workspace,
} from "./local-workspace";

export { newWorkspace, type Workspace } from "./local-workspace";

export type RevisionCollection = "tasks" | "projects" | "sections" | "labels" | "comments" | "focus-sessions";

export type LocalStore = {
  loadScope(scope: MutationScope, now: Temporal.Instant): Promise<{
    product: Product;
    previousCompletion?: CompletedOccurrence;
  }>;
  revisionOf(collection: RevisionCollection, id: string): Promise<number | undefined>;
  me(): Promise<{ preferences: Preferences; inboxProjectId: string }>;
  preferences(): Promise<Preferences>;
  readComments(taskId: string): Promise<TaskComment[]>;
  loadCommentContext(target: CommentTarget, now: string): Promise<CommentContext | undefined>;
  readFocusSessions(): Promise<FocusSession[]>;
  loadFocusContext(sessionId: string | null, now: string): Promise<FocusContext | undefined>;
  readSummary?(now: Temporal.Instant): Promise<{ summary: ProductSummary; calendar: ProductCalendar }>;
  readTaskView?(scope: TaskViewScope, now: Temporal.Instant): Promise<TaskView>;
  readHistory?(taskId: string | undefined, now: Temporal.Instant): Promise<HistoryView>;
  readSearch?(spec: SqliteSearchSpec): Promise<SqliteSearchPayload>;
  workspace(): Promise<Workspace>;
};

export type LocalRequest = {
  method: string;
  path: string;
  body?: unknown;
  taskChanges?: boolean;
  authoredAt?: string;
  revision?: number;
  replay?: boolean;
  generatedIds?: string[];
  session?: Session;
  /** Record whose revision stays put: the change goes into an operation that has not been sent yet. */
  amends?: string;
  /** Runs product mutations against a partial product built strictly from `MutationScope`. */
  strict?: boolean;
};

export type LocalResult = {
  status: number;
  body: unknown;
  workspace: Workspace;
  operationBody?: unknown;
  generatedIds?: string[];
  changeset?: ProductChangeset;
};

export type ScopedLocalResult = {
  status: number;
  body: unknown;
  changes: LocalChanges;
  operationBody?: unknown;
  generatedIds?: string[];
};

const localUser = { id: "57c8cdab-838a-4538-a3ef-6b3933aff16b", email: "" };
const localSession = { user: localUser, mustChangePassword: false };

function parse<T>(schema: ZodType<T>, input: unknown) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors = Object.fromEntries(parsed.error.issues.map(({ path, message }) => [path.join("."), message]));
    throw new ApiError(422, "VALIDATION_FAILED", "Revise os campos enviados.", { fieldErrors });
  }
  return parsed.data;
}

function idFrom(id: string | undefined) {
  const parsed = entityId.safeParse(id);
  if (!parsed.success) throw notFound();
  return parsed.data;
}

function json(body: unknown, status = 200) {
  return { status, body };
}

type LocalPorts<Access> = {
  product: ProductPort<Access>;
  comments: CommentPort<Access>;
  focus: FocusPort<Access>;
  getMe: (access: Access, session: Session) => Promise<Me>;
  patchPreferences: (access: Access, patch: ReturnType<typeof preferencesPatch.parse>) => Promise<Preferences>;
  search: (access: Access, input: ReturnType<typeof searchInput.parse>) => Promise<unknown>;
};

function createLocalRouter<Access>(ports: LocalPorts<Access>) {
  type RouteRequest = {
    access: TaskAccess<Access>;
    session: Session;
    method: string;
    url: URL;
    body: unknown;
  };
  const { getToday, getUpcoming } = createAgendaService(ports.product);
  const { getActivity, getCompleted, getPostponed, getTaskHistory } = createHistoryService(ports.product);
  const { createLabel, deleteLabel, listLabels, moveLabel, renameLabel } = createLabelsService(ports.product);
  const { addStarter } = createStarterService(ports.product);
  const {
    createProject, createSection, deleteProject, deleteSection, editProject, editSection,
    getNavigation, getProject, listProjects, moveProject, moveSection, setProjectArchived, updateProjectView,
  } = createProjectsService(ports.product);
  const {
    completeTask, createTask, deleteTask, duplicateTask, editTask, getTask, moveTask,
    removeRecurrence, reopenTask, setRecurrence, undoTaskCompletion,
  } = createTasksService(ports.product);
  const { createComment, deleteComment, editComment, listComments } = createCommentsService(ports.comments);
  const {
    commandFocus, deleteFocus, editFocus, getCurrentFocus, getFocusHistory, getFocusSession, startFocus,
  } = createFocusService(ports.focus);

  async function getLabelTasks(access: TaskAccess<Access>, id: string, limit: number, cursor?: string) {
    const after = cursor ? idFrom(cursor) : undefined;
    return ports.product.readTaskView(access, {
      operation: "label", labelId: id, page: { after: () => after, limit: limit + 1 },
    }, async (view) => {
      const tasks = Array.from(view.candidates.values()).slice(0, limit);
      const items = taskItemsWithOrigin(await view.contextFor(tasks));
      return {
        referenceDate: view.referenceDate, tasks: tasks.map(items),
        nextCursor: view.candidates.size > limit ? tasks.at(-1)!.id : null,
      };
    });
  }

  async function taskRoute({ access, method, url, body }: RouteRequest, idText?: string, action?: string) {
  const query = Object.fromEntries(url.searchParams);
  if (!idText && !action && method === "POST") {
    return json(await createTask(access, parse(createTaskInput, body)), 201);
  }
  const id = idFrom(idText);
  if (!action) {
    if (method === "GET") return json(await getTask(access, id));
    if (method === "PATCH") return json(await editTask(access, id, parse(editTaskInput, body)));
    if (method === "DELETE") {
      const { revision, withChildren } = parse(taskDeleteQuery, query);
      await deleteTask(access, id, revision, withChildren);
      return json(null, 204);
    }
  }
  if (action === "comments") {
    if (method === "GET") return json(await listComments(access, id));
    if (method === "POST") return json(await createComment(access, id, parse(createCommentInput, body)), 201);
  }
  if (action === "history" && method === "GET") return json(await getTaskHistory(access, id));
  if (action === "recurrence") {
    if (method === "PUT") return json(await setRecurrence(access, id, parse(setRecurrenceInput, body)));
    if (method === "DELETE") {
      return json(await removeRecurrence(access, id, parse(deleteQuery, query).revision));
    }
  }
  if (method === "POST") {
    if (action === "duplicate") return json(await duplicateTask(access, id), 201);
    if (action === "move") return json(await moveTask(access, id, parse(taskMoveInput, body)));
    if (action === "complete") return json(await completeTask(access, id, parse(completeTaskInput, body)));
    if (action === "reopen") return json(await reopenTask(access, id, parse(revisionInput, body).revision));
    if (action === "undo-completion") return json(await undoTaskCompletion(access, id, parse(undoTaskCompletionInput, body)));
  }
  throw notFound();
}

async function projectRoute({ access, method, url, body }: RouteRequest, idText?: string, action?: string) {
  const query = Object.fromEntries(url.searchParams);
  if (!idText) {
    if (method === "GET") return json(await listProjects(access, parse(projectListQuery, query).status));
    if (method === "POST") return json(await createProject(access, parse(createProjectInput, body)), 201);
  }
  const id = idFrom(idText);
  if (action === "sections" && method === "POST") {
    const { name, description, ...anchor } = parse(createSectionInput, body);
    return json(await createSection(access, id, { name, description }, anchor), 201);
  }
  if ((action === "archive" || action === "unarchive") && method === "POST") {
    return json(await setProjectArchived(access, id, parse(revisionInput, body).revision, action === "archive"));
  }
  if (action === "view" && method === "PATCH") {
    return json(await updateProjectView(access, id, parse(projectViewPatch, body)));
  }
  if (action === "move" && method === "POST") return json(await moveProject(access, id, parse(projectMoveInput, body)));
  if (action === "share" && method === "GET") return json({ enabled: false, token: null });
  if (!action) {
    if (method === "GET") return json(await getProject(access, id, parse(projectPageQuery, query).includeCompleted));
    if (method === "PATCH") {
      const { revision, ...patch } = parse(editProjectInput, body);
      return json(await editProject(access, id, revision, patch));
    }
    if (method === "DELETE") {
      const { revision, withTasks } = parse(projectDeleteQuery, query);
      await deleteProject(access, id, revision, withTasks);
      return json(null, 204);
    }
  }
  throw notFound();
}

async function sectionRoute({ access, method, url, body }: RouteRequest, id: string, action?: string) {
  if (action === "move" && method === "POST") {
    const { revision, ...anchor } = parse(sectionMoveInput, body);
    return json(await moveSection(access, id, revision, anchor));
  }
  if (!action) {
    if (method === "PATCH") {
      const { revision, ...patch } = parse(editNamedDetailsInput, body);
      return json(await editSection(access, id, revision, patch));
    }
    if (method === "DELETE") {
      const { revision } = parse(deleteQuery, Object.fromEntries(url.searchParams));
      return json(await deleteSection(access, id, revision));
    }
  }
  throw notFound();
}

async function labelRoute({ access, method, url, body }: RouteRequest, idText?: string, action?: string) {
  if (!idText) {
    if (method === "GET") return json(await listLabels(access));
    if (method === "POST") return json(await createLabel(access, parse(nameInput, body).name), 201);
  }
  const id = idFrom(idText);
  const query = Object.fromEntries(url.searchParams);
  if (action === "tasks" && method === "GET") {
    const { limit, cursor } = parse(labelTasksQuery, query);
    return json(await getLabelTasks(access, id, limit, cursor));
  }
  if (action === "move" && method === "POST") return json(await moveLabel(access, id, parse(orderMoveInput, body)));
  if (!action) {
    if (method === "PATCH") {
      const { revision, name } = parse(editNameInput, body);
      return json(await renameLabel(access, id, revision, name));
    }
    if (method === "DELETE") {
      await deleteLabel(access, id, parse(deleteQuery, query).revision);
      return json(null, 204);
    }
  }
  throw notFound();
}

async function commentRoute({ access, method, url, body }: RouteRequest, id: string, action?: string) {
  if (!action) {
    if (method === "PATCH") return json(await editComment(access, id, parse(editCommentInput, body)));
    if (method === "DELETE") {
      await deleteComment(access, id, parse(deleteQuery, Object.fromEntries(url.searchParams)).revision);
      return json(null, 204);
    }
  }
  throw notFound();
}

async function focusRoute({ access, method, url, body }: RouteRequest, idText?: string, action?: string) {
  const query = Object.fromEntries(url.searchParams);
  if (!idText) {
    if (method === "GET") {
      const { from, to } = parse(focusHistoryQuery, query);
      return json(await getFocusHistory(access, from, to));
    }
    if (method === "POST") return json(await startFocus(access, parse(startFocusInput, body)), 201);
  }
  if (idText === "current" && !action && method === "GET") return json(await getCurrentFocus(access));
  const id = idFrom(idText);
  if (!action) {
    if (method === "GET") return json(await getFocusSession(access, id));
    if (method === "PATCH") return json(await editFocus(access, id, parse(editFocusInput, body)));
    if (method === "DELETE") {
      await deleteFocus(access, id, parse(deleteQuery, query).revision);
      return json(null, 204);
    }
  }
  if (method === "POST" && action === "next") {
    const { segment, startPaused } = parse(nextFocusInput, body);
    return json(await commandFocus(access, id, action, segment, startPaused));
  }
  if (method === "POST" && (action === "pause" || action === "resume")) {
    return json(await commandFocus(access, id, action, parse(focusCommandInput, body).segment));
  }
  if (method === "POST" && action === "end") return json(await commandFocus(access, id, "end"));
  throw notFound();
}

async function handleRoute(request: RouteRequest) {
  const { access, session, method, url, body } = request;
  const [root, id, action, extra] = url.pathname.slice(1).split("/");
  if (extra !== undefined) throw notFound();
  if (root === "tasks") return taskRoute(request, id, action);
  if (root === "projects") return projectRoute(request, id, action);
  if (root === "sections") return sectionRoute(request, idFrom(id), action);
  if (root === "labels") return labelRoute(request, id, action);
  if (root === "comments") return commentRoute(request, idFrom(id), action);
  if (root === "focus-sessions") return focusRoute(request, id, action);

  switch (`${method} ${url.pathname}`) {
    case "GET /me":
      return json(await ports.getMe(access, session));
    case "GET /auth/session":
      return json(session);
    case "GET /navigation":
      return json(await getNavigation(access));
    case "POST /starter":
      return json(await addStarter(access, parse(starterInput, body)));
    case "PATCH /preferences":
      return json(await ports.patchPreferences(access, parse(preferencesPatch, body)));
    case "GET /views/today": {
      const { includeCompleted } = parse(todayQuery, Object.fromEntries(url.searchParams));
      return json(await getToday(access, includeCompleted));
    }
    case "GET /views/upcoming": {
      const { start } = parse(upcomingQuery, Object.fromEntries(url.searchParams));
      return json(await getUpcoming(access, start));
    }
    case "GET /views/activity":
      return json(await getActivity(access));
    case "GET /views/completed": {
      const { from, to } = parse(completedQuery, Object.fromEntries(url.searchParams));
      return json(await getCompleted(access, from, to));
    }
    case "GET /views/postponed":
      return json(await getPostponed(access));
    case "POST /search":
      return json(await ports.search(access, parse(searchInput, body)));
    default:
      throw notFound();
  }
}

  return handleRoute;
}

function indexSearch(access: ProductAccess, input: ReturnType<typeof searchInput.parse>, text: string, criteria: string) {
  const { projectId, labelId, priority, date } = input;
  const hasCriteria = Boolean(text || projectId || labelId || priority !== undefined || date);
  return readTaskView(access, { operation: "search", projectId, labelId, skipTasks: !hasCriteria }, async (view) => {
    const results = [...view.candidates.values()]
      .flatMap((task) => {
        const key = searchKey(task, input, text, view.referenceDate);
        return key ? [{ task, key }] : [];
      })
      .sort((a, b) => compareSearchKey(a.key, b.key));
    // The local view provides the whole workspace, including relatives outside the result set.
    const item = taskItemsWithOrigin(await view.contextFor([]));
    return { criteria, referenceDate: view.referenceDate, results, item };
  });
}

const searchIndexes = new WeakMap<Workspace, Awaited<ReturnType<typeof indexSearch>>>();

async function getSearch(access: ProductAccess, input: ReturnType<typeof searchInput.parse>) {
  const text = normalizeSearchText(input.text ?? "");
  const { projectId, labelId, priority, date, includeCompleted, cursor, limit } = input;
  const { workspace } = access;
  const criteria = JSON.stringify([text, projectId, labelId, priority, date, includeCompleted, input.order]);
  const cached = searchIndexes.get(workspace);
  const index = cached?.criteria === criteria
    && cached.referenceDate === referenceDate(workspace.preferences.timezone)
    ? cached : await indexSearch(access, input, text, criteria);
  let after: SearchKey | undefined;
  if (cursor) {
    const [rank, completed, id, extra] = cursor.split(".");
    if (extra !== undefined || !/^[0-7]$/.test(rank) || !/^[01]$/.test(completed) || !entityId.safeParse(id).success) {
      throw validation("cursor", "A página solicitada é inválida.");
    }
    after = { rank: Number(rank), completed: completed === "1", id };
  }
  const { results, item } = index;
  let start = 0;
  if (after) {
    let end = results.length;
    while (start < end) {
      const middle = Math.floor((start + end) / 2);
      if (compareSearchKey(results[middle].key, after) <= 0) start = middle + 1;
      else end = middle;
    }
  }
  const page = results.slice(start, start + limit);
  const last = page.at(-1);
  const nextCursor = last && start + limit < results.length
    ? `${last.key.rank}.${Number(last.key.completed)}.${last.key.id}` : null;
  if (nextCursor) searchIndexes.set(workspace, index);
  else searchIndexes.delete(workspace);
  return {
    referenceDate: index.referenceDate,
    results: page.map(({ task, key }) => ({
      ...item(task), matchRank: key.rank, descriptionMatch: descriptionMatch(task.data, text),
    })),
    nextCursor,
  };
}

const workspaceProduct: ProductPort<ProductAccess> = {
  requiresTaskRevision: () => true,
  allocateId: (access, slot) => access.allocateId(slot),
  mutateProduct, readProductSummary, readProjectView, readTaskDetail, readTaskView, readHistory,
};
const handleWorkspaceRoute = createLocalRouter<ProductAccess>({
  product: workspaceProduct,
  comments: { allocateId: workspaceProduct.allocateId, readComments, mutateComments },
  focus: { allocateId: workspaceProduct.allocateId, readFocusSessions, mutateFocus, readHistory, readTaskView },
  async getMe(access, session) {
    const product = asProduct(access.workspace);
    return {
      ...session, preferences: access.workspace.preferences,
      inboxProjectId: inboxProject(product).id, referenceDate: product.referenceDate,
    };
  },
  async patchPreferences(access, patch) {
    const preferences = { ...access.workspace.preferences, ...patch };
    access.workspace = { ...access.workspace, preferences };
    return preferences;
  },
  search: getSearch,
});

type ScopedAccess = {
  store: LocalStore;
  revision: number;
  authoredAt?: string;
  amends?: string;
  changes: LocalChanges;
  allocateId: (slot: number) => string;
};

async function workspaceAccess(access: ScopedAccess): Promise<ProductAccess> {
  return {
    workspace: await access.store.workspace(),
    revision: access.revision,
    authoredAt: access.authoredAt,
    amends: access.amends,
    allocateId: access.allocateId,
  };
}

const scopedProduct: ProductPort<ScopedAccess> = {
  requiresTaskRevision: () => true,
  allocateId: (access, slot) => access.allocateId(slot),
  async mutateProduct(access, scope, apply, options = {}) {
    const now = access.authoredAt ? Temporal.Instant.from(access.authoredAt) : Temporal.Now.instant();
    const { product: original, previousCompletion } = await access.store.loadScope(scope, now);
    const draft = copyProduct(original);
    if (access.amends) {
      holdRevision(original.projects, access.amends);
      holdRevision(original.sections, access.amends);
      holdRevision(original.tasks, access.amends);
      holdRevision(original.labels, access.amends);
    }
    const history: MutationHistory = { recorded: previousCompletion !== undefined, previousCompletion };
    const value = apply(draft, original, history, access.revision);
    access.changes.product = productChangeset(original, draft, history, options);
    return value;
  },
  readProductSummary: async (access, projection, select) => {
    if (access.store.readSummary) {
      const now = access.authoredAt ? Temporal.Instant.from(access.authoredAt) : Temporal.Now.instant();
      const { summary, calendar } = await access.store.readSummary(now);
      return select(summary, projection === "navigation" ? calendar : undefined);
    }
    return readProductSummary(await workspaceAccess(access), projection, select);
  },
  readProjectView: async (access, id) => readProjectView(await workspaceAccess(access), id),
  readTaskDetail: async (access, id) => readTaskDetail(await workspaceAccess(access), id),
  readTaskView: async (access, scope, run) => {
    if (access.store.readTaskView) {
      const now = access.authoredAt ? Temporal.Instant.from(access.authoredAt) : Temporal.Now.instant();
      return run(await access.store.readTaskView(scope, now));
    }
    return readTaskView(await workspaceAccess(access), scope, run);
  },
  readHistory: async (access, taskId) => {
    if (access.store.readHistory) {
      const now = access.authoredAt ? Temporal.Instant.from(access.authoredAt) : Temporal.Now.instant();
      return access.store.readHistory(taskId, now);
    }
    return readHistory(await workspaceAccess(access), taskId);
  },
};

const handleScopedRoute = createLocalRouter<ScopedAccess>({
  product: scopedProduct,
  comments: {
    allocateId: scopedProduct.allocateId,
    readComments: (access, taskId) => access.store.readComments(taskId),
    async mutateComments(access, target, apply) {
      const now = access.authoredAt ? Temporal.Instant.from(access.authoredAt) : Temporal.Now.instant();
      const context = await access.store.loadCommentContext(target, now.toString());
      if (!context) throw notFound();
      const { value, upsert, remove } = apply(context);
      const replayed = upsert?.revision === 1 && (await access.store.revisionOf("comments", upsert.id)) !== undefined;
      if ((upsert && !replayed) || remove) {
        access.changes.comments = { ...(upsert && !replayed ? { upsert } : {}), ...(remove ? { remove: remove.id } : {}) };
      }
      return value;
    },
  },
  focus: {
    allocateId: scopedProduct.allocateId,
    readFocusSessions: (access) => access.store.readFocusSessions(),
    async mutateFocus(access, sessionId, apply) {
      const now = access.authoredAt ? Temporal.Instant.from(access.authoredAt) : Temporal.Now.instant();
      const context = await access.store.loadFocusContext(sessionId, now.toString());
      if (!context || (sessionId !== null && !context.session)) throw notFound();
      const { value, upsert = [], remove } = apply(context);
      const written: FocusSession[] = [];
      for (const item of upsert) {
        if (item.revision === 1 && (await access.store.revisionOf("focus-sessions", item.id)) !== undefined) continue;
        written.push(item);
      }
      if (written.length < upsert.length) return value;
      if (written.length || remove) {
        access.changes.focusSessions = { ...(written.length ? { upsert: written } : {}), ...(remove ? { remove: remove.id } : {}) };
      }
      return value;
    },
    readHistory: scopedProduct.readHistory,
    readTaskView: scopedProduct.readTaskView,
  },
  async getMe(access, session) {
    const { preferences, inboxProjectId } = await access.store.me();
    return { ...session, preferences, inboxProjectId, referenceDate: referenceDate(preferences.timezone) };
  },
  async patchPreferences(access, patch) {
    const preferences = { ...await access.store.preferences(), ...patch };
    access.changes.preferences = preferences;
    return preferences;
  },
  search: async (access, input) => {
    if (!access.store.readSearch || !access.store.readTaskView) {
      return getSearch(await workspaceAccess(access), input);
    }
    const now = access.authoredAt ? Temporal.Instant.from(access.authoredAt) : Temporal.Now.instant();
    const prefs = await access.store.preferences();
    const today = referenceDate(prefs.timezone, now);
    const text = normalizeSearchText(input.text ?? "");
    const { projectId, labelId, priority, date, includeCompleted, cursor, limit, order } = input;
    let after: SearchKey | undefined;
    if (cursor) {
      const [rank, completed, id, extra] = cursor.split(".");
      if (extra !== undefined || !/^[0-7]$/.test(rank) || !/^[01]$/.test(completed) || !entityId.safeParse(id).success) {
        throw validation("cursor", "A página solicitada é inválida.");
      }
      after = { rank: Number(rank), completed: completed === "1", id };
    }
    const hasCriteria = Boolean(text || projectId || labelId || priority !== undefined || date);
    if (!hasCriteria) {
      if (projectId || labelId) {
        const check = await access.store.readSearch({
          projectId: projectId ?? null, labelId: labelId ?? null, priority: null, includeCompleted: 0,
          dateKind: null, dateFrom: null, dateTo: null, today, hasText: 0, afterCompleted: null, afterId: null, limit: 0,
        });
        if (!check.projectExists || !check.labelExists) throw notFound();
      }
      return { referenceDate: today, results: [], nextCursor: null };
    }
    const hasText: 0 | 1 = text ? 1 : 0;
    const payload = await access.store.readSearch({
      projectId: projectId ?? null,
      labelId: labelId ?? null,
      priority: priority ?? null,
      includeCompleted: includeCompleted ? 1 : 0,
      dateKind: date?.kind ?? null,
      dateFrom: date?.kind === "range" ? date.from : null,
      dateTo: date?.kind === "range" ? date.to : null,
      today,
      hasText,
      afterCompleted: !hasText && after ? (after.completed ? 1 : 0) : null,
      afterId: !hasText && after ? after.id : null,
      limit: limit + 1,
    });
    if (!payload.projectExists || !payload.labelExists) throw notFound();
    let ranked: { id: string; key: SearchKey }[];
    if (!hasText) {
      ranked = payload.rows.map(([id, , , completed]) => ({
        id, key: { rank: 0, completed: completed === 1, id },
      }));
      if (after && after.rank > 0) ranked = [];
    } else {
      ranked = payload.rows
        .flatMap(([id, title, description, completed]) => {
          const rank = taskTextMatchRank(title, description, text);
          if (rank === null) return [];
          const key: SearchKey = { rank: order === "relevance" ? rank : 0, completed: completed === 1, id };
          if (after && compareSearchKey(key, after) <= 0) return [];
          return [{ id, key }];
        })
        .sort((a, b) => compareSearchKey(a.key, b.key));
    }
    const page = ranked.slice(0, limit);
    const last = page.at(-1);
    const nextCursor = last && ranked.length > limit
      ? `${last.key.rank}.${Number(last.key.completed)}.${last.key.id}` : null;
    if (!page.length) return { referenceDate: today, results: [], nextCursor: null };
    const view = await access.store.readTaskView({ operation: "search", taskIds: page.map(({ id }) => id) }, now);
    const item = taskItemsWithOrigin(await view.contextFor([]));
    return {
      referenceDate: today,
      results: page.flatMap(({ id, key }) => {
        const task = view.candidates.get(id);
        return task ? [{ ...item(task), matchRank: key.rank, descriptionMatch: descriptionMatch(task.data, text) }] : [];
      }),
      nextCursor,
    };
  },
});

function asFields(body: unknown) {
  return body !== null && typeof body === "object" && !Array.isArray(body)
    ? body as Record<string, unknown> : undefined;
}

const revisionCollections = new Set<RevisionCollection>(["tasks", "projects", "sections", "labels", "comments", "focus-sessions"]);

async function replayBodyWith(
  lookup: (collection: RevisionCollection, id: string) => Promise<number | undefined>,
  url: URL, method: string, body: unknown,
) {
  const [collection, id] = url.pathname.slice(1).split("/");
  if (!id || !revisionCollections.has(collection as RevisionCollection)) return body;
  const revision = await lookup(collection as RevisionCollection, id);
  if (revision === undefined) return body;
  if (method === "DELETE" && url.searchParams.has("revision")) {
    url.searchParams.set("revision", String(revision));
  }
  const fields = asFields(body);
  return fields && "revision" in fields ? { ...fields, revision } : body;
}

function parseTaskCreationId(isTaskCreation: boolean, body: unknown, supplied: string[]) {
  const fields = asFields(body);
  if (!isTaskCreation || !fields || !("id" in fields)) return { body, supplied };
  const { id, ...rest } = fields;
  const requestedId = parse(entityId, id);
  if (supplied.length && supplied[0] !== requestedId) {
    throw validation("id", "O identificador da tarefa mudou.");
  }
  return { body: rest, supplied: supplied.length ? supplied : [requestedId] };
}

export async function handleLocal(workspace: Workspace, request: LocalRequest): Promise<LocalResult> {
  let changes: TaskChanges | undefined;
  try {
    const url = new URL(request.path, "https://feito.invalid");
    if (url.origin !== "https://feito.invalid" || !request.path.startsWith("/")) throw notFound();
    const isTaskCreation = request.method === "POST" && url.pathname === "/tasks";
    const lookup = async (collection: RevisionCollection, id: string) => {
      const entries = {
        tasks: workspace.tasks, projects: workspace.projects, sections: workspace.sections, labels: workspace.labels,
        comments: workspace.comments, "focus-sessions": workspace.focusSessions,
      };
      return entries[collection].find((item) => item.id === id)?.revision;
    };
    const replayed = request.replay ? await replayBodyWith(lookup, url, request.method, request.body) : request.body;
    const { body, supplied } = parseTaskCreationId(isTaskCreation, replayed, request.generatedIds ?? []);
    const generatedIds: string[] = [];
    const access: TaskAccess<ProductAccess> = {
      workspace, revision: request.revision ?? 0, authoredAt: request.authoredAt, amends: request.amends, strict: request.strict,
      allocateId: (slot) => generatedIds[slot] ??= supplied[slot] ?? globalThis.crypto.randomUUID(),
      receiveChanges: (value) => { changes = value; },
    };
    const response = await handleWorkspaceRoute({ access, session: request.session ?? localSession, method: request.method, url, body });
    const operationBody = isTaskCreation && generatedIds.length ? { ...asFields(body), id: generatedIds[0] } : body;
    const metadata = {
      workspace: access.workspace, operationBody, generatedIds,
      ...(access.changeset ? { changeset: access.changeset } : {}),
    };
    if (!changes || !request.taskChanges) return { ...response, ...metadata };
    return { ...json({ result: response.body, changes }, response.status === 204 ? 200 : response.status), ...metadata };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const { status, code, message, details } = error;
    return { status, body: { error: { code, message, details } }, workspace };
  }
}

export async function handleScopedLocal(store: LocalStore, request: LocalRequest): Promise<ScopedLocalResult> {
  let taskDelta: TaskChanges | undefined;
  const changes: LocalChanges = {};
  try {
    const url = new URL(request.path, "https://feito.invalid");
    if (url.origin !== "https://feito.invalid" || !request.path.startsWith("/")) throw notFound();
    const isTaskCreation = request.method === "POST" && url.pathname === "/tasks";
    const replayed = request.replay
      ? await replayBodyWith((collection, id) => store.revisionOf(collection, id), url, request.method, request.body)
      : request.body;
    const { body, supplied } = parseTaskCreationId(isTaskCreation, replayed, request.generatedIds ?? []);
    const generatedIds: string[] = [];
    const access: TaskAccess<ScopedAccess> = {
      store, revision: request.revision ?? 0, authoredAt: request.authoredAt, amends: request.amends, changes,
      allocateId: (slot) => generatedIds[slot] ??= supplied[slot] ?? globalThis.crypto.randomUUID(),
      receiveChanges: (value) => { taskDelta = value; },
    };
    const response = await handleScopedRoute({ access, session: request.session ?? localSession, method: request.method, url, body });
    const operationBody = isTaskCreation && generatedIds.length ? { ...asFields(body), id: generatedIds[0] } : body;
    const metadata = { changes, operationBody, generatedIds };
    if (!taskDelta || !request.taskChanges) return { ...response, ...metadata };
    return { ...json({ result: response.body, changes: taskDelta }, response.status === 204 ? 200 : response.status), ...metadata };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const { status, code, message, details } = error;
    return { status, body: { error: { code, message, details } }, changes: {} };
  }
}
