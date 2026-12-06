import { beforeEach, describe, expect, it } from "vitest";
import { applyFocusCommand, endFocusSession, focusState } from "@feito/core/domain/focus";
import { handleLocal, newWorkspace, type LocalRequest, type Workspace } from "@feito/core/product/local-executor";
import { canSync } from "@feito/core/product/replica";
import { stepMinutes } from "@feito/ui/client/focus";
import type { FocusSessionPayload } from "@feito/core/validation/focus";
import type { FocusHistory, FocusSession, FocusSessionView } from "@feito/core/types";

// Dados sintéticos: cronômetro e executor local em memória, sem banco.
const settings = { focusMinutes: 25, breakMinutes: 5, longBreakMinutes: 15, longBreakEvery: 2 };
const minute = 60_000;
const start = "2026-03-10T12:00:00Z";
const at = (minutes: number) => new Date(Date.parse(start) + minutes * minute).toISOString().replace(".000Z", "Z");
const time = (minutes: number) => Date.parse(at(minutes));

function payload(overrides: Partial<FocusSessionPayload> = {}): FocusSessionPayload {
  return {
    scope: { kind: "free" }, settings, startedAt: start, endedAt: null, note: "",
    segments: [{ phase: "focus", startedAt: start, endedAt: null, pausedAt: null, pausedMs: 0 }],
    ...overrides,
  };
}

describe("cronômetro de foco", () => {
  it("espera um clique no fim da fase e mostra o tempo excedente sem contá-lo como foco", () => {
    const session = payload();
    expect(focusState(session, time(10))).toMatchObject({
      status: "running", phase: "focus", remainingMs: 15 * minute, overtimeMs: 0, pomodoros: 0, focusedMs: 10 * minute, cycle: 1,
    });
    expect(focusState(session, time(28))).toMatchObject({
      status: "waiting", phase: "focus", remainingMs: 0, overtimeMs: 3 * minute, nextPhase: "break",
      pomodoros: 1, focusedMs: 25 * minute, cycle: 1,
    });
    // Nada avança sozinho: uma hora depois, a fase ainda é o mesmo foco.
    expect(focusState(session, time(90))).toMatchObject({ status: "waiting", segment: 0, phase: "focus", focusedMs: 25 * minute });
  });

  it("alterna foco e pausa só por comando e oferece a pausa longa a cada ciclo completo", () => {
    let session = payload();
    session = applyFocusCommand(session, "next", 0, at(30))!;
    expect(session.segments[0]).toMatchObject({ endedAt: at(30) });
    expect(focusState(session, time(31))).toMatchObject({ status: "running", phase: "break", nextPhase: "focus", pomodoros: 1 });
    session = applyFocusCommand(session, "next", 1, at(36))!;
    expect(focusState(session, time(40))).toMatchObject({ phase: "focus", cycle: 2, pomodoros: 1 });
    session = applyFocusCommand(session, "next", 2, at(62))!;
    expect(focusState(session, time(62))).toMatchObject({ phase: "longBreak", pomodoros: 2, focusedMs: 50 * minute });
  });

  it("um foco interrompido antes do fim não conta como pomodoro", () => {
    const session = applyFocusCommand(payload(), "next", 0, at(10))!;
    expect(focusState(session, time(12))).toMatchObject({ phase: "break", pomodoros: 0, focusedMs: 10 * minute });
  });

  it("pausa e retoma descontando o tempo parado", () => {
    let session = applyFocusCommand(payload(), "pause", 0, at(10))!;
    expect(focusState(session, time(40))).toMatchObject({ status: "paused", remainingMs: 15 * minute });
    session = applyFocusCommand(session, "resume", 0, at(40))!;
    expect(session.segments[0].pausedMs).toBe(30 * minute);
    expect(focusState(session, time(50))).toMatchObject({ status: "running", remainingMs: 5 * minute });
    const ended = endFocusSession(applyFocusCommand(session, "pause", 0, at(50))!, at(70));
    expect(ended.segments[0]).toMatchObject({ endedAt: at(70), pausedAt: null, pausedMs: 50 * minute });
    expect(focusState(ended, time(200))).toMatchObject({ status: "ended", focusedMs: 20 * minute });
  });

  it("recusa comandos que já não se aplicam", () => {
    const session = payload();
    expect(applyFocusCommand(session, "resume", 0, at(5))).toBeUndefined();
    expect(applyFocusCommand(session, "pause", 1, at(5))).toBeUndefined();
    expect(applyFocusCommand(session, "pause", 0, at(30))).toBeUndefined();
    expect(applyFocusCommand(session, "next", 0, at(-1))).toBeUndefined();
    const moved = applyFocusCommand(session, "next", 0, at(26))!;
    expect(applyFocusCommand(moved, "next", 0, at(27))).toBeUndefined();
    const ended = applyFocusCommand(moved, "end", undefined, at(28))!;
    expect(ended.endedAt).toBe(at(28));
    expect(applyFocusCommand(ended, "end", undefined, at(29))).toBeUndefined();
  });
});

