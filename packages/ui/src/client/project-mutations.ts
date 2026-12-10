import type { Navigation, ProjectPage, ProjectStyle, ProjectSummary } from "@feito/core/types";
import { api } from "./api";
import { inOrder } from "./manual-order";
import { beginProjection, getQueryData, setQueryData, type QueryData } from "./store";

function patchNavigation(nav: Navigation | undefined, id: string, patch: (project: ProjectSummary) => ProjectSummary) {
  return nav && { ...nav, projects: nav.projects.map((project) => project.id === id ? patch(project) : project) };
}

function applyStyle(data: QueryData, id: string, style: Partial<ProjectStyle>) {
  const key = `project:${id}`;
  const page = data.get(key) as ProjectPage | undefined;
  if (page) data.set(key, { ...page, project: { ...page.project, ...style } });
  if (data.has("nav")) {
    data.set("nav", patchNavigation(data.get("nav") as Navigation | undefined, id, (project) => ({ ...project, ...style })));
  }
}

/** Aplica o projeto devolvido por uma escrita, sem voltar atrás de uma revisão mais nova. */
export function applySavedProject(saved: ProjectSummary) {
  const merge = <T extends { revision: number }>(project: T): T =>
    project.revision <= saved.revision ? { ...project, ...saved } : project;
  setQueryData<ProjectPage>(`project:${saved.id}`, (page) => page && { ...page, project: merge(page.project) });
  setQueryData<Navigation>("nav", (nav) => patchNavigation(nav, saved.id, merge));
}

/**
 * Mostra o novo ícone ou cor na hora, no título e na navegação, enquanto a escrita é enviada.
 * Em caso de falha, só esta previsão é descartada.
 */
export async function restyleProject<T>(id: string, style: Partial<ProjectStyle>, send: () => Promise<T>) {
  const projection = beginProjection((data) => applyStyle(data, id, style));
  try {
    return await send();
  } finally {
    projection.finish();
  }
}

type SectionAnchor = { beforeSectionId: string } | { afterSectionId: string };

function orderSections(page: ProjectPage | undefined, sectionIds: string[]) {
  if (!page) return page;
  const groups = page.groups.flatMap((group) => group.sectionId === null ? [] : [{ id: group.sectionId, group }]);
  return {
    ...page,
    sections: inOrder(page.sections, sectionIds),
    groups: [...page.groups.filter((group) => group.sectionId === null), ...inOrder(groups, sectionIds).map(({ group }) => group)],
  };
}

/** Ordem das seções depois de mover `id` para junto da âncora, ou `null` se a âncora não existe. */
export function movedSectionOrder(sectionIds: readonly string[], id: string, anchor: SectionAnchor) {
  if (!sectionIds.includes(id)) return null;
  const order = sectionIds.filter((sectionId) => sectionId !== id);
  const before = "beforeSectionId" in anchor;
  const index = order.indexOf(before ? anchor.beforeSectionId : anchor.afterSectionId);
  if (index < 0) return null;
  order.splice(before ? index : index + 1, 0, id);
  return order;
}

export async function moveProjectSection(projectId: string, id: string, anchor: SectionAnchor) {
  const key = `project:${projectId}`;
  const apply = (page: ProjectPage | undefined) => {
    const sectionIds = page && movedSectionOrder(page.sections.map((section) => section.id), id, anchor);
    return sectionIds ? orderSections(page, sectionIds) : page;
  };
  const section = getQueryData<ProjectPage>(key)?.sections.find((item) => item.id === id);
  if (!section) return;
  const projection = beginProjection((data) => data.set(key, apply(data.get(key) as ProjectPage | undefined)));
  try {
    const saved = await api.sections.move(id, section.revision, anchor);
    if (projection.active()) setQueryData<ProjectPage>(key, (page) => orderSections(page, saved.sectionIds));
    return saved;
  } finally {
    projection.finish();
  }
}
