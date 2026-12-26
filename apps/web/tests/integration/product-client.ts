import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect } from "vitest";
import { eq } from "drizzle-orm";
import { POST as login } from "@/app/api/v1/auth/login/route";
import { POST as changePassword } from "@/app/api/v1/auth/password/route";
import * as productEvents from "@/app/api/v1/product-events/route";
import { POST as logout } from "@/app/api/v1/auth/logout/route";
import * as labels from "@/app/api/v1/labels/route";
import * as desktopSync from "@/app/api/v1/desktop-sync/route";
import * as label from "@/app/api/v1/labels/[id]/route";
import * as labelTasks from "@/app/api/v1/labels/[id]/tasks/route";
import * as moveLabelRoute from "@/app/api/v1/labels/[id]/move/route";
import * as navigation from "@/app/api/v1/navigation/route";
import * as projects from "@/app/api/v1/projects/route";
import * as project from "@/app/api/v1/projects/[id]/route";
import * as archive from "@/app/api/v1/projects/[id]/archive/route";
import * as unarchive from "@/app/api/v1/projects/[id]/unarchive/route";
import * as projectView from "@/app/api/v1/projects/[id]/view/route";
import * as moveProjectRoute from "@/app/api/v1/projects/[id]/move/route";
import * as projectExport from "@/app/api/v1/projects/[id]/export/route";
import * as projectShare from "@/app/api/v1/projects/[id]/share/route";
import * as publicProject from "@/app/api/v1/public/projects/[token]/route";
import * as createSectionRoute from "@/app/api/v1/projects/[id]/sections/route";
import * as section from "@/app/api/v1/sections/[id]/route";
import * as moveSectionRoute from "@/app/api/v1/sections/[id]/move/route";
import * as tasks from "@/app/api/v1/tasks/route";
import * as task from "@/app/api/v1/tasks/[id]/route";
import * as duplicate from "@/app/api/v1/tasks/[id]/duplicate/route";
import * as complete from "@/app/api/v1/tasks/[id]/complete/route";
import * as undoCompletion from "@/app/api/v1/tasks/[id]/undo-completion/route";
import * as reopen from "@/app/api/v1/tasks/[id]/reopen/route";
import * as move from "@/app/api/v1/tasks/[id]/move/route";
import * as recurrence from "@/app/api/v1/tasks/[id]/recurrence/route";
import * as attachment from "@/app/api/v1/attachments/[id]/route";
import * as attachmentContent from "@/app/api/v1/attachments/[id]/content/route";
import * as attachmentThumbnail from "@/app/api/v1/attachments/[id]/thumbnail/route";
import * as taskAttachments from "@/app/api/v1/tasks/[id]/attachments/route";
import * as mcpKeys from "@/app/api/v1/mcp-keys/route";
import * as mcpKey from "@/app/api/v1/mcp-keys/[id]/route";
import * as taskComments from "@/app/api/v1/tasks/[id]/comments/route";
import * as comment from "@/app/api/v1/comments/[id]/route";
import * as focusSessions from "@/app/api/v1/focus-sessions/route";
import * as currentFocus from "@/app/api/v1/focus-sessions/current/route";
import * as focusSession from "@/app/api/v1/focus-sessions/[id]/route";
import * as focusCommand from "@/app/api/v1/focus-sessions/[id]/[action]/route";
import * as today from "@/app/api/v1/views/today/route";
import * as upcoming from "@/app/api/v1/views/upcoming/route";
import * as activity from "@/app/api/v1/views/activity/route";
import * as completed from "@/app/api/v1/views/completed/route";
import * as postponed from "@/app/api/v1/views/postponed/route";
import * as taskHistory from "@/app/api/v1/tasks/[id]/history/route";
import * as search from "@/app/api/v1/search/route";
import * as storage from "@/app/api/v1/storage/route";
import * as storageRemoval from "@/app/api/v1/storage/removal/route";
import * as storageRetention from "@/app/api/v1/storage/retention/route";
import * as preferences from "@/app/api/v1/preferences/route";
import { starterIdCount, type StarterChoice } from "@feito/core/product/starter";
import type { DesktopWriteResult } from "@/server/db/desktop-sync";
import * as me from "@/app/api/v1/me/route";
import * as download from "@/app/api/v1/export/route";
import * as preview from "@/app/api/v1/import/preview/route";
import * as confirm from "@/app/api/v1/import/confirm/route";
import * as operation from "@/app/api/v1/import/operations/[id]/route";
import * as sourcePreview from "@/app/api/v1/import/sources/[source]/preview/route";
import * as sourceConfirm from "@/app/api/v1/import/sources/[source]/confirm/route";
import * as session from "@/app/api/v1/auth/session/route";
import * as readLink from "@/app/api/v1/auth/link/read/route";
import * as acceptLink from "@/app/api/v1/auth/link/accept/route";
import * as passwordNotice from "@/app/api/v1/auth/password-notice/route";
import * as adminUnlock from "@/app/api/v1/admin/unlock/route";
import * as adminOverview from "@/app/api/v1/admin/overview/route";
import * as adminAccount from "@/app/api/v1/admin/accounts/[id]/route";
import * as adminPasswordLink from "@/app/api/v1/admin/accounts/[id]/password-link/route";
import * as adminSignOut from "@/app/api/v1/admin/accounts/[id]/sign-out/route";
import * as adminAccountEvents from "@/app/api/v1/admin/accounts/[id]/events/route";
import * as adminGroups from "@/app/api/v1/admin/groups/route";
import * as adminGroup from "@/app/api/v1/admin/groups/[id]/route";
import * as adminInvites from "@/app/api/v1/admin/invites/route";
import * as adminInvite from "@/app/api/v1/admin/invites/[id]/route";
import * as adminRenewInvite from "@/app/api/v1/admin/invites/[id]/renew/route";
import * as adminEvents from "@/app/api/v1/admin/events/route";
import * as adminInstallation from "@/app/api/v1/admin/installation/route";
import { connectDatabase } from "@/server/db/client";
import { user } from "@/server/db/schema";
import { bootstrapWorkspace } from "@/server/db/workspace";
import { getRuntime } from "@/server/runtime";
import { administerAccount, createAccount, type AccountAction } from "@/server/services/admin";
import type { getNavigation, getProject } from "@/server/services/projects";
import type { completeTask, getTask, moveTask } from "@/server/services/tasks";

