import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import type { FocusSession as StoredSession } from "@feito/core/domain/focus";
import type { FocusHistory, FocusSession, FocusSessionView } from "@feito/core/types";
import type { DesktopWriteResult } from "@/server/db/desktop-sync";
import { activateDek, rekeyWithActiveDek } from "@/server/db/rotation";
import { focusSessions } from "@/server/db/schema";
import { withTenant } from "@/server/db/tenant";
import { accountFixture, failure, newTask, payload, productAccess, send, type Client } from "./product-client";

// Dados sintéticos em PostgreSQL descartável.
const settings = { focusMinutes: 25, breakMinutes: 5, longBreakMinutes: 15, longBreakEvery: 4 };
const start = (client: Client, scope: unknown = { kind: "free" }) =>
  client("POST", "/focus-sessions", { scope, settings }).then((response) => payload<FocusSession>(response, 201));
const current = (client: Client) =>
  client("GET", "/focus-sessions/current").then((response) => payload<FocusSessionView>(response));
const revisionOf = (client: Client) =>
  client("GET", "/desktop-sync?cursor=0").then((response) => payload<{ cursor: number }>(response)).then(({ cursor }) => cursor);

test("começa, comanda e edita sessões cifradas; uma nova sessão encerra a anterior", async () => {
  const client = await accountFixture();
  expect((await current(client)).session).toBeNull();
  const task = await newTask(client, "Planejada");
  const base = await revisionOf(client);

  const first = await start(client, { kind: "tasks", taskIds: [task.id] });
  expect(first).toMatchObject({ revision: 1, endedAt: null, segments: [{ phase: "focus", endedAt: null }] });
  expect(await revisionOf(client)).toBe(base + 1);
  const view = await current(client);
  expect(view.session?.id).toBe(first.id);
  expect(view.plan.map(({ id }) => id)).toEqual([task.id]);

  const paused = await payload<FocusSession>(await client("POST", `/focus-sessions/${first.id}/pause`, { segment: 0 }));
  expect(paused).toMatchObject({ revision: 2, segments: [{ pausedAt: expect.any(String) }] });
  await failure(await client("POST", `/focus-sessions/${first.id}/pause`, { segment: 0 }), 409, "FOCUS_STATE_CHANGED");
  await failure(await client("POST", `/focus-sessions/${first.id}/resume`, { segment: 1 }), 409, "FOCUS_STATE_CHANGED");
  await failure(await client("POST", `/focus-sessions/${first.id}/skip`, { segment: 0 }), 404, "NOT_FOUND");

  const second = await start(client);
  const sessions = await withTenant(productAccess(client).db, client.tenantId, (tx) => tx.select().from(focusSessions));
  expect(sessions.filter(({ active }) => active).map(({ id }) => id)).toEqual([second.id]);
  expect(sessions.every(({ ciphertext }) => !ciphertext.toString("utf8").includes(task.id))).toBe(true);
  const ended = await payload<FocusSessionView>(await client("GET", `/focus-sessions/${first.id}`));
  expect(ended.session).toMatchObject({ revision: 3, endedAt: second.startedAt });

  const noted = await payload<FocusSession>(await client("PATCH", `/focus-sessions/${first.id}`, { revision: 3, note: "Rendeu" }));
  expect(noted).toMatchObject({ revision: 4, note: "Rendeu" });
  await failure(await client("PATCH", `/focus-sessions/${first.id}`, { revision: 3, note: "Velho" }), 409, "REVISION_CONFLICT");
  await failure(await client("PATCH", `/focus-sessions/${second.id}`, { revision: 1, taskIds: [task.id] }), 422, "VALIDATION_FAILED");
  await failure(await client("PATCH", `/focus-sessions/${first.id}`, { revision: 4 }), 422, "VALIDATION_FAILED");

  const endedSecond = await payload<FocusSession>(await client("POST", `/focus-sessions/${second.id}/end`));
  expect(endedSecond.endedAt).toEqual(expect.any(String));
  expect((await current(client)).session).toBeNull();

  const today = view.referenceDate;
  const history = await payload<FocusHistory>(await client("GET", `/focus-sessions?from=${today}&to=${today}`));
  expect(history.sessions.map(({ id }) => id).sort()).toEqual([first.id, second.id].sort());
  await failure(await client("GET", "/focus-sessions?from=2026-01-01&to=2026-03-01"), 422, "VALIDATION_FAILED");

  expect((await client("DELETE", `/focus-sessions/${first.id}?revision=4`)).status).toBe(204);
  await failure(await client("GET", `/focus-sessions/${first.id}`), 404, "NOT_FOUND");
});

