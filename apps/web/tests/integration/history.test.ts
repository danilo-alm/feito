import { Temporal } from "@js-temporal/polyfill";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Activity, CompletedPage, PostponedPage, TaskHistory } from "@feito/core/types";
import { accountFixture, completeTaskById, failure, getTaskById, newTask, payload, type Client, type Task } from "./product-client";

afterEach(() => vi.restoreAllMocks());

const read = async <T>(call: Client, path: string) => payload<T>(await call("GET", path));

async function move(call: Client, id: string, dueDate: string) {
  const { revision } = await getTaskById(call, id);
  return payload<Task>(await call("PATCH", `/tasks/${id}`, { revision, dueDate }));
}

describe("history", () => {
  it("reports completions and postponements only to the account that owns them", async () => {
    vi.spyOn(Temporal.Now, "instant").mockReturnValue(Temporal.Instant.from("2026-12-04T15:00:00Z"));
    const [call, other] = await Promise.all([accountFixture(), accountFixture()]);
    const [done, open, daily] = [await newTask(call, "Feita"), await newTask(call, "Adiada"), await newTask(call, "Alongar")];
    for (const date of ["2026-12-04", "2026-12-07", "2026-12-09"]) await move(call, open.id, date);
    await completeTaskById(call, done);
    const rule = await payload<Task>(await call("PUT", `/tasks/${daily.id}/recurrence`, {
      revision: daily.revision, frequency: "daily", anchorDate: "2026-12-03",
    }));
    await payload(await call("POST", `/tasks/${daily.id}/complete`, { revision: rule.revision, occurrenceId: rule.occurrenceId }));

    const activity = await read<Activity>(call, "/views/activity");
    expect(activity.start).toBe("2025-12-01");
    expect(activity.days.reduce((total, { count }) => total + count, 0)).toBe(2);
    const range = `/views/completed?from=${activity.referenceDate}&to=${activity.referenceDate}`;
    expect((await read<CompletedPage>(call, range)).entries.map(({ title }) => title).sort()).toEqual(["Alongar", "Feita"]);
    expect(await read<PostponedPage>(call, "/views/postponed")).toMatchObject({
      tasks: [{ task: { id: open.id }, postponements: [{ from: "2026-12-04", to: "2026-12-07" }, { from: "2026-12-07", to: "2026-12-09" }] }],
    });
    expect((await read<TaskHistory>(call, `/tasks/${daily.id}/history`)).slots.length).toBeGreaterThan(0);
    await failure(await call("GET", "/views/completed?from=2026-12-04&to=2026-12-01"), 422, "VALIDATION_FAILED");

    expect((await read<Activity>(other, "/views/activity")).days).toEqual([]);
    expect((await read<CompletedPage>(other, range)).entries).toEqual([]);
    expect((await read<PostponedPage>(other, "/views/postponed")).tasks).toEqual([]);
    await failure(await other("GET", `/tasks/${daily.id}/history`), 404, "NOT_FOUND");
  });
});
