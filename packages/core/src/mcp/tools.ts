import { z } from "zod";
import { ApiError } from "../product/errors";
import type {
  CompletedPage, CompleteResponse, Label, MoveResponse, Navigation, NamedDetails, ProjectDetails, ProjectPage, ProjectSummary, ReopenResponse,
  SearchResult, Section, TaskAttachments, TaskComment, TaskComments, TaskDetail, TaskItem, TodayView, UpcomingView,
} from "../types";
import {
  civilDate, completeTaskInput, createCommentInput, createProjectInput, createSectionInput, createTaskInput, editNamedDetailsInput, editProjectInput,
  editTaskInput, entityId, nameInput, PROJECT_DESCRIPTION_LIMIT, searchInput, taskMoveInput,
  type CompleteTaskInput, type CreateTaskInput, type EditTaskInput, type SearchInput, type TaskMoveInput,
} from "../validation/product";

export type SectionAnchor = { afterSectionId?: string; beforeSectionId?: string };

/** Ações das ferramentas. O desktop usa as rotas da interface, e o servidor usa os serviços. */
export type ToolPort = {
  getToday(includeCompleted?: boolean): Promise<TodayView>;
  getUpcoming(start?: string): Promise<UpcomingView>;
  getNavigation(): Promise<Navigation>;
  listArchivedProjects(): Promise<{ projects: ProjectSummary[] }>;
  getCompleted(from: string, to: string): Promise<CompletedPage>;
  getProject(id: string, includeCompleted?: boolean): Promise<ProjectPage>;
  searchTasks(input: SearchInput): Promise<SearchResult>;
  getTask(id: string): Promise<TaskDetail>;
  getComments(taskId: string): Promise<TaskComments>;
  getAttachments(taskId: string): Promise<TaskAttachments>;
  /** Conteúdo inteiro do anexo. A ferramenta confere o tamanho antes de pedir. */
  readAttachment(id: string): Promise<Uint8Array>;
  /** Imagem em JPEG dentro dos limites, com fundo branco no lugar da transparência. `null` quando não abre ou não cabe. */
  reduceImage(bytes: Uint8Array, limits: ImageLimits): Promise<ReducedImage | null>;
  createTask(input: CreateTaskInput): Promise<TaskDetail>;
  editTask(id: string, input: EditTaskInput): Promise<TaskDetail>;
  completeTask(id: string, input: CompleteTaskInput): Promise<CompleteResponse>;
  moveTask(id: string, input: TaskMoveInput): Promise<MoveResponse>;
  reopenTask(id: string, revision: number): Promise<ReopenResponse>;
  undoCompletion(id: string, input: { revision: number; occurrenceId: string }): Promise<{ task: TaskItem }>;
  addComment(taskId: string, body: string): Promise<TaskComment>;
  createProject(details: ProjectDetails & { parentId: string | null }): Promise<ProjectSummary>;
  editProject(id: string, input: ProjectEdit): Promise<ProjectSummary>;
  setProjectArchived(id: string, revision: number, archived: boolean): Promise<ProjectSummary>;
  createLabel(name: string): Promise<Label>;
  renameLabel(id: string, revision: number, name: string): Promise<Label>;
  createSection(projectId: string, details: NamedDetails, anchor: SectionAnchor): Promise<Section>;
  editSection(id: string, input: { revision: number } & Partial<NamedDetails>): Promise<Section>;
};

export type ImageLimits = { maxEdge: number; maxBytes: number };
export type ReducedImage = { data: Uint8Array; width: number; height: number; sourceWidth: number; sourceHeight: number };
/** Tentativas de quem implementa reduceImage, em ordem: fração de maxEdge e qualidade do JPEG, de 0 a 1. */
export const imageReductionSteps = [{ scale: 1, quality: 0.82 }, { scale: 1, quality: 0.6 }, { scale: 0.65, quality: 0.6 }] as const;

export type ProjectEdit = z.output<typeof editProjectInput>;

export type ToolContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

