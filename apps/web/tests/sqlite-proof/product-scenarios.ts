import { inboxName, type Task } from "@feito/core/domain/product";
import { defaultPreferences } from "@feito/core/domain/preferences";
import type { Workspace } from "@feito/core/product/local-executor";
import type { Replica } from "@feito/core/product/replica";
import { defaultsForView } from "@feito/core/validation/product";

export const volumes = [10_000, 100_000] as const;
export const repetitions = 50;
export const modes = ["local", "queued"] as const;
export type Mode = typeof modes[number];

const timestamp = "2026-11-22T12:00:00Z";
const dueDate = timestamp.slice(0, 10);
const projectCount = 100;

function id(group: number, index: number) {
  return `0000000${group}-0000-4000-8000-${index.toString(16).padStart(12, "0")}`;
}

export const benchmarkUser = { id: id(4, 0), email: "benchmark@example.test" };

export function benchmarkWorkspace(size: number, inboxId = id(1, 0)): Workspace {
  const projects: Workspace["projects"] = Array.from({ length: projectCount }, (_, index) => ({
    id: index ? id(1, index) : inboxId, revision: 1, isInbox: index === 0,
    data: {
      name: index ? `Project ${index}` : inboxName, description: "", color: null, icon: "hash",
      archived: false, createdAt: timestamp, view: { ...defaultsForView, sortMode: index === 1 ? "priority" : "manual" },
    },
  }));
  const tasks = Array.from({ length: size }, (_, index): Task => {
    const position = index % 10;
    const recurring = index % 50 === 3;
    return {
      id: id(2, index), revision: 1, projectId: projects[Math.floor(index / 10) % projectCount].id,
      sectionId: null, parentId: position === 1 || position === 2 ? id(2, index - 1) : null,
      occurrenceId: recurring ? id(3, index) : null,
      data: {
        title: "Task", description: "", priority: 4, position: Math.floor(index / 1000) * 10 + position,
        createdAt: timestamp, completedAt: null, dueDate: recurring ? dueDate : null, dueTime: null, durationMinutes: null, deadline: null,
        recurrenceRule: recurring ? { frequency: "daily", anchorDate: dueDate, nominalDate: dueDate, time: null } : null,
      },
    };
  });
  return {
    preferences: { ...defaultPreferences, timezone: "UTC" }, projects, tasks,
    sections: [], labels: [], taskLabels: [], occurrences: [], comments: [], focusSessions: [], attachmentCounts: [],
  };
}

export function benchmarkReplica(workspace: Workspace): Replica {
  return { user: benchmarkUser, cursor: 0, confirmed: workspace, working: workspace, pending: [] };
}

export function benchmarkScenarios(workspace: Workspace) {
  const priorityTasks = workspace.tasks.filter((task) => task.projectId === workspace.projects[1].id && !task.parentId && task.data.position % 10 !== 0);
  const moveRoots = Array.from({ length: repetitions }, (_, i) => workspace.tasks[i * 30 + 10]);
  const moveDestination = workspace.projects[99].id;
  const movedGroups = new Set([moveDestination, ...moveRoots.map(({ projectId }) => projectId)]);
  const completedRoots = new Set(Array.from({ length: repetitions }, (_, i) => workspace.tasks[i * 30].id));
  // Moves renumber siblings and change their revisions. Delete untouched roots
  // from the other projects so every sample still starts with revision 1.
  const deleteRoots = workspace.tasks.filter((task, index) => index % 10 === 0
    && !movedGroups.has(task.projectId) && !completedRoots.has(task.id));
  function request(method: "POST" | "PATCH" | "DELETE", path: string, body?: Record<string, unknown>) {
    return {
      id: globalThis.crypto.randomUUID(), authoredAt: timestamp, taskChanges: true, read: false, method, path, body,
    };
  }
  return [
    { name: "title", status: 200, sample: (i: number) => request("PATCH", `/tasks/${id(2, (i + 2) * 10 + 7)}`, { revision: 1, title: "Edited" }) },
    { name: "description", status: 200, sample: (i: number) => request("PATCH", `/tasks/${id(2, (i + 2) * 10 + 8)}`, { revision: 1, description: "Edited" }) },
    { name: "priority", status: 200, sample: (i: number) => request("PATCH", `/tasks/${priorityTasks[i].id}`, { revision: 1, priority: 1 }) },
    { name: "create", status: 201, sample: () => request("POST", "/tasks", { title: "New Inbox task" }) },
    { name: "complete-tree", status: 200, sample: (i: number) => request("POST", `/tasks/${id(2, i * 30)}/complete`, { revision: 1, includeChildren: true }) },
    { name: "complete-recurring", status: 200, sample: (i: number) => request("POST", `/tasks/${id(2, i * 50 + 3)}/complete`, { revision: 1, occurrenceId: id(3, i * 50 + 3) }) },
    { name: "move-tree", status: 200, sample: (i: number) => request("POST", `/tasks/${id(2, i * 30 + 10)}/move`, {
      revision: 1, target: { type: "position", projectId: moveDestination, sectionId: null, parentId: null },
    }) },
    { name: "delete-tree", status: 200, sample: (i: number) => request("DELETE", `/tasks/${deleteRoots[i].id}?revision=1&withChildren=true`) },
  ] as const;
}

export function percentiles(samples: number[]) {
  const sorted = [...samples].sort((left, right) => left - right);
  const at = (fraction: number) => sorted[Math.ceil(sorted.length * fraction) - 1];
  return { p50: at(0.50), p95: at(0.95) };
}
