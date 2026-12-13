import {
  compareProjects, groupTasks, isProjectInSubtree, orderedSections, projectParentId, projectTreeOrder, recordExists, requireCoverage,
  type Product, type Project, type Section,
} from "../domain/product";
import { ApiError } from "./errors";
import { defaultsForView, type ProjectPayload, type ProjectView, type SectionPayload } from "../validation/product";
import { inboxProject, labelSummaries, projectCounts, projectPage, projectSummaries, projectSummary, sectionDto } from "./product-dto";
import {
  nextRevision, placeInOrder, protectInbox, requireRevision, validation, visibleRecord, writableProject,
} from "./product-rules";
import type { ProjectMove } from "../types";
import type { ProductPort } from "./port";

export function createProjectsService<Access>({ allocateId, mutateProduct, readProjectView, readProductSummary }: Pick<ProductPort<Access>, "allocateId" | "mutateProduct" | "readProjectView" | "readProductSummary">) {
  /** Active or archived projects in tree order: each parent followed by its children. */
  function orderedProjects(product: Pick<Product, "projects">, archived: boolean) {
    return projectTreeOrder(product.projects, [...product.projects.values()]
      .filter((project) => !project.isInbox && project.data.archived === archived));
  }

  function siblingProjects(product: Pick<Product, "projects">, parentId: string | null) {
    return [...product.projects.values()]
      .filter((project) => !project.isInbox && !project.data.archived && projectParentId(product.projects, project) === parentId)
      .sort(compareProjects);
  }

  /** Validates a new parent for `project` (or for a project being created when `project` is undefined). */
  function validParent(product: Product, parentId: string | null, project?: Project) {
    if (parentId === null) return null;
    const parent = product.projects.get(parentId);
    if (!parent || parent.isInbox || parent.data.archived || (project && isProjectInSubtree(product.projects, project, parentId))) {
      throw new ApiError(422, "INVALID_PARENT", "Escolha outro projeto principal.");
    }
    return parent.id;
  }

  /** Stores `parentId` on the project, without placing it among its new siblings. */
  function storeParent(product: Product, original: Product, project: Project, parentId: string | null) {
    if ((project.data.parentId ?? null) === parentId) return project;
    const { parentId: _previous, ...data } = project.data;
    const updated = nextRevision(original.projects, { ...project, data: parentId ? { ...data, parentId } : data });
    product.projects.set(updated.id, updated);
    return updated;
  }

  /** Moves the project under `parentId`, at the end of its new siblings when the parent changes. */
  function changeParent(product: Product, original: Product, project: Project, parentId: string | null) {
    if (projectParentId(product.projects, project) === parentId) return storeParent(product, original, project, parentId);
    const moved = storeParent(product, original, project, parentId);
    placeInOrder(siblingProjects(product, parentId), moved, {}, original.projects, (record) => product.projects.set(record.id, record));
    return product.projects.get(moved.id)!;
  }

  function getNavigation(access: Access) {
    return readProductSummary(access, "navigation", (summary, calendar) => {
      const inbox = inboxProject(summary);
      return {
        inbox: { projectId: inbox.id, activeCount: summary.projectCounts.get(inbox.id) ?? 0 },
        todayCount: summary.todayCount,
        projects: projectSummaries(summary.projects, orderedProjects(summary, false), summary.projectCounts),
        archivedCount: orderedProjects(summary, true).length,
        labels: labelSummaries(summary.labels.values(), summary.labelCounts),
        referenceDate: calendar!.referenceDate,
      };
    });
  }

  function listProjects(access: Access, status: "active" | "archived") {
    return readProductSummary(access, `projects:${status}`, (summary) => ({
      projects: projectSummaries(summary.projects, orderedProjects(summary, status === "archived"), summary.projectCounts),
    }));
  }

  async function getProject(access: Access, id: string, includeCompleted?: boolean) {
    const { product, project } = await readProjectView(access, id);
    return projectPage(product, project, includeCompleted);
  }

  type NamedDetails = Pick<SectionPayload, "name" | "description">;
  type ProjectDetails = Pick<ProjectPayload, "name" | "description" | "color" | "icon">;
  type ParentChoice = { parentId?: string | null };

  function createProject(access: Access, { parentId = null, ...details }: ProjectDetails & ParentChoice) {
    const id = allocateId(access, 0);
    return mutateProduct(access, { ids: [{ collection: "projects", id }] }, (product, original) => {
      if (recordExists(product, product.projects, id)) throw new ApiError(409, "DESKTOP_ID_UNAVAILABLE", "O identificador já foi usado.");
      const parent = validParent(product, parentId);
      const createdAt = product.now.toString();
      const project = { id, revision: 1, isInbox: false, data: { ...details, createdAt, archived: false, view: defaultsForView } };
      product.projects.set(id, project);
      // A child goes to the end of its parent's children; a top-level project keeps the creation order.
      return projectSummary(product, parent ? changeParent(product, original, project, parent) : project, 0);
    });
  }

  function editProject(
    access: Access, id: string, revision: number,
    { parentId, ...patch }: Partial<ProjectDetails & Pick<ProjectPayload, "defaultSectionName">> & ParentChoice,
  ) {
    return mutateProduct(access, { counts: { activeByProject: [id] } }, (product, original) => {
      const current = visibleRecord(product.projects, id);
      protectInbox(current);
      writableProject(current);
      requireRevision(current, revision, () => projectSummary(product, current));
      const parent = parentId === undefined ? undefined : validParent(product, parentId, current);
      let project = nextRevision(original.projects, { ...current, data: { ...current.data, ...patch } });
      product.projects.set(id, project);
      if (parent !== undefined) project = changeParent(product, original, project, parent);
      return projectSummary(product, project);
    });
  }

  function updateProjectView(access: Access, id: string, patch: Partial<ProjectView>) {
    return mutateProduct(access, {}, (product, original) => {
      const current = writableProject(visibleRecord(product.projects, id));
      if (current.isInbox && patch.layout === "board") throw validation("layout", "Use Lista na Entrada.");
      if (!Object.keys(patch).length) return current.data.view;
      const view = { ...current.data.view, ...patch };
      product.projects.set(id, nextRevision(original.projects, { ...current, data: { ...current.data, view } }));
      return view;
    });
  }

  function setProjectArchived(access: Access, id: string, revision: number, archived: boolean) {
    return mutateProduct(access, { counts: { activeByProject: [id] } }, (product, original) => {
      const current = visibleRecord(product.projects, id);
      protectInbox(current);
      requireRevision(current, revision, () => projectSummary(product, current));
      if (current.data.archived === archived) return projectSummary(product, current);
      const project = nextRevision(original.projects, { ...current, data: { ...current.data, archived } });
      product.projects.set(id, project);
      return projectSummary(product, project);
    });
  }

  function moveProject(access: Access, id: string, { parentId, ...anchor }: ProjectMove) {
    return mutateProduct(access, {}, (product, original) => {
      let project = writableProject(visibleRecord(product.projects, id));
      protectInbox(project);
      const parent = parentId === undefined ? projectParentId(product.projects, project) : validParent(product, parentId, project);
      project = storeParent(product, original, project, parent);
      placeInOrder(siblingProjects(product, parent), project, anchor, original.projects,
        (record) => product.projects.set(record.id, record));
      return { projectIds: orderedProjects(product, false).map((record) => record.id) };
    });
  }

  /** Open tasks block the deletion unless `withTasks` confirms them; completed ones always go along. */
  function deleteProject(access: Access, id: string, revision: number, withTasks = false) {
    return mutateProduct(access, {
      sectionsOf: [id], tasks: [{ project: id }], counts: { activeByProject: [id], totalByProject: [id] },
    }, (product, original) => {
      const project = visibleRecord(product.projects, id);
      protectInbox(project);
      requireRevision(project, revision, () => projectSummary(product, project));
      const counts = projectCounts(product, id);
      if (counts.activeCount && !withTasks) {
        throw new ApiError(409, "PROJECT_NOT_EMPTY", "Confirme a exclusão das tarefas do projeto.", counts);
      }
      // Tasks go with the project, along with their subtasks, comments and attachments.
      requireCoverage(product, "projectTasks", id);
      for (const task of [...product.tasks.values()]) {
        if (task.projectId !== id) continue;
        product.tasks.delete(task.id);
        product.taskLabels.delete(task.id);
      }
      for (const section of orderedSections(product, id)) product.sections.delete(section.id);
      product.projects.delete(id);
      // Children move up to the top level instead of pointing at a missing parent.
      for (const child of [...product.projects.values()]) {
        if (child.data.parentId !== id) continue;
        const { parentId: _parentId, ...data } = child.data;
        product.projects.set(child.id, nextRevision(original.projects, { ...child, data }));
      }
    });
  }

  type SectionAnchor = { afterSectionId?: string; beforeSectionId?: string };

  function arrangeSections(product: Product, original: Product, section: Section, anchor: SectionAnchor) {
    const siblings = orderedSections(product, section.projectId).filter((sibling) => sibling.id !== section.id);
    const anchorId = anchor.afterSectionId ?? anchor.beforeSectionId;
    let index = siblings.length;
    if (anchorId) {
      const known = visibleRecord(product.sections, anchorId);
      const at = siblings.findIndex((sibling) => sibling.id === known.id);
      if (at < 0) throw new ApiError(422, "INVALID_ANCHOR", "Escolha outra seção do mesmo projeto.");
      index = at + Number(Boolean(anchor.afterSectionId));
    }
    siblings.splice(index, 0, section);
    for (const [position, sibling] of siblings.entries()) {
      if (sibling.id === section.id || sibling.data.position !== position) {
        product.sections.set(sibling.id, nextRevision(original.sections, {
          ...sibling, data: { ...sibling.data, position },
        }));
      }
    }
    return siblings.map((sibling) => sibling.id);
  }

  function createSection(access: Access, projectId: string, details: NamedDetails, anchor: SectionAnchor) {
    const id = allocateId(access, 0);
    const anchorId = anchor.afterSectionId ?? anchor.beforeSectionId;
    return mutateProduct(access, {
      ids: [{ collection: "sections", id }], sectionsOf: [projectId], ...(anchorId ? { sections: [anchorId] } : {}),
    }, (product, original) => {
      if (recordExists(product, product.sections, id)) throw new ApiError(409, "DESKTOP_ID_UNAVAILABLE", "O identificador já foi usado.");
      const project = writableProject(visibleRecord(product.projects, projectId));
      protectInbox(project);
      arrangeSections(product, original, { id, projectId, revision: 1, data: { ...details, position: 0 } }, anchor);
      return sectionDto(product, visibleRecord(product.sections, id), 0);
    });
  }

  function editableSection(product: Product, id: string, revision: number) {
    const section = visibleRecord(product.sections, id);
    writableProject(visibleRecord(product.projects, section.projectId));
    requireRevision(section, revision, () => sectionDto(product, section));
    return section;
  }

  function editSection(access: Access, id: string, revision: number, patch: Partial<NamedDetails>) {
    return mutateProduct(access, { sections: [id], counts: { bySection: [id] } }, (product, original) => {
      const current = editableSection(product, id, revision);
      const section = nextRevision(original.sections, { ...current, data: { ...current.data, ...patch } });
      product.sections.set(id, section);
      return sectionDto(product, section);
    });
  }

  function moveSection(access: Access, id: string, revision: number, anchor: SectionAnchor) {
    const anchorId = anchor.afterSectionId ?? anchor.beforeSectionId;
    return mutateProduct(access, {
      sectionsOfSection: [id], sections: anchorId ? [id, anchorId] : [id], counts: { bySection: [id] },
    }, (product, original) => {
      const section = editableSection(product, id, revision);
      return { sectionIds: arrangeSections(product, original, section, anchor) };
    });
  }

  function deleteSection(access: Access, id: string, revision: number) {
    return mutateProduct(access, {
      sections: [id], tasks: [{ section: id }, { sectionProjectRoot: id }], counts: { bySection: [id] },
    }, (product, original) => {
      const section = editableSection(product, id, revision);
      const rootGroup = { projectId: section.projectId, sectionId: null, parentId: null };
      const previousRoots = groupTasks(product, rootGroup);
      let position = (previousRoots.at(-1)?.data.position ?? -1) + 1;
      let movedTaskCount = 0;
      for (const root of groupTasks(product, { ...rootGroup, sectionId: id })) {
        product.tasks.set(root.id, nextRevision(original.tasks, {
          ...root, sectionId: null, data: { ...root.data, position: position++ },
        }));
        movedTaskCount++;
      }
      requireCoverage(product, "sectionTasks", id);
      for (const task of product.tasks.values()) {
        if (task.sectionId !== id) continue;
        product.tasks.set(task.id, nextRevision(original.tasks, { ...task, sectionId: null }));
        movedTaskCount++;
      }
      product.sections.delete(id);
      return { movedTaskCount };
    });
  }

  return {
    getNavigation, listProjects, getProject, createProject, editProject, updateProjectView, setProjectArchived,
    moveProject, deleteProject, createSection, editSection, moveSection, deleteSection,
  };
}