export type ToolCall = { name: string; arguments?: unknown };
export type ToolResult = { content: ToolContent[]; isError?: true };

/** Resposta com uma imagem além do JSON. */
class WithImage {
  constructor(readonly value: object, readonly image: { data: string; mimeType: string }) {}
}

type Tool = {
  title: string;
  description: string;
  input: z.ZodObject;
  readOnly: boolean;
  run: (port: ToolPort, input: unknown) => Promise<object | WithImage>;
};

function tool<Input extends z.ZodObject>(definition: Omit<Tool, "input" | "run"> & {
  input: Input; run: (port: ToolPort, input: z.output<Input>) => Promise<object | WithImage>;
}): Tool {
  return { ...definition, run: (port, input) => definition.run(port, input as z.output<Input>) };
}

const taskId = entityId.describe("Task id returned by another tool.");
const includeCompleted = z.boolean().optional().describe("Also return completed tasks. Defaults to false.");

const { title, description, priority, dueDate, dueTime, durationMinutes, deadline, labelIds, projectId, sectionId, parentId, recurrence } = createTaskInput.shape;
const taskFields = {
  description: description.describe("Markdown text. Replaces the whole description when editing."),
  priority: priority.describe("1 is the highest priority and 4 means no priority."),
  dueDate: dueDate.describe("Due date as YYYY-MM-DD, or null for none. Resolve relative dates from referenceDate."),
  dueTime: dueTime.describe("Local time as HH:MM. Requires a due date."),
  durationMinutes: durationMinutes.describe("Minutes the task takes from its time, up to 1440, or null for none. Requires a time; removing the time removes it."),
  deadline: deadline.describe("Last day to finish the task as YYYY-MM-DD, or null for none. The due date is the day it is planned for; Today and Upcoming list the task by the earlier of the two."),
  labelIds: labelIds.describe("Label ids from list_projects or create_label. Replaces the current labels when editing."),
};

const recurrenceHelp = "weekdays repeats Monday to Friday. interval repeats every N days, weeks, months or years. "
  + "basis completion counts the next date from the day the task is completed instead of the scheduled date. "
  + "endsAtDeadline stops the series after the last date on or before the task's deadline.";

const maxBatch = 50;
const maxCompletedDays = 31;
/** Total de caracteres de descrição que get_project devolve numa chamada. */
const descriptionBudget = 100_000;

