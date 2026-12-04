import { Temporal } from "@js-temporal/polyfill";
import { defaultLocale, referenceDate, type InitialPreferences } from "../domain/preferences";
import { deviceTimezone } from "../domain/timezones";
import type { Project, Section, Task } from "../domain/product";
import type { Locale } from "../types";
import { locales } from "../validation/preferences";
import { defaultsForView, type TaskPayload } from "../validation/product";
import { newWorkspace, type Workspace } from "./local-workspace";
import { starterTexts } from "./starter-texts";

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

function outline(locale: Locale) {
  const text = starterTexts[locale];
  const inbox: StarterTask[] = [{ ...text.welcome, dueIn: 0 }, text.capture, text.tour];
  const sections: { name: string; tasks: StarterTask[] }[] = [
    { name: text.tryIt, tasks: [
      { ...text.details, priority: 2 },
      { ...text.steps, subtasks: [{ title: text.subtask }, { title: text.ownStep }] },
      { ...text.repeat, dueIn: 0, daily: true },
      text.move,
    ] },
    { name: text.makeItYours, tasks: [text.board, { ...text.settings, dueIn: 1 }, { ...text.archive, dueIn: 7 }] },
  ];
  return { inbox, project: text.project, sections };
}

/** Tasks and one project that show a new person how to use the app. `allocateId` returns a new UUID on each call. */
export function starterContent(
  inboxId: string, { locale, timezone }: InitialPreferences, allocateId: () => string, now = Temporal.Now.instant(),
): StarterContent {
  const { inbox, project, sections } = outline(locale);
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

  addTasks(inbox, inboxId, null);
  const projectId = allocateId();
  content.projects.push({
    id: projectId, revision: 1, isInbox: false,
    data: {
      name: project.name, description: project.description, color: "verde", icon: "compass",
      archived: false, view: { ...defaultsForView }, createdAt,
    },
  });
  for (const [position, section] of sections.entries()) {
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
const untouched = locales.map((locale) => starterContent("", { locale, timezone: "UTC" }, () => ""));
const untouchedSignatures = new Set(untouched.map(signature));

/** Records in a workspace that still has only the initial content, besides the Inbox. The same in every language. */
export const starterCounts = {
  projects: untouched[0].projects.length, sections: untouched[0].sections.length, tasks: untouched[0].tasks.length,
};

/** True while nobody has changed, completed, added or removed anything. Every edit advances a revision. */
export function isUntouchedStarter(content: StarterContent) {
  return [...content.projects, ...content.sections, ...content.tasks].every(({ revision }) => revision === 1)
    && untouchedSignatures.has(signature(content));
}

/** New local workspace in the given language and the time zone of the device, already with the initial content. */
export function starterWorkspace(locale: Locale = defaultLocale): Workspace {
  const workspace = newWorkspace();
  const preferences = { ...workspace.preferences, locale, timezone: deviceTimezone() ?? workspace.preferences.timezone };
  const content = starterContent(workspace.projects[0].id, { locale, timezone: preferences.timezone }, () => globalThis.crypto.randomUUID());
  return {
    ...workspace, preferences, projects: [...workspace.projects, ...content.projects], sections: content.sections, tasks: content.tasks,
  };
}
