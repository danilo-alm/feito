import { expect, type Page } from "@playwright/test";
import {
  ACCOUNT_EVENTS_PAGE, type AdminAccount, type AdminEvent, type AdminInstallation, type AdminOverview, type LimitGroup, type LimitOverrides,
} from "@feito/core/admin";
import type { AttachmentStorage, Session } from "@feito/core/types";
import { answerServer, mockDesktop, newPortugueseWorkspace, type ServerRequest } from "./fixtures";

const MB = 1024 ** 2;
const GB = 1024 * MB;
export const NOW = new Date("2026-12-21T18:24:00-03:00");
export const PASSWORD = "senha-de-teste";
const id = (last: number) => `019c82aa-0000-7000-8000-${String(last).padStart(12, "0")}`;
export const ids = { marina: id(1), rafael: id(2), beatriz: id(3), helena: id(4), tomas: id(5), otavio: id(6), standard: id(11), family: id(12), blocked: id(13) };
const at = (local: string) => new Date(`${local}:00-03:00`).toISOString();

const event = (number: number, when: string, action: AdminEvent["action"], target: string | null, details: AdminEvent["details"] = {},
  actor: string | null = "marina@example.org", actorKind: AdminEvent["actorKind"] = "account"): AdminEvent =>
  ({ id: number, at: at(when), actorKind, actor, action, target, details });

/** Uma instalação de exemplo que responde e muda como o servidor, sem as regras dele: essas têm testes próprios. */
export function sampleInstallation() {
  const account = (accountId: string, email: string, groupId: string, bytes: number, attachments: number, lastSeenAt: string, more: Partial<AdminAccount> = {}): AdminAccount => ({
    id: accountId, email, enabled: true, admin: false, groupId, overrides: {}, createdAt: at("2026-08-03T11:00"), createdBy: "marina@example.org",
    lastSeenAt: at(lastSeenAt), usage: { bytes, attachments, publicLinks: 0 }, ...more,
  });
  const group = (groupId: string, name: string | null, more: Partial<LimitGroup> = {}): LimitGroup =>
    ({ id: groupId, name, isDefault: false, attachments: true, storageBytes: 5 * GB, fileBytes: null, mcp: true, publicLinks: true, ...more });
  const overview: AdminOverview = {
    accounts: [
      account(ids.marina, "marina@example.org", ids.family, 1.2 * GB, 96, "2026-12-21T18:24", { admin: true, createdBy: null }),
      account(ids.rafael, "rafael@example.org", ids.standard, 3.1 * GB, 214, "2026-12-21T14:20", {
        overrides: { storageBytes: 10 * GB }, usage: { bytes: 3.1 * GB, attachments: 214, publicLinks: 2 },
      }),
      account(ids.beatriz, "beatriz@example.org", ids.standard, 4.9 * GB, 301, "2026-12-20T22:05"),
      account(ids.helena, "helena@example.org", ids.standard, 312 * MB, 18, "2026-12-19T08:12"),
      account(ids.tomas, "tomas@example.org", ids.blocked, 0, 0, "2026-12-18T10:00"),
      account(ids.otavio, "otavio@example.org", ids.standard, 640 * MB, 39, "2026-11-02T10:00", { enabled: false }),
    ],
    groups: [
      group(ids.standard, null, { isDefault: true }), group(ids.family, "Família", { storageBytes: null }),
      group(ids.blocked, "Sem anexos", { attachments: false, publicLinks: false }),
    ],
    invites: [
      { id: id(21), email: null, groupId: ids.standard, createdAt: at("2026-12-21T18:24"), expiresAt: at("2026-12-28T18:24"), expired: false },
      { id: id(22), email: "joana@example.org", groupId: ids.standard, createdAt: at("2026-12-21T18:20"), expiresAt: at("2026-12-28T18:20"), expired: false },
      { id: id(23), email: "caio@example.org", groupId: ids.standard, createdAt: at("2026-12-13T10:02"), expiresAt: at("2026-12-20T10:02"), expired: true },
    ],
    maxFileBytes: 50 * MB, version: "1.8.0",
  };
  const rafael = "rafael@example.org";
  const events = [
    event(24, "2026-12-21T18:24", "invite.created", null),
    event(23, "2026-12-21T18:20", "invite.created", "joana@example.org"),
    event(22, "2026-12-21T18:17", "admin.opened", null),
    event(21, "2026-12-20T10:02", "invite.expired", "caio@example.org", {}, null, "automatic"),
    event(20, "2026-12-20T09:55", "account.signed_out", "tomas@example.org"),
    event(19, "2026-12-12T09:41", "account.limits", rafael, { change: { limit: "storageBytes", from: 5 * GB, to: 10 * GB } }),
    event(18, "2026-12-12T09:30", "group.created", null, { group: "Sem anexos" }),
    event(17, "2026-12-12T09:12", "password_link.created", "helena@example.org"),
    event(16, "2026-11-04T20:13", "password_link.used", rafael, {}, rafael),
    event(15, "2026-11-04T19:58", "password_link.created", rafael),
    ...Array.from({ length: 7 }, (_, index) => event(14 - index, `2026-10-${String(20 - index).padStart(2, "0")}T09:00`, "account.signed_out", rafael)),
    event(2, "2026-08-03T11:20", "account.joined", rafael, {}, rafael),
    event(1, "2026-08-03T11:00", "admin.granted", "marina@example.org", {}, null, "terminal"),
  ];
  const installation: AdminInstallation = {
    version: "1.8.0", release: { version: "1.8.0", url: "", newer: false, checkedAt: at("2026-12-21T17:40") },
    database: { version: "18.1", bytes: 214 * MB }, storage: true, backupAt: at("2026-12-21T03:12"),
  };
  return { overview, events, installation };
}

