import { z } from "zod";
import { Temporal } from "@js-temporal/polyfill";
import { defaultLocale, referenceDate } from "../domain/preferences";
import type { Project, Section, Task } from "../domain/product";
import type { Locale } from "../types";
import { locales, preferences } from "../validation/preferences";
import { defaultsForView, entityId, type TaskPayload } from "../validation/product";
import type { ProductPort } from "./port";
import { starterTexts } from "./starter-texts";

/** Language and time zone of the initial content, chosen on the first access. */
export type StarterChoice = { locale: Locale; timezone: string };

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
  inboxId: string, { locale, timezone }: StarterChoice, allocateId: () => string, now = Temporal.Now.instant(),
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
          createdAt, completedAt: null, dueDate, dueTime: null, durationMinutes: null, deadline: null,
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

/** IDs one starter takes: projects, sections, tasks and the occurrence of each daily task. The same in every language. */
export const starterIdCount = (() => {
  let count = 0;
  starterContent("", { locale: defaultLocale, timezone: "UTC" }, () => String(count++));
  return count;
})();

/** The device creates the IDs, so a queued operation replays with the same records on the server. */
export const starterInput = z.strictObject({
  locale: z.enum(locales),
  timezone: preferences.shape.timezone,
  ids: z.array(entityId).length(starterIdCount).refine((ids) => new Set(ids).size === ids.length),
});

/** The first access ends by adding the initial content in the chosen language and time zone. */
export function createStarterService<Access>({ mutateProduct }: Pick<ProductPort<Access>, "mutateProduct">) {
  /** Only while the workspace has nothing besides the empty Inbox: a later device or a restored backup keeps what it has. */
  function addStarter(access: Access, { locale, timezone, ids }: z.infer<typeof starterInput>) {
    return mutateProduct(access, { all: true }, (product) => {
      const inbox = [...product.projects.values()].find((project) => project.isInbox);
      if (!inbox || product.projects.size > 1 || product.sections.size || product.tasks.size || product.labels.size) {
        return { added: false };
      }
      let next = 0;
      const content = starterContent(inbox.id, { locale, timezone }, () => ids[next++], product.now);
      for (const project of content.projects) product.projects.set(project.id, project);
      for (const section of content.sections) product.sections.set(section.id, section);
      for (const task of content.tasks) product.tasks.set(task.id, task);
      return { added: true };
    });
  }
  return { addStarter };
}