type Handler = (request: Request, context: { params: Promise<any> }) => Promise<Response>;
type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
export type Resource = { id: string; revision: number };
export type ProjectPage = Awaited<ReturnType<typeof getProject>>;
export type Navigation = Awaited<ReturnType<typeof getNavigation>>;
export type Task = Awaited<ReturnType<typeof getTask>>;

const routes: Record<string, Partial<Record<Method, Handler>>> = {
  "/auth/login": { POST: login },
  "/auth/logout": { POST: logout },
  "/auth/password": { POST: changePassword },
  "/auth/session": session,
  "/auth/link/read": readLink,
  "/auth/link/accept": acceptLink,
  "/auth/password-notice": passwordNotice,
  "/admin/unlock": adminUnlock,
  "/admin/overview": adminOverview,
  "/admin/accounts/:id": adminAccount,
  "/admin/accounts/:id/password-link": adminPasswordLink,
  "/admin/accounts/:id/sign-out": adminSignOut,
  "/admin/accounts/:id/events": adminAccountEvents,
  "/admin/groups": adminGroups,
  "/admin/groups/:id": adminGroup,
  "/admin/invites": adminInvites,
  "/admin/invites/:id": adminInvite,
  "/admin/invites/:id/renew": adminRenewInvite,
  "/admin/events": adminEvents,
  "/admin/installation": adminInstallation,
  "/desktop-sync": desktopSync,
  "/product-events": productEvents,
  "/navigation": navigation,
  "/projects": projects,
  "/projects/:id": project,
  "/projects/:id/archive": archive,
  "/projects/:id/unarchive": unarchive,
  "/projects/:id/view": projectView,
  "/projects/:id/move": moveProjectRoute,
  "/projects/:id/export": projectExport,
  "/projects/:id/share": projectShare,
  "/projects/:id/sections": createSectionRoute,
  "/sections/:id": section,
  "/sections/:id/move": moveSectionRoute,
  "/tasks": tasks,
  "/tasks/:id": task,
  "/tasks/:id/duplicate": duplicate,
  "/tasks/:id/complete": complete,
  "/tasks/:id/undo-completion": undoCompletion,
  "/tasks/:id/reopen": reopen,
  "/tasks/:id/move": move,
  "/labels": labels,
  "/labels/:id": label,
  "/labels/:id/move": moveLabelRoute,
  "/labels/:id/tasks": labelTasks,
  "/tasks/:id/recurrence": recurrence,
  "/tasks/:id/comments": taskComments,
  "/comments/:id": comment,
  "/focus-sessions": focusSessions,
  "/focus-sessions/current": currentFocus,
  "/focus-sessions/:id": focusSession,
  "/mcp-keys": mcpKeys,
  "/mcp-keys/:id": mcpKey,
  "/tasks/:id/attachments": taskAttachments,
  "/attachments/:id": attachment,
  "/attachments/:id/content": attachmentContent,
  "/attachments/:id/thumbnail": attachmentThumbnail,
  "/views/today": today,
  "/views/upcoming": upcoming,
  "/views/activity": activity,
  "/views/completed": completed,
  "/views/postponed": postponed,
  "/tasks/:id/history": taskHistory,
  "/search": search,
  "/storage": storage,
  "/storage/removal": storageRemoval,
  "/storage/retention": storageRetention,
  "/preferences": preferences,
  "/me": me,
  "/export": download,
  "/import/preview": preview,
  "/import/confirm": confirm,
  "/import/operations/:id": operation,
  "/import/sources/:source/preview": sourcePreview,
  "/import/sources/:source/confirm": sourceConfirm,
};