/** Desktop conectado a um servidor com administração. Devolve o estado, que os testes conferem e mudam. */
export async function mockAdministration(page: Page, { session = {}, storage }: { session?: Partial<Session>; storage?: Partial<AttachmentStorage> } = {}) {
  await page.clock.setFixedTime(NOW);
  const state = { ...sampleInstallation(), unlocked: false, session: { admin: true, ...session } as Partial<Session>, requests: [] as ServerRequest[] };
  const failure = (status: number, code: string, message: string) => ({ status, body: { error: { code, message } } });
  const link = (email: string | null) => ({ status: 201, body: { id: id(31), token: "W7XF-29KP-QM4T-HV8C-3RNJ-6YDA", email, expiresAt: at("2026-12-28T18:24") } });
  const user = { id: ids.marina, email: "marina@example.org" };

  await answerServer(page, (request) => {
    const { method, path } = request;
    const route = path.replace("/api/v1", "");
    if (route === "/auth/session") return { status: 200, body: { user, mustChangePassword: false, ...state.session } };
    if (route === "/storage" && storage) return { status: 200, body: {
      bytes: 0, count: 0, taskCount: 0, open: 0, completed: 0, archived: 0, measuring: 0, largest: [], retentionDays: null, limitBytes: null, allowed: true, ...storage,
    } };
    if (route === "/auth/password-notice") {
      state.requests.push(request);
      delete state.session.passwordNotice;
      return { status: 204, body: null };
    }
    if (!route.startsWith("/admin/")) return;
    state.requests.push(request);
    const { overview, events } = state;
    const body = (request.body ?? {}) as Record<string, unknown>;
    if (route === "/admin/unlock") {
      if (body.password !== PASSWORD) return failure(403, "INVALID_CREDENTIALS", "Senha incorreta.");
      state.unlocked = true;
      return { status: 200, body: { until: at("2026-12-21T18:39") } };
    }
    if (!state.unlocked) return failure(403, "ADMIN_LOCKED", "Confirme sua senha para abrir a administração.");
    if (route === "/admin/overview") return { status: 200, body: overview };
    if (route === "/admin/installation") return { status: 200, body: state.installation };
    if (route === "/admin/events") {
      const prefix = { accounts: "account.", links: "invite.", limits: "group.", admin: "admin." }[body.filter as string] ?? "";
      const found = events.filter(({ action, target }) => action.startsWith(prefix) && (!body.account || target?.includes(body.account as string)));
      return { status: 200, body: { events: found, next: null } };
    }
    const [, , kind, key, action] = route.split(/[/?]/);
    const account = overview.accounts.find((item) => item.id === key);
    if (kind === "accounts" && account) {
      const mine = events.filter(({ target }) => target === account.email);
      if (action === "events") {
        const start = (Number(route.split("page=")[1]) - 1) * ACCOUNT_EVENTS_PAGE;
        return { status: 200, body: { events: mine.slice(start, start + ACCOUNT_EVENTS_PAGE), total: mine.length } };
      }
      if (action === "password-link") return link(account.email);
      if (action === "sign-out") return { status: 204, body: null };
      if (method === "GET") return { status: 200, body: { sessions: 2, mcpKeys: 1, events: mine.slice(0, 2), eventCount: mine.length } };
      if (method === "DELETE") overview.accounts = overview.accounts.filter((item) => item !== account);
      else Object.assign(account, body as { overrides: LimitOverrides });
      return { status: 204, body: null };
    }
    if (kind === "invites" && method === "DELETE") {
      overview.invites = overview.invites.filter((invite) => invite.id !== key);
      return { status: 204, body: null };
    }
    if (kind === "invites") return link(action === "renew" ? overview.invites.find((invite) => invite.id === key)!.email : body.email as string | null);
    if (kind === "groups" && !key) {
      overview.groups.push({ ...body, id: id(14), isDefault: false } as LimitGroup);
      return { status: 201, body: { id: id(14) } };
    }
    const group = overview.groups.find((item) => item.id === key);
    if (kind === "groups" && group) {
      if (method === "DELETE") overview.groups = overview.groups.filter((item) => item !== group);
      else Object.assign(group, body);
      return { status: 204, body: null };
    }
    return failure(404, "NOT_FOUND", "Recurso não encontrado.");
  });
  const workspace = newPortugueseWorkspace();
  workspace.preferences.timezone = "America/Sao_Paulo";
  workspace.preferences.displayName = "Marina";
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "server", server: {
    origin: "https://tarefas.example.org", user, confirmed: workspace, working: workspace, pending: [], cursor: 0,
  } } }, true);
  return state;
}

export async function openAdministration(page: Page, path = "/admin") {
  await page.goto(`/#${path}`);
  await page.getByLabel("Senha de marina@example.org").fill(PASSWORD);
  await page.getByRole("button", { name: "Abrir a administração" }).click();
  await expect(page.getByRole("heading", { name: "Confirme sua senha" })).toHaveCount(0);
}
