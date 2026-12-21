import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  AccountLinkInfo, AdminAccount, AdminAccountDetail, AdminEventPage, AdminHistory, AdminInstallation, AdminLink, AdminOverview, LimitGroup,
} from "@feito/core/admin";
import type { AttachmentStorage, CreatedMcpKey, ProjectShare, Session, TaskAttachments } from "@feito/core/types";
import { POST as mcpRoute } from "@/app/api/mcp/route";
import { removeDueObjects } from "@/server/attachments/cleanup";
import { connectDatabase } from "@/server/db/client";
import { accountLink, attachmentObjects, session, taskAttachments, tasks, tenantKeys, tenants, user } from "@/server/db/schema";
import { withTenant } from "@/server/db/tenant";
import { getRuntime } from "@/server/runtime";
import { administerAccount } from "@/server/services/admin";
import { accountFixture, failure, newProject, newTask, payload, productAccess, send, type Client } from "./product-client";

const PASSWORD = "senha sintética 1";
let store: ReturnType<typeof connectDatabase>;
const cli = () => ({ db: store.db, config: getRuntime().identity.config });

beforeAll(async () => {
  store = connectDatabase("IDENTITY_ADMIN_DATABASE_URL", 2);
  // Only this file promotes accounts, and an earlier run may have left some.
  await store.db.update(user).set({ isAdmin: false });
});
afterAll(() => store.close());

type Person = { client: Client; id: string; email: string };
async function person(): Promise<Person> {
  const client = await accountFixture();
  const { user: { id, email } } = await payload<Session>(await client("GET", "/auth/session"));
  return { client, id, email };
}

/** Signs in with a known password, which the fixture keeps to itself. */
async function signIn(email: string, password: string) {
  const response = await send("POST", "/auth/login", undefined, { email, password });
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith("__Secure-feito.session_token="))?.split(";")[0];
  return { response, client: ((method, path, body, options) => send(method, path, cookie, body, true, options)) as Client };
}

async function administrator() {
  const { id, email } = await person();
  await administerAccount(cli(), "account:grant-admin", email);
  await administerAccount(cli(), "account:reset-password", email, "provisória 1");
  const provisional = await signIn(email, "provisória 1");
  expect((await provisional.client("POST", "/auth/password", { currentPassword: "provisória 1", newPassword: PASSWORD })).status).toBe(204);
  expect(await payload(await provisional.client("POST", "/admin/unlock", { password: PASSWORD }))).toEqual({ until: expect.any(String) });
  return { client: provisional.client, id, email };
}
const demote = (email: string) => administerAccount(cli(), "account:revoke-admin", email);

const overview = async (admin: Client) => payload<AdminOverview>(await admin("GET", "/admin/overview"));
const find = async (admin: Client, id: string) => (await overview(admin)).accounts.find((item) => item.id === id) as AdminAccount;
const events = async (admin: Client, id: string) =>
  (await payload<AdminEventPage>(await admin("GET", `/admin/accounts/${id}/events?page=1`))).events;
const state = async (client: Client) => payload<Session>(await client("GET", "/auth/session"));
const done = async (response: Promise<Response>) => expect((await response).status).toBe(204);
const limits = { attachments: true, storageBytes: null, fileBytes: null, mcp: true, publicLinks: true };

function upload(client: Client, taskId: string, size: number) {
  return client("POST", `/tasks/${taskId}/attachments`, undefined, {
    raw: Buffer.alloc(size, 1),
    headers: { "content-type": "text/plain", "content-length": String(size), "x-attachment-id": randomUUID(), "x-file-name": "a.txt" },
  });
}