let runtime: ReturnType<typeof getRuntime>;
let admin: ReturnType<typeof connectDatabase>;

beforeAll(() => {
  process.env.AUTH_CLIENT_IP_HEADER = "x-feito-test-ip";
  runtime = getRuntime();
  admin = connectDatabase("IDENTITY_ADMIN_DATABASE_URL", 4);
});

afterAll(async () => {
  await Promise.all([runtime?.close(), admin?.close()]);
});

type RequestOptions = { raw?: string | Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array>; headers?: HeadersInit; signal?: AbortSignal };

export function send(
  method: Method, path: string, cookie?: string, body?: unknown, originAllowed = true, options: RequestOptions = {},
) {
  const origin = runtime.identity.config.origin;
  const addr = randomBytes(4).toString("hex");
  const headers = new Headers({ "x-feito-test-ip": `2001:db8::${addr.slice(0, 4)}:${addr.slice(4)}` });
  if (originAllowed) headers.set("Origin", origin);
  if (cookie) headers.set("Cookie", cookie);
  if (body !== undefined || options.raw !== undefined) headers.set("Content-Type", "application/json");
  new Headers(options.headers).forEach((value, name) => headers.set(name, value));
  const request = new Request(origin + "/api/v1" + path, {
    method, headers, signal: options.signal, body: options.raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    ...(options.raw instanceof ReadableStream && { duplex: "half" }),
  } as RequestInit);
  const [pathname] = path.split("?");
  const shared = /^\/public\/projects\/([^/]+)$/.exec(pathname);
  if (shared && method === "GET") return publicProject.GET(request, { params: Promise.resolve({ token: shared[1] }) });
  const managed = /^(\/admin\/(?:accounts|groups|invites))\/([^/]+)(.*)$/.exec(pathname);
  if (managed) return routes[`${managed[1]}/:id${managed[3]}`][method]!(request, { params: Promise.resolve({ id: managed[2] }) });
  const id = pathname.startsWith("/import/operations/") ? pathname.split("/").at(-1)! : pathname.split("/")[2] ?? "";
  const pattern = ["/projects/", "/sections/", "/tasks/", "/labels/", "/comments/", "/attachments/", "/mcp-keys/", "/import/operations/"].some((prefix) => pathname.startsWith(prefix))
    ? pathname.replace(`/${id}`, "/:id") : pathname;
  const focus = /^\/focus-sessions\/([^/]+)\/([^/]+)$/.exec(pathname);
  if (focus && method === "POST") return focusCommand.POST(request, { params: Promise.resolve({ id: focus[1], action: focus[2] }) });
  if (pathname.startsWith("/focus-sessions/") && pathname !== "/focus-sessions/current") {
    return routes["/focus-sessions/:id"][method]!(request, { params: Promise.resolve({ id }) });
  }
  const source = /^\/import\/sources\/([^/]+)\/(preview|confirm)$/.exec(pathname);
  if (source) {
    const handler = routes[`/import/sources/:source/${source[2]}`]?.[method];
    if (!handler) throw new Error(`Missing test route ${method} ${pathname}`);
    return handler(request, { params: Promise.resolve({ source: source[1] }) });
  }
  const handler = routes[pattern]?.[method];
  if (!handler) throw new Error(`Missing test route ${method} ${pattern}`);
  return handler(request, { params: Promise.resolve({ id }) });
}

