import { z } from "zod";
import type {
  CompleteResponse, Navigation, ProjectPage, SearchResult, TaskDetail, TodayView, UpcomingView,
} from "@feito/core/types";
import {
  civilDate, completeTaskInput, createTaskInput, editTaskInput, entityId, searchInput,
} from "@feito/core/validation/product";

export type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;

type Tool = {
  title: string;
  description: string;
  input: z.ZodObject;
  readOnly: boolean;
  run: (api: Api, input: unknown) => Promise<object>;
};

function tool<Input extends z.ZodObject>(definition: Omit<Tool, "input" | "run"> & {
  input: Input; run: (api: Api, input: z.output<Input>) => Promise<object>;
}): Tool {
  return { ...definition, run: (api, input) => definition.run(api, input as z.output<Input>) };
}

const taskId = entityId.describe("Task id returned by another tool.");
const includeCompleted = z.boolean().optional().describe("Also return completed tasks. Defaults to false.");

const { title, description, priority, dueDate, dueTime, labelIds, projectId, sectionId, parentId, recurrence } = createTaskInput.shape;
const taskFields = {
  description: description.describe("Markdown text. Replaces the whole description when editing."),
  priority: priority.describe("1 is the highest priority and 4 means no priority."),
  dueDate: dueDate.describe("Due date as YYYY-MM-DD, or null for none. Resolve relative dates from referenceDate."),
  dueTime: dueTime.describe("Local time as HH:MM. Requires a due date."),
  labelIds: labelIds.describe("Ids of existing labels, from list_projects. Replaces the current labels when editing."),
};

const query = (values: Record<string, string | boolean | undefined>) => {
  const set = Object.entries(values).flatMap(([key, value]) => value === undefined ? [] : [[key, String(value)]]);
  return set.length ? `?${new URLSearchParams(set)}` : "";
};

/** Ferramentas oferecidas aos clientes MCP. Ao mudar esta lista, atualize tools.json com `pnpm test -u`. */
export const tools: Record<string, Tool> = {
  get_today: tool({
    title: "Get today's tasks",
    description: "Lists overdue tasks and tasks due today. Also returns referenceDate, the current date in the workspace time zone.",
    input: z.strictObject({ includeCompleted }),
    readOnly: true,
    run: (api, input) => api<TodayView>("GET", `/views/today${query(input)}`),
  }),
  get_upcoming: tool({
    title: "Get upcoming tasks",
    description: "Lists tasks by day for the period starting at the given date.",
    input: z.strictObject({ start: civilDate.optional().describe("First day as YYYY-MM-DD. Defaults to the current period.") }),
    readOnly: true,
    run: (api, input) => api<UpcomingView>("GET", `/views/upcoming${query(input)}`),
  }),
  list_projects: tool({
    title: "List projects and labels",
    description: "Lists the Inbox, the active projects and the labels, with their ids and task counts.",
    input: z.strictObject({}),
    readOnly: true,
    run: (api) => api<Navigation>("GET", "/navigation"),
  }),
  get_project: tool({
    title: "Get a project",
    description: "Returns a project with its sections and tasks. The Inbox is also a project.",
    input: z.strictObject({ projectId: entityId.describe("Project id from list_projects."), includeCompleted }),
    readOnly: true,
    run: (api, { projectId: id, ...options }) => api<ProjectPage>("GET", `/projects/${id}${query(options)}`),
  }),
  search_tasks: tool({
    title: "Search tasks",
    description: "Finds tasks by text, project, label, priority or date. Give at least one criterion. "
      + "Send nextCursor back as cursor, with the same criteria, to read the next page.",
    input: z.strictObject(searchInput.shape),
    readOnly: true,
    run: (api, input) => api<SearchResult>("POST", "/search", input),
  }),
  get_task: tool({
    title: "Get a task",
    description: "Returns a task with its full description and subtasks. Lists only carry an excerpt of the description.",
    input: z.strictObject({ taskId }),
    readOnly: true,
    run: (api, { taskId: id }) => api<TaskDetail>("GET", `/tasks/${id}`),
  }),
  create_task: tool({
    title: "Create a task",
    description: "Creates a task in the open workspace. Without projectId it goes to the Inbox.",
    input: z.strictObject({
      title, ...taskFields,
      projectId: projectId.describe("Project id from list_projects. Defaults to the Inbox."),
      sectionId: sectionId.describe("Section id from get_project."),
      parentId: parentId.describe("Parent task id, to create a subtask."),
      recurrence: recurrence.describe("Repeats the task. anchorDate is the first date, as YYYY-MM-DD."),
    }),
    readOnly: false,
    run: (api, input) => api<TaskDetail>("POST", "/tasks", input),
  }),
  edit_task: tool({
    title: "Edit a task",
    description: "Changes only the fields provided. Read the task first when the new value depends on the current one.",
    input: z.strictObject({
      taskId, title: editTaskInput.shape.title, ...taskFields,
      recurrence: editTaskInput.shape.recurrence
        .describe("Repeats the task from anchorDate, as YYYY-MM-DD, or null to stop repeating."),
      destination: editTaskInput.shape.destination.describe("Moves the task to a project, and to one of its sections or null."),
    }),
    readOnly: false,
    run: async (api, { taskId: id, ...changes }) => {
      const { revision } = await api<TaskDetail>("GET", `/tasks/${id}`);
      return api<TaskDetail>("PATCH", `/tasks/${id}`, { revision, ...changes });
    },
  }),
  complete_task: tool({
    title: "Complete a task",
    description: "Completes a task. A recurring task moves to its next date.",
    input: z.strictObject({
      taskId,
      occurrenceId: completeTaskInput.shape.occurrenceId
        .describe("Required for recurring tasks: the occurrenceId read from the task. It keeps a repeated call from completing the next date."),
      includeChildren: completeTaskInput.shape.includeChildren
        .describe("Also complete open subtasks. Required when there are any; ask the user first."),
    }),
    readOnly: false,
    run: async (api, { taskId: id, ...options }) => {
      const { revision } = await api<TaskDetail>("GET", `/tasks/${id}`);
      return api<CompleteResponse>("POST", `/tasks/${id}/complete`, { revision, ...options });
    },
  }),
};

/** Definições no formato de `tools/list`, embutidas no executável para responder com o app fechado. */
export function toolList() {
  return Object.entries(tools).map(([name, { title, description, input, readOnly }]) => ({
    name, title, description,
    inputSchema: z.toJSONSchema(input, {
      io: "input",
      // `format` já descreve datas e ids; o app valida os argumentos de novo.
      override: ({ jsonSchema }) => { if (jsonSchema.format) delete jsonSchema.pattern; },
    }),
    annotations: { readOnlyHint: readOnly, destructiveHint: name === "edit_task", openWorldHint: false },
  }));
}
