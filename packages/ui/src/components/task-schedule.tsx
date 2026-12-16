"use client";
import { ruleOptions } from "@feito/core/domain/recurrence";
import type { TaskItem } from "@feito/core/types";
import { recurrenceLabel, timeRange } from "../client/dates";
import { inSentence, translate as t } from "../client/locale";
import { editTask } from "../client/task-mutations";
import type { ComponentProps } from "react";
import { useApp } from "./app";
import { DatePicker, type Schedule } from "./pickers";
import type { RepeatRule } from "../client/task-options";

/** Repetition of a task as the pickers edit it. */
export function taskRepeat(task: Pick<TaskItem, "recurrence" | "recurrenceRule">): RepeatRule | null {
  const rule = task.recurrenceRule ?? task.recurrence;
  return rule ? { frequency: rule.frequency, ...ruleOptions(rule) } : null;
}

/**
 * Time, duration and repetition of a saved task, for the foot of its date picker. A time or a repetition
 * on a task without a date schedules it for today.
 */
export function taskSchedule(app: ReturnType<typeof useApp>, task: TaskItem): Schedule {
  const repeat = taskRepeat(task);
  const date = task.dueDate ?? app.reference;
  return {
    time: task.dueTime,
    durationMinutes: task.durationMinutes,
    repeat,
    deadline: task.deadline,
    canRepeat: !task.parentId && task.subtasks.total === 0,
    onTime: (time, durationMinutes) => void app.run(() => editTask(app.taskContext, task, {
      ...!task.dueDate && { dueDate: date }, dueTime: time, durationMinutes,
    }), { success: time ? t("Hora: {0}", [timeRange(time, durationMinutes, app.timeFormat)]) : t("Horário removido") }),
    onRepeat: (next) => void app.run(() => editTask(app.taskContext, task, {
      recurrence: next ? { ...next, anchorDate: date, time: task.dueTime } : null,
    }), { success: next ? t("Repete: {0}", [inSentence(recurrenceLabel(next))]) : t("Repetição removida") }),
  };
}

/** Date picker of a saved task, with its time and repetition at the foot. */
export function TaskDatePicker({ task, ...props }: { task: TaskItem } & Omit<ComponentProps<typeof DatePicker>, "value" | "reference" | "schedule">) {
  const app = useApp();
  return <DatePicker value={task.dueDate} reference={app.reference} schedule={taskSchedule(app, task)} {...props} />;
}