describe("acesso à administração", () => {
  it("exige a conta promovida, a senha confirmada há pouco e a origem, e fecha ao perder a função", async () => {
    const common = await person();
    expect((await state(common.client)).admin).toBe(false);
    await failure(await common.client("GET", "/admin/overview"), 403, "ADMIN_REQUIRED");
    await failure(await common.client("POST", "/admin/unlock", { password: "x" }), 403, "ADMIN_REQUIRED");
    await failure(await send("GET", "/admin/overview"), 401, "UNAUTHENTICATED");

    const admin = await administrator();
    expect((await state(admin.client)).admin).toBe(true);
    expect((await overview(admin.client)).accounts.map(({ id }) => id)).toContain(common.id);

    // Another session of the same account needs the password again.
    const other = await signIn(admin.email, PASSWORD);
    await failure(await other.client("GET", "/admin/overview"), 403, "ADMIN_LOCKED");
    await failure(await other.client("POST", "/admin/unlock", { password: "errada" }), 403, "INVALID_CREDENTIALS");
    await failure(await other.client("GET", "/admin/overview"), 403, "ADMIN_LOCKED");

    await store.db.update(session).set({ adminUntil: sql`now() - interval '1 second'` }).where(eq(session.userId, admin.id));
    await failure(await admin.client("GET", "/admin/overview"), 403, "ADMIN_LOCKED");
    await payload(await admin.client("POST", "/admin/unlock", { password: PASSWORD }));
    await demote(admin.email);
    await failure(await admin.client("GET", "/admin/overview"), 403, "ADMIN_REQUIRED");
  });

  it("recusa escrita de outra origem", async () => {
    await failure(await send("POST", "/admin/unlock", undefined, { password: PASSWORD }, false), 403, "FORBIDDEN_ORIGIN");
    await failure(await send("POST", "/admin/groups", undefined, { name: "x", ...limits }, false), 403, "FORBIDDEN_ORIGIN");
    await failure(await send("POST", "/auth/link/read", undefined, { token: "x".repeat(29) }, false), 403, "FORBIDDEN_ORIGIN");
  });

  it("nunca deixa a instalação sem quem administre, nem quando duas pessoas se rebaixam ao mesmo tempo", async () => {
    const [first, second] = [await administrator(), await administrator()];
    const results = await Promise.all([
      first.client("PATCH", `/admin/accounts/${second.id}`, { admin: false }),
      second.client("PATCH", `/admin/accounts/${first.id}`, { admin: false }),
    ]);
    // The one that waited finds that it lost the role.
    expect(results.map(({ status }) => status).sort()).toEqual([204, 403]);
    const left = results[0].status === 204 ? first : second;
    for (const patch of [{ admin: false }, { enabled: false }]) {
      await failure(await left.client("PATCH", `/admin/accounts/${left.id}`, patch), 409, "LAST_ADMIN");
    }
    await failure(await left.client("DELETE", `/admin/accounts/${left.id}`), 409, "LAST_ADMIN");
    expect((await find(left.client, left.id)).enabled).toBe(true);
    await demote(left.email);
  });
});