test("valida a entrada e trata sessões de outra conta como ausentes", async () => {
  const client = await accountFixture();
  const other = await accountFixture();
  const session = await start(client);
  for (const body of [{}, { scope: { kind: "free" } }, { scope: { kind: "tasks", taskIds: [] }, settings },
    { scope: { kind: "free" }, settings: { ...settings, focusMinutes: 0 } }]) {
    await failure(await client("POST", "/focus-sessions", body), 422, "VALIDATION_FAILED");
  }
  await failure(await other("GET", `/focus-sessions/${session.id}`), 404, "NOT_FOUND");
  await failure(await other("POST", `/focus-sessions/${session.id}/pause`, { segment: 0 }), 404, "NOT_FOUND");
  await failure(await other("PATCH", `/focus-sessions/${session.id}`, { revision: 1, note: "x" }), 404, "NOT_FOUND");
  expect((await current(other)).session).toBeNull();
  await start(other);
  expect((await current(client)).session?.id).toBe(session.id);

  await failure(await send("GET", "/focus-sessions/current"), 401, "UNAUTHENTICATED");
  await failure(await client("POST", `/focus-sessions/${session.id}/end`, undefined,
    { headers: { Origin: "https://other.example.test" } }), 403, "FORBIDDEN_ORIGIN");

  await failure(await client("POST", `/focus-sessions/${session.id}/pause`, { segment: 0, startPaused: true }), 422, "VALIDATION_FAILED");
  const advanced = await payload<FocusSession>(await client("POST", `/focus-sessions/${session.id}/next`, { segment: 0, startPaused: true }));
  expect(advanced.segments[1]).toMatchObject({ phase: "break", pausedAt: advanced.segments[1].startedAt });
});

test("sincroniza comandos do desktop pela ordem em que foram escritos e ignora os que já não se aplicam", async () => {
  type Changes = { focusSessions?: { upsert: StoredSession[]; remove: string[] } };
  type Snapshot = { cursor: number; workspace: { focusSessions: StoredSession[] } | null; changes?: Changes };
  const pull = (client: Client, query = "") =>
    client("GET", "/desktop-sync" + query).then((response) => payload<Snapshot>(response));
  const push = (client: Client, input: Record<string, unknown>) =>
    client("POST", "/desktop-sync", input).then((response) => payload<DesktopWriteResult>(response));
  const origin = Math.floor(Date.now() / 1000) * 1000 - 60 * 60_000;
  const authoredAt = (minutes: number) => new Date(origin + minutes * 60_000).toISOString();
  const operation = (method: string, path: string, minutes: number, body?: unknown, generatedIds?: string[]) =>
    ({ id: randomUUID(), authoredAt: authoredAt(minutes), method, path, body, generatedIds });

  const client = await accountFixture();
  const base = await pull(client);
  expect(base.workspace?.focusSessions).toEqual([]);

  const id = randomUUID();
  const created = operation("POST", "/focus-sessions", 0, { scope: { kind: "free" }, settings }, [id]);
  expect(await Promise.all([push(client, created), push(client, created)]))
    .toEqual([{ outcome: "applied" }, { outcome: "applied" }]);
  const delta = await pull(client, `?cursor=${base.cursor}&incremental=1`);
  expect(delta.changes?.focusSessions).toMatchObject({ upsert: [{ id, revision: 1 }], remove: [] });

  // Dois aparelhos encerram a mesma fase: o segundo comando chega tarde e é ignorado.
  expect(await push(client, operation("POST", `/focus-sessions/${id}/next`, 26, { segment: 0, startPaused: true }))).toEqual({ outcome: "applied" });
  expect(await push(client, operation("POST", `/focus-sessions/${id}/next`, 27, { segment: 0 })))
    .toEqual({ outcome: "ignored", message: "A sessão de foco já tinha mudado em outro aparelho." });
  const view = (await current(client)).session!;
  expect(view.segments.map(({ phase }) => phase)).toEqual(["focus", "break"]);
  expect(view.segments[0].endedAt).toBe(authoredAt(26).replace(".000Z", "Z"));
  expect(view.segments[1].pausedAt).toBe(view.segments[1].startedAt);

  // Um comando escrito antes do início da fase atual não se aplica a ela.
  expect(await push(client, operation("POST", `/focus-sessions/${id}/pause`, 20, { segment: 1 })))
    .toMatchObject({ outcome: "ignored" });
  expect(await push(client, operation("POST", `/focus-sessions/${id}/end`, 40))).toEqual({ outcome: "applied" });
  expect(await push(client, operation("POST", `/focus-sessions/${id}/end`, 41))).toMatchObject({ outcome: "ignored" });

  const beforeDelete = (await pull(client)).cursor;
  expect(await push(client, operation("DELETE", `/focus-sessions/${id}?revision=3`, 42))).toEqual({ outcome: "applied" });
  expect((await pull(client, `?cursor=${beforeDelete}&incremental=1`)).changes?.focusSessions).toEqual({ upsert: [], remove: [id] });
  await failure(await client("POST", "/desktop-sync", operation("POST", `/focus-sessions/${id}/skip`, 43, { segment: 0 })),
    422, "DESKTOP_OPERATION_UNSUPPORTED");
});

