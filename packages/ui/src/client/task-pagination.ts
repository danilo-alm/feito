"use client";
import { useRef, useState } from "react";
import { errorMessage } from "./api";
import { appendQueryData } from "./store";
import type { TaskItem } from "@feito/core/types";

type CursorPage = { nextCursor: string | null };

/** As páginas adicionais passam pela mesma projeção da primeira página. */
export function useTaskPagination<T extends CursorPage>(
  key: string | null,
  page: T | undefined,
  field: "tasks" | "results",
  fetchPage: (cursor: string) => Promise<CursorPage & { tasks: TaskItem[] }>,
) {
  const active = useRef(new Set<string>());
  const [status, setStatus] = useState<ReadonlyMap<string, { loading: boolean; error?: string }>>(() => new Map());
  const current = key ? status.get(key) : undefined;
  const loading = current?.loading ?? false;
  const cursor = page?.nextCursor;
  const loadMore = async () => {
    if (!key || !cursor || active.current.has(key)) return;
    active.current.add(key);
    setStatus((previous) => new Map(previous).set(key, { loading: true }));
    try {
      await appendQueryData<T>(key, async (current) => {
        const next = await fetchPage(cursor);
        const tasks = new Map((current[field as keyof T] as TaskItem[]).map((task) => [task.id, task]));
        for (const task of next.tasks) if (!tasks.has(task.id)) tasks.set(task.id, task);
        return { ...current, [field]: [...tasks.values()], nextCursor: next.nextCursor };
      });
      setStatus((previous) => {
        const next = new Map(previous);
        next.delete(key);
        return next;
      });
    } catch (error) {
      setStatus((previous) => new Map(previous).set(key, { loading: false, error: errorMessage(error) }));
    } finally {
      active.current.delete(key);
    }
  };
  return { tasks: (page?.[field as keyof T] as TaskItem[] | undefined) ?? [], cursor, loading, error: current?.error, loadMore };
}
