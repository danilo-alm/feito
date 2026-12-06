import type { FocusPhase, FocusSegment, FocusSessionPayload, FocusSettings } from "../validation/focus";

/** A focus session record. Commands change it, and every device derives the timer from it. */
export type FocusSession = { id: string; revision: number; data: FocusSessionPayload };

/** Waiting means the phase reached its length and nothing starts until someone clicks. */
export type FocusStatus = "running" | "paused" | "waiting" | "ended";

export type FocusState = {
  status: FocusStatus;
  /** Index of the current phase in `segments`. */
  segment: number;
  phase: FocusPhase;
  /** Length of the current phase. */
  durationMs: number;
  /** Time left in the current phase. Zero while waiting. */
  remainingMs: number;
  /** Time past the end of the phase while it waits for a click. Informative only: it never counts as focus. */
  overtimeMs: number;
  /** Phase the next click starts. */
  nextPhase: FocusPhase;
  /** Focus phases that reached their length. */
  pomodoros: number;
  /** Focus time, each phase capped at its length. */
  focusedMs: number;
  /** Ordinal of the focus cycle in the current round, from 1 to `longBreakEvery`. */
  cycle: number;
};

const MINUTE = 60_000;

export function phaseDuration(settings: FocusSettings, phase: FocusPhase) {
  const minutes = phase === "focus" ? settings.focusMinutes
    : phase === "break" ? settings.breakMinutes : settings.longBreakMinutes;
  return minutes * MINUTE;
}

/** Time the phase has run by `at`, without its pauses. */
export function segmentElapsed(segment: FocusSegment, at: number) {
  const end = segment.endedAt ? Math.min(at, Date.parse(segment.endedAt)) : at;
  const stop = segment.pausedAt ? Math.min(end, Date.parse(segment.pausedAt)) : end;
  return Math.max(0, stop - Date.parse(segment.startedAt) - segment.pausedMs);
}

function completedFocus(session: FocusSessionPayload, at: number) {
  const length = phaseDuration(session.settings, "focus");
  let pomodoros = 0;
  let focusedMs = 0;
  for (const segment of session.segments) {
    if (segment.phase !== "focus") continue;
    const elapsed = segmentElapsed(segment, at);
    focusedMs += Math.min(elapsed, length);
    if (elapsed >= length) pomodoros++;
  }
  return { pomodoros, focusedMs };
}

/** After a focus phase comes a break, long after every `longBreakEvery` completed focus phases; after a break, focus. */
function phaseAfter(session: FocusSessionPayload, current: FocusSegment, pomodoros: number): FocusPhase {
  if (current.phase !== "focus") return "focus";
  return pomodoros > 0 && pomodoros % session.settings.longBreakEvery === 0 ? "longBreak" : "break";
}

export function focusState(session: FocusSessionPayload, now: number): FocusState {
  const at = session.endedAt ? Math.min(now, Date.parse(session.endedAt)) : now;
  const index = session.segments.length - 1;
  const current = session.segments[index];
  const durationMs = phaseDuration(session.settings, current.phase);
  const elapsed = segmentElapsed(current, at);
  const { pomodoros, focusedMs } = completedFocus(session, at);
  const status: FocusStatus = session.endedAt ? "ended"
    : current.pausedAt ? "paused" : elapsed >= durationMs ? "waiting" : "running";
  const every = session.settings.longBreakEvery;
  const focusBefore = current.phase === "focus" ? pomodoros - Number(elapsed >= durationMs) : pomodoros;
  return {
    status, segment: index, phase: current.phase, durationMs,
    remainingMs: Math.max(0, durationMs - elapsed),
    overtimeMs: status === "waiting" ? elapsed - durationMs : 0,
    nextPhase: phaseAfter(session, current, pomodoros),
    pomodoros, focusedMs,
    cycle: (focusBefore % every) + 1,
  };
}

/** Closes the phase at `at`, folding an open pause into `pausedMs`. */
function closeSegment(segment: FocusSegment, at: string): FocusSegment {
  if (segment.endedAt) return segment;
  const end = Date.parse(at) < Date.parse(segment.startedAt) ? segment.startedAt : at;
  const pausedMs = segment.pausedAt
    ? segment.pausedMs + Math.max(0, Date.parse(end) - Date.parse(segment.pausedAt)) : segment.pausedMs;
  return { ...segment, endedAt: end, pausedAt: null, pausedMs };
}

export type FocusCommand = "pause" | "resume" | "next" | "end";

/**
 * Applies a command authored at `at` to the phase the person saw. Returns `undefined` when it no longer applies:
 * another device already acted, or the phase ended before the command was authored.
 */
export function applyFocusCommand(
  session: FocusSessionPayload, command: FocusCommand, segment: number | undefined, at: string, startPaused = false,
): FocusSessionPayload | undefined {
  if (session.endedAt) return undefined;
  const index = session.segments.length - 1;
  const current = session.segments[index];
  const time = Date.parse(at);
  if (time < Date.parse(current.startedAt)) return undefined;
  if (command !== "end" && segment !== index) return undefined;
  const state = focusState(session, time);
  const replace = (next: FocusSegment) => session.segments.map((item, position) => position === index ? next : item);
  switch (command) {
    case "pause":
      if (state.status !== "running") return undefined;
      return { ...session, segments: replace({ ...current, pausedAt: at }) };
    case "resume": {
      if (state.status !== "paused" || time < Date.parse(current.pausedAt!)) return undefined;
      const pausedMs = current.pausedMs + time - Date.parse(current.pausedAt!);
      return { ...session, segments: replace({ ...current, pausedAt: null, pausedMs }) };
    }
    case "next":
      return {
        ...session,
        segments: [...replace(closeSegment(current, at)), {
          phase: state.nextPhase, startedAt: at, endedAt: null, pausedAt: startPaused ? at : null, pausedMs: 0,
        }],
      };
    case "end":
      return endFocusSession(session, at);
  }
}

/** Ends the session at `at`, never before its current phase started. */
export function endFocusSession(session: FocusSessionPayload, at: string): FocusSessionPayload {
  if (session.endedAt) return session;
  const segments = session.segments.map((segment) => closeSegment(segment, at));
  return { ...session, segments, endedAt: segments.at(-1)!.endedAt };
}

export function isFocusActive(session: FocusSession) {
  return session.data.endedAt === null;
}

/** Most recent first. */
export function compareFocusSessions(a: FocusSession, b: FocusSession) {
  return Date.parse(b.data.startedAt) - Date.parse(a.data.startedAt) || a.id.localeCompare(b.id);
}