describe("convites e links de senha", () => {
  it("cria a conta por convite com e-mail, uma única vez, no grupo escolhido", async () => {
    const admin = await administrator();
    const { id: groupId } = await payload<{ id: string }>(await admin.client("POST", "/admin/groups", { name: `G ${randomUUID()}`, ...limits, mcp: false }), 201);
    const email = `${randomUUID()}@example.test`;
    const invite = await payload<AdminLink>(await admin.client("POST", "/admin/invites", { email, groupId, days: 7 }), 201);
    expect(invite.token).toMatch(/^(?:\w{4}-){5}\w{4}$/);
    const [stored] = await store.db.select().from(accountLink).where(eq(accountLink.id, invite.id));
    expect(stored.tokenHash.toString("utf8")).not.toContain(invite.token);
    await failure(await admin.client("POST", "/admin/invites", { email, groupId, days: 7 }), 409, "INVITE_EXISTS");
    await failure(await admin.client("POST", "/admin/invites", { email: admin.email, groupId, days: 7 }), 409, "EMAIL_TAKEN");

    expect(await payload<AccountLinkInfo>(await send("POST", "/auth/link/read", undefined, { token: invite.token })))
      .toEqual({ kind: "invite", email, createdBy: admin.email });
    await failure(await send("POST", "/auth/link/accept", undefined, { token: invite.token, password: "abc" }), 422, "WEAK_PASSWORD");
    const accepted = await Promise.all([1, 2].map(() => send("POST", "/auth/link/accept", undefined, { token: invite.token, email: "outro@example.test", password: PASSWORD })));
    expect(accepted.map(({ status }) => status).sort()).toEqual([200, 410]);
    await failure(await send("POST", "/auth/link/read", undefined, { token: invite.token }), 410, "LINK_EXPIRED");

    const joined = await signIn(email, PASSWORD);
    // The invited e-mail wins over the one sent by the person.
    expect(await payload<Session>(joined.response)).toMatchObject({ user: { email }, mustChangePassword: false, admin: false, limits: { mcp: false } });
    const account = (await overview(admin.client)).accounts.find((item) => item.email === email)!;
    expect(account).toMatchObject({ groupId, createdBy: admin.email, enabled: true });
    expect((await events(admin.client, account.id)).map(({ action }) => action)).toEqual(["account.joined", "invite.created"]);
    await demote(admin.email);
  });

  it("no convite sem e-mail a pessoa escolhe o dela; renovar e cancelar invalidam o link anterior", async () => {
    const admin = await administrator();
    const groupId = (await overview(admin.client)).groups.find(({ isDefault }) => isDefault)!.id;
    const first = await payload<AdminLink>(await admin.client("POST", "/admin/invites", { email: null, groupId, days: 1 }), 201);
    const renewed = await payload<AdminLink>(await admin.client("POST", `/admin/invites/${first.id}/renew`), 201);
    await failure(await send("POST", "/auth/link/read", undefined, { token: first.token }), 410, "LINK_EXPIRED");
    await failure(await send("POST", "/auth/link/accept", undefined, { token: renewed.token, password: PASSWORD }), 422, "VALIDATION_FAILED");
    await failure(await send("POST", "/auth/link/accept", undefined, { token: renewed.token, email: admin.email, password: PASSWORD }), 409, "EMAIL_TAKEN");
    const email = `${randomUUID()}@example.test`;
    expect(await payload(await send("POST", "/auth/link/accept", undefined, { token: renewed.token, email: email.toUpperCase(), password: PASSWORD }))).toEqual({ email });

    const other = await payload<AdminLink>(await admin.client("POST", "/admin/invites", { email: null, groupId, days: 30 }), 201);
    await done(admin.client("DELETE", `/admin/invites/${other.id}`));
    await failure(await send("POST", "/auth/link/read", undefined, { token: other.token }), 410, "LINK_EXPIRED");

    // An invitation that ran out stays on the list and enters the history once.
    const late = `${randomUUID()}@example.test`;
    const expired = await payload<AdminLink>(await admin.client("POST", "/admin/invites", { email: late, groupId, days: 1 }), 201);
    await store.db.update(accountLink).set({ expiresAt: sql`now() - interval '1 minute'` }).where(eq(accountLink.id, expired.id));
    expect((await overview(admin.client)).invites.find(({ id }) => id === expired.id)).toMatchObject({ expired: true });
    await overview(admin.client);
    const history = await payload<AdminHistory>(await admin.client("POST", "/admin/events", { account: late }));
    expect(history.events.filter(({ action }) => action === "invite.expired")).toMatchObject([{ actorKind: "automatic", actor: null, target: late }]);
    await demote(admin.email);
  });

  it("o link de senha troca a senha, encerra o resto e deixa um aviso até a pessoa ver", async () => {
    const admin = await administrator();
    const target = await person();
    const key = await payload<CreatedMcpKey>(await target.client("POST", "/mcp-keys", { name: "Claude" }), 201);
    const old = await payload<AdminLink>(await admin.client("POST", `/admin/accounts/${target.id}/password-link`), 201);
    const link = await payload<AdminLink>(await admin.client("POST", `/admin/accounts/${target.id}/password-link`), 201);
    await failure(await send("POST", "/auth/link/read", undefined, { token: old.token }), 410, "LINK_EXPIRED");
    // Until the link is used, everything keeps working.
    expect((await target.client("GET", "/auth/session")).status).toBe(200);

    expect(await payload(await send("POST", "/auth/link/accept", undefined, { token: link.token, password: PASSWORD }))).toEqual({ email: target.email });
    await failure(await target.client("GET", "/auth/session"), 401, "UNAUTHENTICATED");
    await failure(await mcp(key.secret), 401, "INVALID_MCP_KEY");
    const { client, response } = await signIn(target.email, PASSWORD);
    expect((await payload<Session>(response)).passwordNotice).toEqual({ by: admin.email, at: expect.any(String) });
    await done(client("DELETE", "/auth/password-notice"));
    expect((await state(client)).passwordNotice).toBeNull();
    expect((await events(admin.client, target.id)).slice(0, 2).map(({ action, actor }) => [action, actor]))
      .toEqual([["password_link.used", target.email], ["password_link.created", admin.email]]);

    await done(admin.client("PATCH", `/admin/accounts/${target.id}`, { enabled: false }));
    await failure(await admin.client("POST", `/admin/accounts/${target.id}/password-link`), 409, "ACCOUNT_DISABLED");
    await demote(admin.email);
  });
});