test("exporta, restaura e recifra as sessões de foco", async () => {
  const source = await accountFixture();
  const task = await newTask(source, "Com foco");
  const session = await start(source, { kind: "tasks", taskIds: [task.id] });
  await payload(await source("POST", `/focus-sessions/${session.id}/end`));
  await payload(await source("PATCH", `/focus-sessions/${session.id}`, { revision: 2, note: "Rendeu" }));

  const exported = await source("GET", "/export");
  expect(exported.status).toBe(200);
  const file = new Uint8Array(await exported.arrayBuffer());
  const document = JSON.parse(new TextDecoder().decode(file));
  expect(document.focusSessions).toMatchObject([{ note: "Rendeu", scope: { kind: "tasks" } }]);

  const target = await accountFixture();
  const operationId = randomUUID();
  const preview = await payload<{ previewToken: string }>(await target("POST", "/import/preview", undefined, {
    raw: file, headers: { "X-Operation-Id": operationId },
  }));
  await payload(await target("POST", "/import/confirm", undefined, {
    raw: file, headers: { "X-Operation-Id": operationId, "X-Preview-Token": preview.previewToken, "X-Restore-Mode": "merge", "X-Restore-Preferences": "backup" },
  }));
  const rows = await withTenant(productAccess(target).db, target.tenantId, (tx) => tx.select().from(focusSessions));
  expect(rows).toHaveLength(1);
  expect(rows[0].active).toBe(false);
  const restored = await payload<FocusSessionView>(await target("GET", `/focus-sessions/${rows[0].id}`));
  expect(restored.session).toMatchObject({ note: "Rendeu", scope: { kind: "tasks", taskIds: [expect.any(String)] } });
  expect(restored.plan.map(({ title }) => title)).toEqual(["Com foco"]);

  const access = productAccess(target);
  expect(await activateDek(access)).toBe(2);
  expect(await rekeyWithActiveDek(access)).toBeGreaterThan(0);
  const rekeyed = await withTenant(access.db, target.tenantId, (tx) => tx.select().from(focusSessions));
  expect(rekeyed.every(({ dekVersion }) => dekVersion === 2)).toBe(true);
  expect((await payload<FocusSessionView>(await target("GET", `/focus-sessions/${rows[0].id}`))).session?.note).toBe("Rendeu");
});