export async function payload<T>(response: Response, status = 200) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  return await response.json() as T;
}

export async function failure(response: Response, status: number, code: string) {
  const body = await payload<{ error: { code: string; message: string; details?: unknown } }>(response, status);
  expect(body.error).toMatchObject({ code, message: expect.any(String) });
  return body.error;
}

/** Accounts start with only the Inbox. `"none"` keeps the first access of a new account, which creates the workspace. */
export async function accountFixture(provisional = false, workspace: "empty" | "none" = "empty") {
  const email = `${randomUUID()}@example.test`;
  const password = randomBytes(24).toString("base64url");
  const store = { db: admin.db, config: runtime.identity.config };
  const id = await createAccount(store, email, password);
  const [identity] = await admin.db.select({ tenantId: user.tenantId }).from(user).where(eq(user.id, id));
  if (workspace === "empty") await bootstrapWorkspace(runtime.db, runtime.keys, identity.tenantId, 0, async () => undefined);
  const response = await send("POST", "/auth/login", undefined, { email, password });
  expect(response.status).toBe(200);
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith("__Secure-feito.session_token="))?.split(";")[0];
  expect(cookie).toBeDefined();
  const call = (method: Method, path: string, body?: unknown, options?: RequestOptions) =>
    send(method, path, cookie, body, true, options);
  if (!provisional) {
    const updated = await call("POST", "/auth/password", {
      currentPassword: password, newPassword: randomBytes(24).toString("base64url"),
    });
    expect(updated.status).toBe(204);
  }
  return Object.assign(call, {
    tenantId: identity.tenantId,
    administer: (action: AccountAction, newPassword?: string) => administerAccount(store, action, email, newPassword),
  });
}

export type Client = Awaited<ReturnType<typeof accountFixture>>;

export const newProject = (call: Client, name = "Projeto") =>
  call("POST", "/projects", { name }).then((res) => payload<ProjectPage["project"]>(res, 201));
export const newSection = (call: Client, projectId: string, name = "Seção") =>
  call("POST", `/projects/${projectId}/sections`, { name }).then((res) => payload<Resource>(res, 201));
export const newLabel = (call: Client, name = "Etiqueta") =>
  call("POST", "/labels", { name }).then((res) => payload<Navigation["labels"][number]>(res, 201));
export const newTask = (call: Client, title: string, fields: Record<string, unknown> = {}) =>
  call("POST", "/tasks", { title, ...fields }).then((res) => payload<Task>(res, 201));
export const getTaskById = (call: Client, id: string) => call("GET", `/tasks/${id}`).then((res) => payload<Task>(res));
export const page = (call: Client, id: string, query = "") =>
  call("GET", `/projects/${id}${query}`).then((res) => payload<ProjectPage>(res));
export const nav = (call: Client) => call("GET", "/navigation").then((res) => payload<Navigation>(res));
export const completeTaskById = (call: Client, task: Resource, includeChildren?: boolean) =>
  call("POST", `/tasks/${task.id}/complete`, { revision: task.revision, includeChildren })
    .then((res) => payload<Awaited<ReturnType<typeof completeTask>>>(res));
export const position = (projectId: string, sectionId: string | null = null, parentId: string | null = null) =>
  ({ type: "position" as const, projectId, sectionId, parentId });
export const moveRequest = (call: Client, task: Resource, target: unknown) =>
  call("POST", `/tasks/${task.id}/move`, { revision: task.revision, target });
export const moveResult = (response: Response) => payload<Awaited<ReturnType<typeof moveTask>>>(response);

/** Adds the initial content as the end of the first access does: an operation of the device queue. */
export async function addStarter(client: Client, choice: StarterChoice) {
  const ids = Array.from({ length: starterIdCount }, () => randomUUID());
  return payload<DesktopWriteResult>(await client("POST", "/desktop-sync", {
    id: randomUUID(), authoredAt: new Date().toISOString(), method: "POST", path: "/starter", body: { ...choice, ids },
  }));
}

export function productAccess(client: Client) {
  return { db: runtime.db, keys: runtime.keys, tenantId: client.tenantId };
}
