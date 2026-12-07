import { z } from "zod";
import { ApiError } from "../product/errors";
import type {
  CompleteResponse, MoveResponse, Navigation, NamedDetails, ProjectPage, SearchResult, Section, TaskDetail, TodayView,
  UpcomingView,
} from "../types";
import {
  civilDate, completeTaskInput, createSectionInput, createTaskInput, editTaskInput, entityId, searchInput, taskMoveInput,
  type CompleteTaskInput, type CreateTaskInput, type EditTaskInput, type SearchInput, type TaskMoveInput,
} from "../validation/product";

export type SectionAnchor = { afterSectionId?: string; beforeSectionId?: string };

/** Ações das ferramentas. O desktop usa as rotas da interface, e o servidor usa os serviços. */
export type ToolPort = {
  getToday(includeCompleted?: boolean): Promise<TodayView>;
  getUpcoming(start?: string): Promise<UpcomingView>;
  getNavigation(): Promise<Navigation>;
  getProject(id: string, includeCompleted?: boolean): Promise<ProjectPage>;
  searchTasks(input: SearchInput): Promise<SearchResult>;
  getTask(id: string): Promise<TaskDetail>;
  createTask(input: CreateTaskInput): Promise<TaskDetail>;
  editTask(id: string, input: EditTaskInput): Promise<TaskDetail>;
  completeTask(id: string, input: CompleteTaskInput): Promise<CompleteResponse>;
  moveTask(id: string, input: TaskMoveInput): Promise<MoveResponse>;
  createSection(projectId: string, details: NamedDetails, anchor: SectionAnchor): Promise<Section>;
};

export type ToolCall = { name: string; arguments?: unknown };
export type ToolResult = { content: { type: "text"; text: string }[]; isError?: true };

type Tool = {
  title: string;
  description: string;
  input: z.ZodObject;
  readOnly: boolean;
  run: (port: ToolPort, input: unknown) => Promise<object>;
};