function mcp(secret: string) {
  return mcpRoute(new Request(`${getRuntime().identity.config.origin}/api/mcp`, {
    method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
  }));
}

describe("limites", () => {
  it("aplica anexos, espaço, tamanho, MCP e links públicos, por grupo e por exceção, sem apagar nada", async () => {
    const admin = await administrator();
    const target = await person();
    const { client } = target;
    const task = await newTask(client, "Com anexo");
    const path = `/admin/accounts/${target.id}`;
    const { id: groupId } = await payload<{ id: string }>(await admin.client("POST", "/admin/groups", { name: `L ${randomUUID()}`, ...limits, storageBytes: 100, fileBytes: 60 }), 201);
    await done(admin.client("PATCH", path, { groupId }));
    expect(await payload<TaskAttachments>(await client("GET", `/tasks/${task.id}/attachments`))).toMatchObject({ maxBytes: 60 });
    expect((await upload(client, task.id, 60)).status).toBe(201);
    await failure(await upload(client, task.id, 61), 413, "ATTACHMENT_TOO_LARGE");
    // Together they would pass the space: the check runs again under the lock of the account.
    const parallel = await Promise.all([upload(client, task.id, 40), upload(client, task.id, 40)]);
    expect(parallel.map(({ status }) => status).sort()).toEqual([201, 413]);
    expect(await payload<AttachmentStorage>(await client("GET", "/storage"))).toMatchObject({ bytes: 100, limitBytes: 100, allowed: true });
    expect((await find(admin.client, target.id)).usage).toEqual({ bytes: 100, attachments: 2, publicLinks: 0 });

    await done(admin.client("PATCH", path, { overrides: { storageBytes: null } }));
    expect((await upload(client, task.id, 1)).status).toBe(201);

    const project = await newProject(client, "Público");
    const share = await payload<ProjectShare>(await client("PUT", `/projects/${project.id}/share`));
    const key = await payload<CreatedMcpKey>(await client("POST", "/mcp-keys", { name: "Claude" }), 201);
    expect((await send("GET", `/public/projects/${share.token}`)).status).toBe(200);
    expect((await mcp(key.secret)).status).toBe(200);
    await done(admin.client("PATCH", path, { overrides: { attachments: false, mcp: false, publicLinks: false } }));
    await failure(await upload(client, task.id, 1), 403, "ATTACHMENTS_DISABLED");
    const list = await payload<TaskAttachments>(await client("GET", `/tasks/${task.id}/attachments`));
    expect(list).toMatchObject({ disabled: true });
    expect(list.attachments).toHaveLength(3);
    expect((await client("GET", `/attachments/${list.attachments[0].id}/content`)).status).toBe(200);
    await failure(await mcp(key.secret), 403, "MCP_DISABLED");
    await failure(await client("POST", "/mcp-keys", { name: "Outra" }), 403, "MCP_DISABLED");
    await failure(await send("GET", `/public/projects/${share.token}`), 404, "NOT_FOUND");
    await failure(await client("PUT", `/projects/${project.id}/share`), 403, "PUBLIC_LINKS_DISABLED");
    expect((await state(client)).limits).toEqual({ attachments: false, storageBytes: 100, fileBytes: 60, mcp: false, publicLinks: false });

    // Allowing again brings back the same key and the same link.
    await done(admin.client("PATCH", path, { overrides: {} }));
    expect((await mcp(key.secret)).status).toBe(200);
    expect((await send("GET", `/public/projects/${share.token}`)).status).toBe(200);
    // A disabled account has no public page either.
    await done(admin.client("PATCH", path, { enabled: false }));
    await failure(await send("GET", `/public/projects/${share.token}`), 404, "NOT_FOUND");
    await demote(admin.email);
  });

  it("mantém um grupo para contas novas e leva as contas do grupo excluído para ele", async () => {
    const admin = await administrator();
    const initial = (await overview(admin.client)).groups.find(({ isDefault }) => isDefault) as LimitGroup;
    await failure(await admin.client("DELETE", `/admin/groups/${initial.id}`), 409, "DEFAULT_GROUP");
    const name = `N ${randomUUID()}`;
    const { id } = await payload<{ id: string }>(await admin.client("POST", "/admin/groups", { name, ...limits }), 201);
    await failure(await admin.client("POST", "/admin/groups", { name: name.toUpperCase(), ...limits }), 409, "GROUP_NAME_TAKEN");
    const target = await person();
    await done(admin.client("PATCH", `/admin/accounts/${target.id}`, { groupId: id }));
    await done(admin.client("PATCH", `/admin/groups/${id}`, { isDefault: true }));
    expect((await overview(admin.client)).groups.filter(({ isDefault }) => isDefault).map((group) => group.id)).toEqual([id]);
    // Other test files create accounts meanwhile: the initial group goes back right away.
    await done(admin.client("PATCH", `/admin/groups/${initial.id}`, { isDefault: true }));
    await done(admin.client("PATCH", `/admin/groups/${id}`, { storageBytes: 5, name: `${name} b` }));
    await done(admin.client("DELETE", `/admin/groups/${id}`));
    expect((await find(admin.client, target.id)).groupId).toBe(initial.id);
    await demote(admin.email);
  });
});