describe("executor local: sessões de foco", () => {
  let workspace: Workspace;
  async function call(method: string, path: string, body?: unknown, extra: Partial<LocalRequest> = {}) {
    const result = await handleLocal(workspace, { method, path, body, authoredAt: start, ...extra });
    workspace = result.workspace;
    return result;
  }
  const code = (result: { body: unknown }) => (result.body as { error: { code: string } }).error.code;

  beforeEach(() => {
    workspace = newWorkspace();
  });

  it("avança em uma gravação e mantém a nova fase parada até retomar", async () => {
    const session = (await call("POST", "/focus-sessions", { scope: { kind: "free" }, settings })).body as FocusSession;
    const path = `/focus-sessions/${session.id}`;
    const advanced = await call("POST", `${path}/next`, { segment: 0, startPaused: true }, { authoredAt: at(15) });
    expect(advanced.status).toBe(200);
    expect(advanced.body).toMatchObject({
      revision: 2,
      segments: [
        { phase: "focus", endedAt: at(15) },
        { phase: "break", startedAt: at(15), pausedAt: at(15) },
      ],
    });
    const current = (await call("GET", "/focus-sessions/current")).body as FocusSessionView;
    expect(focusState(current.session!, time(25))).toMatchObject({ status: "paused", remainingMs: 5 * minute });
    const resumed = await call("POST", `${path}/resume`, { segment: 1 }, { authoredAt: at(25) });
    expect(resumed.status).toBe(200);
    expect(focusState(resumed.body as FocusSession, time(26))).toMatchObject({ status: "running", remainingMs: 4 * minute });
  });

  it("começa, comanda, edita e apaga uma sessão; uma nova sessão encerra a anterior", async () => {
    const started = await call("POST", "/focus-sessions", { scope: { kind: "free" }, settings });
    expect(started.status).toBe(201);
    const first = started.body as FocusSession;
    expect(first).toMatchObject({ revision: 1, startedAt: start, endedAt: null, segments: [{ phase: "focus" }] });

    const paused = await call("POST", `/focus-sessions/${first.id}/pause`, { segment: 0 }, { authoredAt: at(5) });
    expect(paused.body).toMatchObject({ revision: 2, segments: [{ pausedAt: at(5) }] });
    const stale = await call("POST", `/focus-sessions/${first.id}/pause`, { segment: 0 }, { authoredAt: at(6) });
    expect(stale.status).toBe(409);
    expect(code(stale)).toBe("FOCUS_STATE_CHANGED");

    const second = (await call("POST", "/focus-sessions", { scope: { kind: "free" }, settings }, { authoredAt: at(10) }))
      .body as FocusSession;
    const previous = workspace.focusSessions.find(({ id }) => id === first.id)!;
    expect(previous.data).toMatchObject({ endedAt: at(10), segments: [{ endedAt: at(10), pausedAt: null, pausedMs: 5 * minute }] });
    const current = (await call("GET", "/focus-sessions/current")).body as FocusSessionView;
    expect(current.session?.id).toBe(second.id);

    const edited = await call("PATCH", `/focus-sessions/${first.id}`, { revision: 3, note: "Bom ritmo" });
    expect(edited.body).toMatchObject({ revision: 4, note: "Bom ritmo" });
    expect(code(await call("PATCH", `/focus-sessions/${first.id}`, { revision: 3, note: "x" }))).toBe("REVISION_CONFLICT");
    expect(code(await call("PATCH", `/focus-sessions/${first.id}`, { revision: 4, taskIds: [second.id] })))
      .toBe("VALIDATION_FAILED");
    expect((await call("DELETE", `/focus-sessions/${first.id}?revision=4`)).status).toBe(204);
    expect(workspace.focusSessions.map(({ id }) => id)).toEqual([second.id]);
  });

  it("deriva do histórico as tarefas concluídas na sessão, separando plano e fora do plano", async () => {
    const create = async (body: unknown) => (await call("POST", "/tasks", body, { authoredAt: at(-5) })).body as { id: string };
    const planned = await create({ title: "Planejada" });
    const child = await create({ title: "Subtarefa", parentId: planned.id });
    const outside = await create({ title: "Fora" });
    const before = await create({ title: "Antes" });
    await call("POST", `/tasks/${before.id}/complete`, { revision: 1 }, { authoredAt: at(-1) });

    const session = (await call("POST", "/focus-sessions", { scope: { kind: "tasks", taskIds: [planned.id] }, settings }))
      .body as FocusSession;
    for (const [task, minutes] of [[child, 3], [outside, 4], [planned, 5]] as const) {
      const revision = workspace.tasks.find(({ id }) => id === task.id)!.revision;
      expect((await call("POST", `/tasks/${task.id}/complete`, { revision }, { authoredAt: at(minutes) })).status).toBe(200);
    }
    await call("POST", `/focus-sessions/${session.id}/end`, undefined, { authoredAt: at(20) });

    const view = (await call("GET", `/focus-sessions/${session.id}`)).body as FocusSessionView;
    expect(view.completions.map(({ title, planned, subtask }) => ({ title, planned, subtask }))).toEqual([
      { title: "Subtarefa", planned: true, subtask: true },
      { title: "Fora", planned: false, subtask: false },
      { title: "Planejada", planned: true, subtask: false },
    ]);
    expect(view.plan.map(({ id }) => id)).toEqual([planned.id]);

    const history = (await call("GET", "/focus-sessions?from=2026-03-10&to=2026-03-10")).body as FocusHistory;
    expect(history.sessions).toHaveLength(1);
    expect(history.sessions[0].completions).toHaveLength(3);
    expect((await call("GET", "/focus-sessions?from=2026-03-01&to=2026-04-10")).status).toBe(422);
  });

  it("refazer um início já confirmado mantém a sessão confirmada", async () => {
    const started = (await call("POST", "/focus-sessions", { scope: { kind: "free" }, settings })).body as FocusSession;
    await call("POST", `/focus-sessions/${started.id}/pause`, { segment: 0 }, { authoredAt: at(5) });
    const confirmed = workspace.focusSessions;
    const replay = await call("POST", "/focus-sessions", { scope: { kind: "free" }, settings },
      { replay: true, generatedIds: [started.id] });
    expect(replay.status).toBe(201);
    expect(workspace.focusSessions).toEqual(confirmed);
  });

  it("sincroniza somente os comandos de escrita das sessões", () => {
    for (const [method, path] of [
      ["POST", "/focus-sessions"], ["PATCH", "/focus-sessions/a"], ["DELETE", "/focus-sessions/a?revision=1"],
      ["POST", "/focus-sessions/a/pause"], ["POST", "/focus-sessions/a/resume"], ["POST", "/focus-sessions/a/next"],
      ["POST", "/focus-sessions/a/end"],
    ]) expect(canSync(method, path), `${method} ${path}`).toBe(true);
    for (const [method, path] of [
      ["GET", "/focus-sessions/current"], ["POST", "/focus-sessions/a"], ["POST", "/focus-sessions/a/skip"],
      ["PUT", "/focus-sessions/a"],
    ]) expect(canSync(method, path), `${method} ${path}`).toBe(false);
  });
});

describe("tempos escolhidos na janela de foco", () => {
  it("anda de 5 em 5 a partir de 5 minutos, de 1 em 1 abaixo disso, e respeita os limites", () => {
    expect(stepMinutes(25, 1, 180)).toBe(30);
    expect(stepMinutes(23, 1, 180)).toBe(25);
    expect(stepMinutes(23, -1, 180)).toBe(20);
    expect(stepMinutes(25, -1, 180)).toBe(20);
    expect(stepMinutes(5, -1, 180)).toBe(4);
    expect(stepMinutes(3, 1, 180)).toBe(4);
    expect(stepMinutes(1, -1, 180)).toBe(1);
    expect(stepMinutes(58, 1, 60)).toBe(60);
  });
});