function tool<Input extends z.ZodObject>(definition: Omit<Tool, "input" | "run"> & {
  input: Input; run: (port: ToolPort, input: z.output<Input>) => Promise<object>;
}): Tool {
  return { ...definition, run: (port, input) => definition.run(port, input as z.output<Input>) };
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

/** Ferramentas oferecidas aos clientes MCP. Ao mudar esta lista, atualize o tools.json do desktop com `pnpm test -u`. */
export const tools: Record<string, Tool> = {
  get_today: tool({
    title: "Get today's tasks",
    description: "Lists overdue tasks and tasks due today. Also returns referenceDate, the current date in the workspace time zone.",
    input: z.strictObject({ includeCompleted }),
    readOnly: true,
    run: (port, input) => port.getToday(input.includeCompleted),
  }),
  get_upcoming: tool({
    title: "Get upcoming tasks",
    description: "Lists tasks by day for the period starting at the given date.",
    input: z.strictObject({ start: civilDate.optional().describe("First day as YYYY-MM-DD. Defaults to the current period.") }),
    readOnly: true,
    run: (port, input) => port.getUpcoming(input.start),
  }),
  list_projects: tool({
    title: "List projects and labels",
    description: "Lists the Inbox, the active projects and the labels, with their ids and task counts.",
    input: z.strictObject({}),
    readOnly: true,
    run: (port) => port.getNavigation(),
  }),
  get_project: tool({
    title: "Get a project",
    description: "Returns a project with its sections and tasks. The Inbox is also a project.",
    input: z.strictObject({ projectId: entityId.describe("Project id from list_projects."), includeCompleted }),
    readOnly: true,
    run: (port, input) => port.getProject(input.projectId, input.includeCompleted),
  }),
  search_tasks: tool({
    title: "Search tasks",
    description: "Finds tasks by text, project, label, priority or date. Give at least one criterion. "
      + "Send nextCursor back as cursor, with the same criteria, to read the next page.",
    input: searchInput.omit({ order: true }),
    readOnly: true,
    run: (port, input) => port.searchTasks(input),
  }),
  get_task: tool({
    title: "Get a task",
    description: "Returns a task with its full description and subtasks. Lists only carry an excerpt of the description.",
    input: z.strictObject({ taskId }),
    readOnly: true,
    run: (port, input) => port.getTask(input.taskId),
  }),
  create_task: tool({
    title: "Create a task",
    description: "Creates a task. Without projectId it goes to the Inbox.",
    input: z.strictObject({
      title, ...taskFields,
      projectId: projectId.describe("Project id from list_projects. Defaults to the Inbox."),
      sectionId: sectionId.describe("Section id from get_project."),
      parentId: parentId.describe("Parent task id, to create a subtask."),
      recurrence: recurrence.describe("Repeats the task. anchorDate is the first date, as YYYY-MM-DD."),
    }),
    readOnly: false,
    run: (port, input) => port.createTask(input),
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
    run: async (port, { taskId: id, ...changes }) => {
      const { revision } = await port.getTask(id);
      return port.editTask(id, { revision, ...changes });
    },
  }),
  move_task: tool({
    title: "Move a task",
    description: "Places a task at a position: in a project, in one of its sections or none, under a parent task or at the top level, "
      + "before or after a sibling. Without beforeId or afterId it goes to the end. Use promote to turn a subtask into a task "
      + "right after its parent. Subtasks move with the task.",
    input: z.strictObject({
      taskId,
      target: taskMoveInput.shape.target.describe(
        "position: projectId and sectionId from get_project (sectionId null for no section), parentId to nest under a task "
        + "or null, and beforeId or afterId to place it next to a task in the same group. promote: no other fields."),
    }),
    readOnly: false,
    run: async (port, { taskId: id, target }) => {
      const { revision } = await port.getTask(id);
      return port.moveTask(id, { revision, target });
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
    run: async (port, { taskId: id, ...options }) => {
      const { revision } = await port.getTask(id);
      return port.completeTask(id, { revision, ...options });
    },
  }),
  create_section: tool({
    title: "Create a section",
    description: "Creates a section in a project, to group its tasks. The Inbox has no sections. "
      + "Without afterSectionId or beforeSectionId it goes to the end.",
    input: z.strictObject({
      projectId: entityId.describe("Project id from list_projects."),
      name: createSectionInput.shape.name,
      description: createSectionInput.shape.description.describe("Markdown text."),
      afterSectionId: entityId.optional().describe("Section id from get_project to place the new section after."),
      beforeSectionId: entityId.optional().describe("Section id from get_project to place the new section before."),
    }).refine((input) => !(input.afterSectionId && input.beforeSectionId), {
      path: ["beforeSectionId"], message: "Give afterSectionId or beforeSectionId, not both.",
    }),
    readOnly: false,
    run: (port, { projectId: id, name, description, ...anchor }) => port.createSection(id, { name, description }, anchor),
  }),
};

const text = (value: unknown): ToolResult["content"] => [{ type: "text", text: JSON.stringify(value) }];

export function toolFailure(error: object): ToolResult {
  return { content: text({ error }), isError: true };
}

/** Executa a chamada e informa se ela gravou algo. Falhas inesperadas ficam para quem chama. */
export async function callTool(port: ToolPort, workspace: string, call: ToolCall): Promise<{ result: ToolResult; wrote: boolean }> {
  const failed = (error: object) => ({ result: toolFailure(error), wrote: false });
  const tool = Object.hasOwn(tools, call.name) ? tools[call.name] : undefined;
  if (!tool) return failed({ message: `Unknown tool: ${call.name}` });
  const input = tool.input.safeParse(call.arguments ?? {});
  if (!input.success) {
    return failed({ message: "Invalid arguments.", issues: input.error.issues.map(({ path, message }) => ({ path: path.join("."), message })) });
  }
  try {
    const result = await tool.run(port, input.data);
    return { result: { content: text({ workspace, ...result }) }, wrote: !tool.readOnly };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const { code, message, details } = error;
    return failed({ code, message, details });
  }
}

/** Definições no formato de `tools/list`, também embutidas no executável do desktop. */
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