describe("contas", () => {
  it("encerra as sessões, desativa e reativa", async () => {
    const admin = await administrator();
    const target = await person();
    await payload(await target.client("POST", "/mcp-keys", { name: "Claude" }), 201);
    expect(await payload<AdminAccountDetail>(await admin.client("GET", `/admin/accounts/${target.id}`))).toMatchObject({ sessions: 1, mcpKeys: 1 });
    await done(admin.client("POST", `/admin/accounts/${target.id}/sign-out`));
    await failure(await target.client("GET", "/auth/session"), 401, "UNAUTHENTICATED");
    expect(await payload<AdminAccountDetail>(await admin.client("GET", `/admin/accounts/${target.id}`)))
      .toMatchObject({ sessions: 0, mcpKeys: 0, events: [{ action: "account.signed_out", actor: admin.email }, { action: "account.created" }] });
    await done(admin.client("PATCH", `/admin/accounts/${target.id}`, { enabled: false }));
    await failure(await admin.client("PATCH", `/admin/accounts/${target.id}`, { admin: true }), 409, "ACCOUNT_DISABLED");
    await done(admin.client("PATCH", `/admin/accounts/${target.id}`, { enabled: true }));
    expect((await find(admin.client, target.id)).enabled).toBe(true);
    await demote(admin.email);
  });

  it("exclui a conta com os dados e os objetos dela, só dela, e guarda o registro", async () => {
    const admin = await administrator();
    const [target, neighbour] = [await person(), await person()];
    const project = await newProject(target.client, "Some");
    const task = await newTask(target.client, "Some", { projectId: project.id });
    await newTask(neighbour.client, "Fica");
    expect((await upload(target.client, task.id, 10)).status).toBe(201);
    await payload(await target.client("PUT", `/projects/${project.id}/share`));
    const access = productAccess(target.client);
    const [object] = await withTenant(access.db, access.tenantId, (tx) => tx.select().from(taskAttachments));

    await done(admin.client("DELETE", `/admin/accounts/${target.id}`));
    await failure(await target.client("GET", "/auth/session"), 401, "UNAUTHENTICATED");
    expect((await overview(admin.client)).accounts.map(({ id }) => id)).not.toContain(target.id);
    await failure(await admin.client("DELETE", `/admin/accounts/${target.id}`), 404, "NOT_FOUND");
    const left = () => withTenant(access.db, access.tenantId, async (tx) => ({
      tasks: (await tx.select().from(tasks)).length, keys: (await tx.select().from(tenantKeys)).length,
      objects: (await tx.select().from(attachmentObjects)).map(({ objectKey }) => objectKey), tenants: (await tx.select().from(tenants)).length,
    }));
    expect(await left()).toEqual({ tasks: 0, keys: 1, objects: [object.objectKey], tenants: 1 });
    const { store: objects } = getRuntime().attachments;
    expect(await objects.size(object.objectKey)).toBeGreaterThan(0);
    await removeDueObjects(access.db, objects);
    expect(await objects.size(object.objectKey)).toBeUndefined();
    expect(await left()).toEqual({ tasks: 0, keys: 0, objects: [], tenants: 0 });

    const history = await payload<AdminHistory>(await admin.client("POST", "/admin/events", { account: target.email, filter: "accounts" }));
    expect(history.events.map(({ action }) => action)).toEqual(["account.deleted", "account.created"]);
    const neighbourAccess = productAccess(neighbour.client);
    expect(await withTenant(neighbourAccess.db, neighbourAccess.tenantId, (tx) => tx.select().from(tasks))).toHaveLength(1);
    await demote(admin.email);
  });

  it("pagina o histórico sem repetir nem pular, e mostra a instalação", async () => {
    const admin = await administrator();
    const target = await person();
    for (let turn = 0; turn < 17; turn++) await done(admin.client("PATCH", `/admin/accounts/${target.id}`, { overrides: { attachments: turn % 2 === 0, mcp: turn % 2 === 0 } }));
    const seen: number[] = [];
    let cursor: string | undefined;
    do {
      const page = await payload<AdminHistory>(await admin.client("POST", "/admin/events", { account: target.email, ...(cursor && { cursor }) }));
      seen.push(...page.events.map(({ id }) => id));
      cursor = page.next ?? undefined;
    } while (cursor);
    expect(seen).toHaveLength(35);
    expect(new Set(seen).size).toBe(35);
    const second = await payload<AdminEventPage>(await admin.client("GET", `/admin/accounts/${target.id}/events?page=5`));
    expect(second).toMatchObject({ total: 35 });
    expect(second.events).toHaveLength(3);
    await failure(await admin.client("POST", "/admin/events", { cursor: "x" }), 422, "VALIDATION_FAILED");

    expect(await payload<AdminInstallation>(await admin.client("GET", "/admin/installation"))).toMatchObject({
      version: expect.stringMatching(/^\d+\.\d+\.\d+/), storage: true, database: { version: expect.stringMatching(/^18/), bytes: expect.any(Number) },
    });
    await demote(admin.email);
  });

  it("a credencial da administração não lê nenhuma linha do domínio", async () => {
    await expect(store.db.select().from(tasks)).rejects.toMatchObject({ cause: { code: "42501" } });
    await expect(store.db.select().from(tenants).where(and(eq(tenants.id, randomUUID())))).rejects.toMatchObject({ cause: { code: "42501" } });
  });
});