/** Lê as tarefas aos poucos, na ordem pedida. Ids ausentes ou de outra conta voltam em notFound. */
async function readTasks(port: ToolPort, ids: string[]) {
  const found = new Map<string, TaskDetail>();
  for (let start = 0; start < ids.length; start += 5) {
    await Promise.all(ids.slice(start, start + 5).map(async (id) => {
      try {
        found.set(id, await port.getTask(id));
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    }));
  }
  return { tasks: ids.flatMap((id) => found.get(id) ?? []), notFound: ids.filter((id) => !found.has(id)) };
}

/** Mantém só a seção pedida; null é o grupo sem seção. */
function sectionPage(page: ProjectPage, sectionId: string | null): ProjectPage {
  if (sectionId !== null && !page.sections.some(({ id }) => id === sectionId)) {
    throw new ApiError(404, "NOT_FOUND", "The section is not in this project.");
  }
  return {
    ...page,
    sections: page.sections.filter(({ id }) => id === sectionId),
    groups: page.groups.filter((group) => group.sectionId === sectionId),
    tasks: page.tasks.filter((task) => task.sectionId === sectionId),
  };
}

/** Troca o trecho pela descrição completa até o limite de tarefas e de texto, e lista as que ficaram de fora. */
async function withDescriptions(port: ToolPort, page: ProjectPage) {
  const descriptions = new Map<string, string>();
  let size = 0;
  const candidates = page.tasks.slice(0, maxBatch).map(({ id }) => id);
  for (let start = 0; start < candidates.length && size <= descriptionBudget; start += 5) {
    for (const task of (await readTasks(port, candidates.slice(start, start + 5))).tasks) {
      if (size + task.description.length > descriptionBudget) { size = descriptionBudget + 1; break; }
      size += task.description.length;
      descriptions.set(task.id, task.description);
    }
  }
  const tasks = page.tasks.map(({ descriptionExcerpt, ...task }) => descriptions.has(task.id)
    ? { ...task, description: descriptions.get(task.id)! }
    : { ...task, descriptionExcerpt });
  const omitted = page.tasks.filter(({ id }) => !descriptions.has(id)).map(({ id }) => id);
  return {
    ...page, tasks,
    ...omitted.length ? {
      descriptionsOmitted: omitted,
      note: `The response limit was reached: ${omitted.length} tasks carry only descriptionExcerpt. Read them with get_tasks.`,
    } : {},
  };
}

const taskEdit = z.strictObject({
  taskId, title: editTaskInput.shape.title, ...taskFields,
  recurrence: editTaskInput.shape.recurrence
    .describe("Repeats the task from anchorDate, as YYYY-MM-DD, or null to stop repeating. " + recurrenceHelp),
  destination: editTaskInput.shape.destination.describe("Moves the task to a project, and to one of its sections or null."),
});

async function editOne(port: ToolPort, { taskId: id, ...changes }: z.output<typeof taskEdit>) {
  const { revision } = await port.getTask(id);
  return port.editTask(id, { revision, ...changes });
}

const maxImageBytes = 1024 * 1024;
/** Lado maior que os modelos costumam ver; acima disso o cliente reduziria a imagem de qualquer forma. */
const maxImageEdge = 1568;
const maxTextBytes = 200 * 1024;
const imageTypes = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const textTypes = /^(text\/|application\/(json|xml|yaml|x-yaml|toml|javascript|x-sh|sql)\b|[^;]+\+(json|xml)\b)/;

function base64(bytes: Uint8Array) {
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

/** Devolve imagens, reduzidas quando grandes, e textos pequenos. Áudio, vídeo e outros arquivos ficam só com os dados do anexo. */
async function readAttachment(port: ToolPort, taskId: string, attachmentId: string) {
  const { attachments } = await port.getAttachments(taskId);
  const attachment = attachments.find(({ id }) => id === attachmentId);
  if (!attachment) throw new ApiError(404, "NOT_FOUND", "The attachment is not on this task.");
  const { contentType, size } = attachment;
  const unreadable = (reason: string) => new ApiError(422, "ATTACHMENT_NOT_READABLE", reason, { attachment });
  if (imageTypes.has(contentType)) {
    const bytes = await port.readAttachment(attachmentId);
    if (size <= maxImageBytes) return new WithImage({ attachment }, { data: base64(bytes), mimeType: contentType });
    const reduced = await port.reduceImage(bytes, { maxEdge: maxImageEdge, maxBytes: maxImageBytes });
    if (!reduced) throw unreadable("The image could not be reduced to a readable size.");
    const { data, ...dimensions } = reduced;
    return new WithImage({ attachment, reduced: dimensions }, { data: base64(data), mimeType: "image/jpeg" });
  }
  if (textTypes.test(contentType)) {
    if (size > maxTextBytes) throw unreadable(`Text files up to ${maxTextBytes} bytes can be read; this one has ${size}.`);
    return { attachment, text: new TextDecoder().decode(await port.readAttachment(attachmentId)) };
  }
  throw unreadable(`Only images (PNG, JPEG, GIF, WebP) and text files can be read. This one is ${contentType}.`);
}

/** Ferramentas oferecidas aos clientes MCP. Ao mudar esta lista, atualize o tools.json do desktop com `pnpm test -u`. */
export const tools: Record<string, Tool> = {
  get_today: tool({
    title: "Get today's tasks",
    description: "Lists overdue tasks and tasks for today, by the earlier of each task's due date and deadline. "
      + "Also returns referenceDate, the current date in the workspace time zone.",
    input: z.strictObject({ includeCompleted }),
    readOnly: true,
    run: (port, input) => port.getToday(input.includeCompleted),
  }),
  get_upcoming: tool({
    title: "Get upcoming tasks",
    description: "Lists tasks by day for the period starting at the given date, each on the earlier of its due date and deadline.",
    input: z.strictObject({ start: civilDate.optional().describe("First day as YYYY-MM-DD. Defaults to the current period.") }),
    readOnly: true,
    run: (port, input) => port.getUpcoming(input.start),
  }),
  list_projects: tool({
    title: "List projects and labels",
    description: "Lists the Inbox, the active projects and the labels, with their ids and task counts. "
      + "Archived projects are only counted, unless includeArchived is set.",
    input: z.strictObject({
      includeArchived: z.boolean().optional().describe("Also list the archived projects, in archivedProjects. Defaults to false."),
    }),
    readOnly: true,
    run: async (port, { includeArchived }) => {
      const navigation = await port.getNavigation();
      return includeArchived ? { ...navigation, archivedProjects: (await port.listArchivedProjects()).projects } : navigation;
    },
  }),
  get_completed: tool({
    title: "Get completed tasks",
    description: `Lists the tasks completed between two dates, newest first, including each completed date of recurring tasks. `
      + `The period has at most ${maxCompletedDays} days; for longer periods, call once per period.`,
    input: z.strictObject({
      from: civilDate.describe("First day as YYYY-MM-DD. Resolve relative dates from referenceDate."),
      to: civilDate.describe(`Last day as YYYY-MM-DD, at most ${maxCompletedDays - 1} days after from.`),
    }),
    readOnly: true,
    run: (port, input) => port.getCompleted(input.from, input.to),
  }),
  get_project: tool({
    title: "Get a project",
    description: "Returns a project with its sections and tasks. The Inbox is also a project. Tasks carry a description excerpt; "
      + "set includeDescriptions to get full descriptions, and sectionId to read one section, in a single call.",
    input: z.strictObject({
      projectId: entityId.describe("Project id from list_projects."),
      sectionId: entityId.nullable().optional()
        .describe("Return only this section and its tasks, or null for the tasks outside any section."),
      includeCompleted,
      includeDescriptions: z.boolean().optional().describe(
        `Replace descriptionExcerpt with the full description, for up to ${maxBatch} tasks and ${descriptionBudget} characters. `
        + "Tasks past the limit are listed in descriptionsOmitted. Defaults to false."),
    }),
    readOnly: true,
    run: async (port, { projectId: id, sectionId: section, includeCompleted: completed, includeDescriptions }) => {
      const page = await port.getProject(id, completed);
      const shown = section === undefined ? page : sectionPage(page, section);
      return includeDescriptions ? withDescriptions(port, shown) : shown;
    },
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
    description: "Returns a task with its full description and subtasks. Lists only carry an excerpt of the description. "
      + "To read several tasks, use get_tasks, or get_project with includeDescriptions.",
    input: z.strictObject({ taskId }),
    readOnly: true,
    run: (port, input) => port.getTask(input.taskId),
  }),
  get_tasks: tool({
    title: "Get several tasks",
    description: `Returns up to ${maxBatch} tasks in one call, each as get_task does, in the order asked. `
      + "Ids that do not exist are listed in notFound.",
    input: z.strictObject({
      taskIds: z.array(entityId).min(1).max(maxBatch).describe("Task ids returned by other tools."),
    }),
    readOnly: true,
    run: (port, input) => readTasks(port, [...new Set(input.taskIds)]),
  }),
  get_comments: tool({
    title: "Get a task's comments",
    description: "Lists the comments on a task, oldest first. Tasks report how many they have in commentCount.",
    input: z.strictObject({ taskId }),
    readOnly: true,
    run: (port, input) => port.getComments(input.taskId),
  }),
  get_attachments: tool({
    title: "Get a task's attachments",
    description: "Lists the files attached to a task, oldest first, with name, type and size. "
      + "Tasks report how many they have in attachmentCount.",
    input: z.strictObject({ taskId }),
    readOnly: true,
    run: (port, input) => port.getAttachments(input.taskId),
  }),
  read_attachment: tool({
    title: "Read an attachment",
    description: "Returns the content of an attachment: images (PNG, JPEG, GIF, WebP) as an image, and text files up to "
      + `${maxTextBytes} bytes as text. Images over ${maxImageBytes} bytes come as a JPEG up to ${maxImageEdge} px on the `
      + "longest side, with the sizes in reduced. Other files cannot be read.",
    input: z.strictObject({ taskId, attachmentId: entityId.describe("Attachment id from get_attachments.") }),
    readOnly: true,
    run: (port, input) => readAttachment(port, input.taskId, input.attachmentId),
  }),
  create_task: tool({
    title: "Create a task",
    description: "Creates a task. Without projectId it goes to the Inbox.",
    input: z.strictObject({
      title, ...taskFields,
      projectId: projectId.describe("Project id from list_projects. Defaults to the Inbox."),
      sectionId: sectionId.describe("Section id from get_project."),
      parentId: parentId.describe("Parent task id, to create a subtask."),
      recurrence: recurrence.describe("Repeats the task. anchorDate is the first date, as YYYY-MM-DD. " + recurrenceHelp),
    }),
    readOnly: false,
    run: (port, input) => port.createTask(input),
  }),
  edit_task: tool({
    title: "Edit a task",
    description: "Changes only the fields provided. Read the task first when the new value depends on the current one. "
      + "To change several tasks, use edit_tasks.",
    input: taskEdit,
    readOnly: false,
    run: (port, edit) => editOne(port, edit),
  }),
  edit_tasks: tool({
    title: "Edit several tasks",
    description: `Applies up to ${maxBatch} edits in one call, in order, each like edit_task. The edits are not atomic: `
      + "each one is saved on its own, and the ones that fail are listed in failed with their error.",
    input: z.strictObject({ edits: z.array(taskEdit).min(1).max(maxBatch).describe("One entry per task, with its own changes.") }),
    readOnly: false,
    run: async (port, { edits }) => {
      const tasks: TaskDetail[] = [];
      const failed: { taskId: string; error: object }[] = [];
      for (const edit of edits) {
        try {
          tasks.push(await editOne(port, edit));
        } catch (error) {
          if (!(error instanceof ApiError)) throw error;
          const { code, message, details } = error;
          failed.push({ taskId: edit.taskId, error: { code, message, details } });
        }
      }
      return { tasks, failed };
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
  reopen_task: tool({
    title: "Reopen a task",
    description: "Reopens a completed task, and its completed parents. For a recurring task, give the occurrenceId used to "
      + "complete it: the task moves back to that date. Only its latest completion can be undone.",
    input: z.strictObject({
      taskId,
      occurrenceId: entityId.optional()
        .describe("Recurring tasks only: the occurrenceId the task had when it was completed, as sent to complete_task."),
    }),
    readOnly: false,
    run: async (port, { taskId: id, occurrenceId }) => {
      const { revision } = await port.getTask(id);
      return occurrenceId ? port.undoCompletion(id, { revision, occurrenceId }) : port.reopenTask(id, revision);
    },
  }),
  add_comment: tool({
    title: "Comment on a task",
    description: "Adds a comment to a task, for notes and progress that should not replace the description.",
    input: z.strictObject({ taskId, body: createCommentInput.shape.body.describe("Markdown text.") }),
    readOnly: false,
    run: (port, input) => port.addComment(input.taskId, input.body),
  }),
  create_project: tool({
    title: "Create a project",
    description: "Creates a project. Create sections in it with create_section.",
    input: z.strictObject({
      name: createProjectInput.shape.name,
      description: createProjectInput.shape.description.describe(`Plain text, up to ${PROJECT_DESCRIPTION_LIMIT} characters.`),
      color: createProjectInput.shape.color,
      icon: createProjectInput.shape.icon,
      parentId: createProjectInput.shape.parentId.describe("Project id from list_projects, to nest the new project under it."),
    }),
    readOnly: false,
    run: (port, input) => port.createProject(input),
  }),
  edit_project: tool({
    title: "Edit a project",
    description: "Changes only the fields provided. The Inbox cannot be renamed or nested.",
    input: z.strictObject({
      projectId: entityId.describe("Project id from list_projects."),
      name: editProjectInput.shape.name,
      description: editProjectInput.shape.description.describe(`Plain text, up to ${PROJECT_DESCRIPTION_LIMIT} characters. Replaces the whole description.`),
      defaultSectionName: editProjectInput.shape.defaultSectionName
        .describe("Name shown for the tasks outside any section, or null for the default name."),
      color: editProjectInput.shape.color,
      icon: editProjectInput.shape.icon,
      parentId: editProjectInput.shape.parentId.describe("Project id to nest this project under, or null for the top level."),
    }),
    readOnly: false,
    run: async (port, { projectId: id, ...changes }) => {
      if (!Object.keys(changes).length) throw new ApiError(422, "VALIDATION_FAILED", "Give at least one field to change.");
      const { project } = await port.getProject(id);
      return port.editProject(id, { revision: project.revision, ...changes });
    },
  }),
  archive_project: tool({
    title: "Archive or restore a project",
    description: "Archives a project, which hides it and its tasks from the lists, or restores an archived one. "
      + "Nothing is deleted. The Inbox cannot be archived.",
    input: z.strictObject({
      projectId: entityId.describe("Project id from list_projects, including archivedProjects."),
      archived: z.boolean().describe("true to archive, false to restore."),
    }),
    readOnly: false,
    run: async (port, { projectId: id, archived }) => {
      const { project } = await port.getProject(id);
      return port.setProjectArchived(id, project.revision, archived);
    },
  }),
  create_label: tool({
    title: "Create a label",
    description: "Creates a label. Assign it with labelIds in create_task or edit_task. Names are unique.",
    input: nameInput,
    readOnly: false,
    run: (port, input) => port.createLabel(input.name),
  }),
  rename_label: tool({
    title: "Rename a label",
    description: "Renames a label everywhere it is used. Names are unique.",
    input: z.strictObject({ labelId: entityId.describe("Label id from list_projects."), name: nameInput.shape.name }),
    readOnly: false,
    run: async (port, { labelId, name }) => {
      const label = (await port.getNavigation()).labels.find(({ id }) => id === labelId);
      if (!label) throw new ApiError(404, "NOT_FOUND", "The label does not exist.");
      return port.renameLabel(labelId, label.revision, name);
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
  edit_section: tool({
    title: "Edit a section",
    description: "Renames a section or replaces its description. Changes only the fields provided.",
    input: z.strictObject({
      projectId: entityId.describe("Project id of the section, from list_projects."),
      sectionId: entityId.describe("Section id from get_project."),
      name: editNamedDetailsInput.shape.name,
      description: editNamedDetailsInput.shape.description.describe("Markdown text. Replaces the whole description."),
    }),
    readOnly: false,
    run: async (port, { projectId: id, sectionId: section, ...changes }) => {
      if (changes.name === undefined && changes.description === undefined) {
        throw new ApiError(422, "VALIDATION_FAILED", "Give name or description.");
      }
      const found = (await port.getProject(id)).sections.find(({ id: candidate }) => candidate === section);
      if (!found) throw new ApiError(404, "NOT_FOUND", "The section is not in this project.");
      return port.editSection(section, { revision: found.revision, ...changes });
    },
  }),
};

const text = (value: unknown): ToolContent[] => [{ type: "text", text: JSON.stringify(value) }];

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
    const output = await tool.run(port, input.data);
    const [value, extra]: [object, ToolContent[]] = output instanceof WithImage
      ? [output.value, [{ type: "image", ...output.image }]] : [output, []];
    return { result: { content: [...text({ workspace, ...value }), ...extra] }, wrote: !tool.readOnly };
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
    annotations: { readOnlyHint: readOnly, destructiveHint: name.startsWith("edit_") || name === "rename_label", openWorldHint: false },
  }));
}
