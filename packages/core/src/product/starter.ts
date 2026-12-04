import { Temporal } from "@js-temporal/polyfill";
import { referenceDate } from "../domain/preferences";
import type { Project, Section, Task } from "../domain/product";
import { defaultsForView, type TaskPayload } from "../validation/product";
import { newWorkspace, type Workspace } from "./local-workspace";

export type StarterContent = { projects: Project[]; sections: Section[]; tasks: Task[] };

type StarterTask = {
  title: string;
  description?: string;
  priority?: TaskPayload["priority"];
  /** Days from the day the workspace is created. */
  dueIn?: number;
  daily?: boolean;
  subtasks?: StarterTask[];
};

// New workspaces open in English (`defaultPreferences`), so the content is in English too.
// Each task talks to the person and can be done in the app itself.
const inboxTasks: StarterTask[] = [
  {
    title: "Welcome to Feito! Click the circle to complete me", dueIn: 0,
    description: "That's all it takes to finish a task. Clicked by accident? Choose **Undo** in the message that appears.",
  },
  {
    title: "Write down the first thing on your mind",
    description: "Press `Q` on a keyboard, or tap the **+** button on your phone.\n\nIf you don't pick a project, the task lands here in the Inbox, and you can organize it later.",
  },
  {
    title: "Take a look at the project I prepared for you",
    description: "It's called **Getting to know Feito** and it's in your project list. Each task there shows you one thing you can do.",
  },
];

const project = {
  name: "Getting to know Feito",
  description: "A small project to try things out. Change anything you like: nothing here can break.",
  sections: [
    {
      name: "Try it out",
      tasks: [
        {
          title: "Open me to see what fits in a task", priority: 2,
          description: "This is my description. You can write **bold text**, lists and links here.\n\nYou can also give me a date, a priority and labels, or leave a comment for yourself.",
        },
        {
          title: "Break me into smaller steps",
          description: "Big tasks are easier to start when you split them up.",
          subtasks: [
            { title: "Complete me: I'm a subtask" },
            { title: "Open the main task and add a step of your own" },
          ],
        },
        {
          title: "Complete me today and I'll be back tomorrow", dueIn: 0, daily: true,
          description: "I repeat every day. Use **Repeat** for habits and bills, daily, weekly or monthly.",
        },
        {
          title: "Move me to the next section",
          description: "Drag me there, or choose **Move to…** in my menu.",
        },
      ],
    },
    {
      name: "Make it yours",
      tasks: [
        {
          title: "See this project as a board",
          description: "Open the view menu at the top of the project and choose **Board**. Each section becomes a column. You can go back to **List** whenever you want.",
        },
        {
          title: "Choose your language, theme and time zone", dueIn: 1,
          description: "They're all in **Settings**. The time zone tells me when your day begins, so check that it's right.",
        },
        {
          title: "Archive this project when you no longer need me", dueIn: 7,
          description: "Open the project menu and choose **Archive project**. If you miss me, I'll be in **Settings**, under **Archived projects**.",
        },
      ],
    },
  ] satisfies { name: string; tasks: StarterTask[] }[],
};

/** Tasks and one project that show a new person how to use the app. `allocateId` returns a new UUID on each call. */
export function starterContent(
  inboxId: string, timezone: string, allocateId: () => string, now = Temporal.Now.instant(),
): StarterContent {
  const createdAt = now.toString();
  const today = Temporal.PlainDate.from(referenceDate(timezone, now));
  const content: StarterContent = { projects: [], sections: [], tasks: [] };

  const addTasks = (tasks: StarterTask[], projectId: string, sectionId: string | null, parentId: string | null = null) => {
    for (const [position, task] of tasks.entries()) {
      const id = allocateId();
      const dueDate = task.dueIn === undefined ? null : today.add({ days: task.dueIn }).toString();
      content.tasks.push({
        id, projectId, sectionId, parentId, revision: 1, occurrenceId: task.daily ? allocateId() : null,
        data: {
          title: task.title, description: task.description ?? "", priority: task.priority ?? 4, position,
          createdAt, completedAt: null, dueDate, dueTime: null,
          recurrenceRule: task.daily && dueDate
            ? { frequency: "daily", anchorDate: dueDate, nominalDate: dueDate, time: null } : null,
        },
      });
      addTasks(task.subtasks ?? [], projectId, sectionId, id);
    }
  };

  addTasks(inboxTasks, inboxId, null);
  const projectId = allocateId();
  content.projects.push({
    id: projectId, revision: 1, isInbox: false,
    data: {
      name: project.name, description: project.description, color: "verde", icon: "compass",
      archived: false, view: { ...defaultsForView }, createdAt,
    },
  });
  for (const [position, section] of project.sections.entries()) {
    const id = allocateId();
    content.sections.push({ id, projectId, revision: 1, data: { name: section.name, description: "", position } });
    addTasks(section.tasks, projectId, id);
  }
  return content;
}

const signature = ({ projects, sections, tasks }: StarterContent) => JSON.stringify([
  projects.map(({ data }) => data.name).sort(),
  sections.map(({ data }) => data.name).sort(),
  tasks.map(({ data }) => data.title).sort(),
]);
const untouched = starterContent("", "UTC", () => "");
const untouchedSignature = signature(untouched);

/** Records in a workspace that still has only the initial content, besides the Inbox. */
export const starterCounts = {
  projects: untouched.projects.length, sections: untouched.sections.length, tasks: untouched.tasks.length,
};

/** True while nobody has changed, completed, added or removed anything. Every edit advances a revision. */
export function isUntouchedStarter(content: StarterContent) {
  return [...content.projects, ...content.sections, ...content.tasks].every(({ revision }) => revision === 1)
    && signature(content) === untouchedSignature;
}

/** New local workspace, already with the initial content. */
export function starterWorkspace(): Workspace {
  const workspace = newWorkspace();
  const content = starterContent(workspace.projects[0].id, workspace.preferences.timezone, () => globalThis.crypto.randomUUID());
  return {
    ...workspace, projects: [...workspace.projects, ...content.projects], sections: content.sections, tasks: content.tasks,
  };
}
