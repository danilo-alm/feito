import { z } from "zod";
import { civilDate, entityId, instant, revision } from "./product";

/** Most tasks a session can plan, which keeps the plan read bounded. */
export const maxFocusPlanTasks = 50;
/** Most phases a session can hold: more than a full day of 25-minute cycles. */
export const maxFocusSegments = 200;
export const maxFocusNoteLength = 2_000;

export const focusPhase = z.enum(["focus", "break", "longBreak"]);
export const focusSettings = z.strictObject({
  focusMinutes: z.number().int().min(1).max(180),
  breakMinutes: z.number().int().min(1).max(60),
  longBreakMinutes: z.number().int().min(1).max(90),
  longBreakEvery: z.number().int().min(2).max(12),
});
export const defaultFocusSettings: z.infer<typeof focusSettings> = {
  focusMinutes: 25, breakMinutes: 5, longBreakMinutes: 15, longBreakEvery: 4,
};

const planTaskIds = z.array(entityId).min(1).max(maxFocusPlanTasks)
  .refine((ids) => new Set(ids).size === ids.length, { message: "Não repita tarefas." });
export const focusScope = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("tasks"), taskIds: planTaskIds }),
  z.strictObject({ kind: z.literal("project"), projectId: entityId }),
  z.strictObject({ kind: z.literal("free") }),
]);

/**
 * One phase of the session. Time counts from `startedAt` until the phase ends or is paused, minus `pausedMs`.
 * A phase only changes when someone acts: reaching its length leaves it waiting for the next click.
 */
export const focusSegment = z.strictObject({
  phase: focusPhase,
  startedAt: instant,
  endedAt: instant.nullable(),
  pausedAt: instant.nullable(),
  pausedMs: z.number().int().min(0).max(31 * 24 * 60 * 60 * 1000),
});

export const focusNote = z.string().refine((value) => value.isWellFormed() && [...value].length <= maxFocusNoteLength);
export const focusSessionPayload = z.strictObject({
  scope: focusScope,
  settings: focusSettings,
  startedAt: instant,
  endedAt: instant.nullable(),
  segments: z.array(focusSegment).min(1).max(maxFocusSegments),
  note: focusNote,
});

export const startFocusInput = z.strictObject({ scope: focusScope, settings: focusSettings });
/** `segment` is the phase the person saw. A command meant for another phase does not apply. */
export const focusCommandInput = z.strictObject({ segment: z.number().int().min(0).max(maxFocusSegments - 1) });
export const nextFocusInput = focusCommandInput.extend({ startPaused: z.boolean().optional() });
export const editFocusInput = z.strictObject({
  revision,
  note: focusNote.optional(),
  taskIds: planTaskIds.optional(),
}).refine((input) => input.note !== undefined || input.taskIds !== undefined);
export const focusHistoryQuery = z.strictObject({ from: civilDate, to: civilDate });

export type FocusPhase = z.infer<typeof focusPhase>;
export type FocusSettings = z.infer<typeof focusSettings>;
export type FocusScope = z.infer<typeof focusScope>;
export type FocusSegment = z.infer<typeof focusSegment>;
export type FocusSessionPayload = z.infer<typeof focusSessionPayload>;
export type StartFocusInput = z.infer<typeof startFocusInput>;
export type EditFocusInput = z.infer<typeof editFocusInput>;
