import type { ZodType } from "zod";
import type { Me, Session, TaskChanges } from "../types";
import { referenceDate } from "../domain/preferences";
import { compareSearchKey, descriptionMatch, normalizeSearchText, searchKey, type SearchKey } from "../domain/search";
import { ApiError, notFound } from "./errors";
import { inboxProject, taskItemsWithOrigin } from "./product-dto";
import { validation } from "./product-rules";
import { preferencesPatch } from "../validation/preferences";
import { editFocusInput, focusCommandInput, focusHistoryQuery, startFocusInput } from "../validation/focus";
import {
  completedQuery, completeTaskInput, createCommentInput, createProjectInput, createSectionInput, createTaskInput, deleteQuery, editNameInput,
  editCommentInput, editNamedDetailsInput, editProjectInput, editTaskInput, entityId, labelTasksQuery, nameInput, projectListQuery,
  orderMoveInput, projectMoveInput, projectPageQuery, projectViewPatch, revisionInput, searchInput, sectionMoveInput, setRecurrenceInput,
  taskDeleteQuery, taskMoveInput, todayQuery, undoTaskCompletionInput, upcomingQuery,
} from "../validation/product";
import type { ProductChangeset } from "./changeset";
import { createAgendaService } from "./agenda";
import { createCommentsService } from "./comments";
import { createFocusService } from "./focus";
import { createHistoryService } from "./history";
import { createLabelsService } from "./labels";
import type { ProductPort, TaskAccess } from "./port";
import { createProjectsService } from "./projects";
import { createTasksService } from "./tasks";
import {
  asProduct, mutateComments, mutateFocus, mutateProduct, readComments, readFocusSessions, readHistory, readProductSummary, readProjectView, readTaskDetail, readTaskView,
  type ProductAccess, type Workspace,
} from "./local-workspace";

const product: ProductPort<ProductAccess> = {
  requiresTaskRevision: () => true,
  allocateId: (access, slot) => access.allocateId(slot),
  mutateProduct, readProductSummary, readProjectView, readTaskDetail, readTaskView, readHistory,
};
const { getToday, getUpcoming } = createAgendaService(product);
const { getActivity, getCompleted, getPostponed, getTaskHistory } = createHistoryService(product);
const { createLabel, deleteLabel, listLabels, moveLabel, renameLabel } = createLabelsService(product);
const {
  createProject, createSection, deleteProject, deleteSection, editProject, editSection,
  getNavigation, getProject, listProjects, moveProject, moveSection, setProjectArchived, updateProjectView,
} = createProjectsService(product);
const {
  completeTask, createTask, deleteTask, duplicateTask, editTask, getTask, moveTask,
  removeRecurrence, reopenTask, setRecurrence, undoTaskCompletion,
} = createTasksService(product);
const { createComment, deleteComment, editComment, listComments } = createCommentsService<ProductAccess>({
  allocateId: product.allocateId, readComments, mutateComments,
});

const {
  commandFocus, deleteFocus, editFocus, getCurrentFocus, getFocusHistory, getFocusSession, startFocus,
} = createFocusService<ProductAccess>({
  allocateId: product.allocateId, readFocusSessions, mutateFocus, readHistory, readTaskView,
});

export { newWorkspace, type Workspace } from "./local-workspace";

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

type RouteRequest = {
  access: TaskAccess<ProductAccess>;
  session: Session;
  method: string;
  url: URL;
  body: unknown;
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

async function getLabelTasks(access: TaskAccess<ProductAccess>, id: string, limit: number, cursor?: string) {
  const after = cursor ? idFrom(cursor) : undefined;
  return readTaskView(access, {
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
      await deleteProject(access, id, parse(deleteQuery, query).revision);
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
  if (method === "POST" && (action === "pause" || action === "resume" || action === "next")) {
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
    case "GET /me": {
      const product = asProduct(access.workspace);
      return json({
        ...session, preferences: access.workspace.preferences,
        inboxProjectId: inboxProject(product).id, referenceDate: product.referenceDate,
      } satisfies Me);
    }
    case "GET /auth/session":
      return json(session);
    case "GET /navigation":
      return json(await getNavigation(access));
    case "PATCH /preferences": {
      const patch = parse(preferencesPatch, body);
      const preferences = { ...access.workspace.preferences, ...patch };
      access.workspace = { ...access.workspace, preferences };
      return json(preferences);
    }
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
      return json(await getSearch(access, parse(searchInput, body)));
    default:
      throw notFound();
  }
}

function asFields(body: unknown) {
  return body !== null && typeof body === "object" && !Array.isArray(body)
    ? body as Record<string, unknown> : undefined;
}

function replayBody(workspace: Workspace, url: URL, method: string, body: unknown) {
  const [collection, id] = url.pathname.slice(1).split("/");
  const entries = {
    tasks: workspace.tasks, projects: workspace.projects, sections: workspace.sections, labels: workspace.labels,
    comments: workspace.comments, "focus-sessions": workspace.focusSessions,
  };
  if (!Object.hasOwn(entries, collection)) return body;
  const record = entries[collection as keyof typeof entries].find((item) => item.id === id);
  if (!record) return body;
  if (method === "DELETE" && url.searchParams.has("revision")) {
    url.searchParams.set("revision", String(record.revision));
  }
  const fields = asFields(body);
  return fields && "revision" in fields ? { ...fields, revision: record.revision } : body;
}

export async function handleLocal(workspace: Workspace, request: LocalRequest): Promise<LocalResult> {
  let changes: TaskChanges | undefined;
  try {
    const url = new URL(request.path, "https://feito.invalid");
    if (url.origin !== "https://feito.invalid" || !request.path.startsWith("/")) throw notFound();
    const isTaskCreation = request.method === "POST" && url.pathname === "/tasks";
    let body = request.replay ? replayBody(workspace, url, request.method, request.body) : request.body;
    let supplied = request.generatedIds ?? [];
    const fields = asFields(body);
    if (isTaskCreation && fields && "id" in fields) {
      const { id, ...rest } = fields;
      const requestedId = parse(entityId, id);
      if (supplied.length && supplied[0] !== requestedId) {
        throw validation("id", "O identificador da tarefa mudou.");
      }
      supplied = supplied.length ? supplied : [requestedId];
      body = rest;
    }
    const generatedIds: string[] = [];
    const access: TaskAccess<ProductAccess> = {
      workspace, revision: request.revision ?? 0, authoredAt: request.authoredAt, amends: request.amends, strict: request.strict,
      allocateId: (slot) => generatedIds[slot] ??= supplied[slot] ?? globalThis.crypto.randomUUID(),
      receiveChanges: (value) => { changes = value; },
    };
    const response = await handleRoute({ access, session: request.session ?? localSession, method: request.method, url, body });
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
