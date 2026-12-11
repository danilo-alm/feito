import "server-only";
import { and, count, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  groupKey, isActive, type Product, type Project, type Section, type Task, type TaskGroup,
} from "@feito/core/domain/product";
import type { MutationScope } from "@feito/core/product/port";
import type { Transaction } from "./client";
import {
  mapRows, mapTaskLabels, readCalendar, readAttachmentCounts, readCommentCounts, readLabelRecord, readProjectRecord, readSectionRecord,
  readTaskRecord,
} from "./product";
import type { ProductReader } from "./product-crypto";
import { labels, preferences, projects, sections, taskLabels, tasks } from "./schema";

type TaskRow = typeof tasks.$inferSelect;
type SectionRow = typeof sections.$inferSelect;

async function fetchTasksById(tx: Transaction, tenantId: string, ids: string[], cache: Map<string, TaskRow>) {
  const missing = [...new Set(ids)].filter((id) => !cache.has(id));
  if (!missing.length) return;
  const rows = await tx.select().from(tasks).where(and(eq(tasks.tenantId, tenantId), inArray(tasks.id, missing)));
  for (const row of rows) cache.set(row.id, row);
}

async function fetchChildren(tx: Transaction, tenantId: string, parentIds: string[], cache: Map<string, TaskRow>) {
  const unique = [...new Set(parentIds)];
  if (!unique.length) return [];
  const rows = await tx.select().from(tasks).where(and(eq(tasks.tenantId, tenantId), inArray(tasks.parentId, unique)));
  for (const row of rows) cache.set(row.id, row);
  return rows;
}

async function fetchSectionsById(tx: Transaction, tenantId: string, ids: string[], cache: Map<string, SectionRow>) {
  const missing = [...new Set(ids)].filter((id) => !cache.has(id));
  if (!missing.length) return;
  const rows = await tx.select().from(sections).where(and(eq(sections.tenantId, tenantId), inArray(sections.id, missing)));
  for (const row of rows) cache.set(row.id, row);
}

/**
 * Loads only the records declared by `scope` inside an existing repeatable-read transaction,
 * decrypting each needed row at most once and recording exact set coverage.
 */
export async function loadScopedProduct(
  tx: Transaction, reader: ProductReader, tenantId: string, scope: MutationScope,
): Promise<Product> {
  const [preference] = await tx.select().from(preferences).where(eq(preferences.tenantId, tenantId));
  if (!preference) throw new Error("Preferências indisponíveis.");
  const cal = await readCalendar(reader, preference);
  const projectMap = await mapRows(
    await tx.select().from(projects).where(eq(projects.tenantId, tenantId)),
    (row) => readProjectRecord(reader, row),
  );
  const labelMap = await mapRows(
    await tx.select().from(labels).where(eq(labels.tenantId, tenantId)),
    (row) => readLabelRecord(reader, row),
  );

  const taskRows = new Map<string, TaskRow>();
  const sectionRows = new Map<string, SectionRow>();
  const coverage = {
    all: false,
    groups: new Set<string>(),
    children: new Set<string>(),
    subtrees: new Set<string>(),
    sections: new Set<string>(),
    sectionTasks: new Set<string>(),
    projectTasks: new Set<string>(),
    labelLinks: new Set<string>(),
    ids: new Set<string>(),
  };
  const counts = {
    activeByProject: new Map<string, number>(),
    totalByProject: new Map<string, number>(),
    bySection: new Map<string, number>(),
    activeByLabel: new Map<string, number>(),
  };
  const existing = new Set<string>();

  const loadGroup = async (group: TaskGroup) => {
    coverage.groups.add(groupKey(group));
    if (group.parentId) coverage.children.add(group.parentId);
    const members = await tx.select().from(tasks).where(and(
      eq(tasks.tenantId, tenantId),
      eq(tasks.projectId, group.projectId),
      group.sectionId === null ? isNull(tasks.sectionId) : eq(tasks.sectionId, group.sectionId),
      group.parentId === null ? isNull(tasks.parentId) : eq(tasks.parentId, group.parentId),
    ));
    for (const row of members) {
      taskRows.set(row.id, row);
      coverage.children.add(row.id);
    }
    if (members.length) await fetchChildren(tx, tenantId, members.map((row) => row.id), taskRows);
  };

  for (const selector of scope.tasks ?? []) {
    if ("task" in selector) {
      await fetchTasksById(tx, tenantId, [selector.task], taskRows);
    } else if ("family" in selector) {
      coverage.children.add(selector.family);
      await fetchTasksById(tx, tenantId, [selector.family], taskRows);
      const task = taskRows.get(selector.family);
      if (!task) continue;
      coverage.groups.add(groupKey({ projectId: task.projectId, sectionId: task.sectionId, parentId: task.id }));
      if (task.parentId) {
        await fetchTasksById(tx, tenantId, [task.parentId], taskRows);
        const parent = taskRows.get(task.parentId);
        if (parent?.parentId) await fetchTasksById(tx, tenantId, [parent.parentId], taskRows);
      }
      const children = await fetchChildren(tx, tenantId, [task.id], taskRows);
      if (children.length) {
        for (const child of children) coverage.children.add(child.id);
        await fetchChildren(tx, tenantId, children.map((child) => child.id), taskRows);
      }
    } else if ("groupOf" in selector) {
      await fetchTasksById(tx, tenantId, [selector.groupOf], taskRows);
      const task = taskRows.get(selector.groupOf);
      if (task) await loadGroup({ projectId: task.projectId, sectionId: task.sectionId, parentId: task.parentId });
    } else if ("parentGroupOf" in selector) {
      await fetchTasksById(tx, tenantId, [selector.parentGroupOf], taskRows);
      const task = taskRows.get(selector.parentGroupOf);
      if (task?.parentId) {
        await fetchTasksById(tx, tenantId, [task.parentId], taskRows);
        const parent = taskRows.get(task.parentId);
        if (parent) await loadGroup({ projectId: parent.projectId, sectionId: parent.sectionId, parentId: parent.parentId });
      }
    } else if ("group" in selector) {
      await loadGroup(selector.group);
    } else if ("inboxRoot" in selector) {
      const inbox = [...projectMap.values()].find((project) => project.isInbox);
      if (inbox) await loadGroup({ projectId: inbox.id, sectionId: null, parentId: null });
    } else if ("sectionProjectRoot" in selector) {
      await fetchSectionsById(tx, tenantId, [selector.sectionProjectRoot], sectionRows);
      const section = sectionRows.get(selector.sectionProjectRoot);
      if (section) await loadGroup({ projectId: section.projectId, sectionId: null, parentId: null });
    } else if ("subtree" in selector) {
      coverage.subtrees.add(selector.subtree);
      coverage.children.add(selector.subtree);
      const tree = await tx.execute<{ id: string }>(sql`
        WITH RECURSIVE tree(id) AS (
          SELECT id FROM domain.tasks WHERE tenant_id = ${tenantId} AND id = ${selector.subtree}
          UNION ALL
          SELECT t.id FROM domain.tasks t JOIN tree ON t.parent_id = tree.id WHERE t.tenant_id = ${tenantId}
        )
        SELECT id FROM tree
      `);
      const ids = tree.rows.map((row) => row.id);
      await fetchTasksById(tx, tenantId, ids, taskRows);
      for (const id of ids) {
        const row = taskRows.get(id);
        if (!row) continue;
        coverage.children.add(row.id);
        coverage.groups.add(groupKey({ projectId: row.projectId, sectionId: row.sectionId, parentId: row.id }));
      }
    } else if ("ancestors" in selector) {
      const chain = await tx.execute<{ id: string }>(sql`
        WITH RECURSIVE chain(id, parent_id) AS (
          SELECT id, parent_id FROM domain.tasks WHERE tenant_id = ${tenantId} AND id = ${selector.ancestors}
          UNION ALL
          SELECT t.id, t.parent_id FROM domain.tasks t JOIN chain ON t.id = chain.parent_id WHERE t.tenant_id = ${tenantId}
        )
        SELECT id FROM chain WHERE id <> ${selector.ancestors}
      `);
      const ancestorIds = chain.rows.map((row) => row.id);
      if (ancestorIds.length) {
        await fetchTasksById(tx, tenantId, ancestorIds, taskRows);
        for (const id of ancestorIds) coverage.children.add(id);
        await fetchChildren(tx, tenantId, ancestorIds, taskRows);
      }
    } else if ("section" in selector) {
      coverage.sectionTasks.add(selector.section);
      await fetchSectionsById(tx, tenantId, [selector.section], sectionRows);
      const section = sectionRows.get(selector.section);
      if (section) {
        coverage.groups.add(groupKey({ projectId: section.projectId, sectionId: section.id, parentId: null }));
        const rows = await tx.select().from(tasks).where(and(
          eq(tasks.tenantId, tenantId), eq(tasks.projectId, section.projectId), eq(tasks.sectionId, section.id),
        ));
        for (const row of rows) taskRows.set(row.id, row);
      }
    } else if ("project" in selector) {
      coverage.projectTasks.add(selector.project);
      const rows = await tx.select().from(tasks).where(and(
        eq(tasks.tenantId, tenantId), eq(tasks.projectId, selector.project),
      ));
      for (const row of rows) taskRows.set(row.id, row);
    }
  }

  const sectionProjects = new Set(scope.sectionsOf ?? []);
  if (scope.sectionsOfSection?.length) {
    await fetchSectionsById(tx, tenantId, scope.sectionsOfSection, sectionRows);
    for (const id of scope.sectionsOfSection) {
      const section = sectionRows.get(id);
      if (section) sectionProjects.add(section.projectId);
    }
  }
  if (sectionProjects.size) {
    for (const projectId of sectionProjects) coverage.sections.add(projectId);
    const rows = await tx.select().from(sections).where(and(
      eq(sections.tenantId, tenantId), inArray(sections.projectId, [...sectionProjects]),
    ));
    for (const row of rows) sectionRows.set(row.id, row);
  }
  const neededSectionIds = [
    ...(scope.sections ?? []),
    ...[...taskRows.values()].flatMap((row) => row.sectionId ? [row.sectionId] : []),
  ];
  await fetchSectionsById(tx, tenantId, neededSectionIds, sectionRows);

  const sectionMap = await mapRows([...sectionRows.values()], (row) => readSectionRecord(reader, row));
  const taskMap = await mapRows([...taskRows.values()], (row) => readTaskRecord(reader, row));

  const labelTaskIds = new Set(taskRows.keys());
  if (scope.labelLinks?.length) {
    for (const labelId of scope.labelLinks) coverage.labelLinks.add(labelId);
    const linked = await tx.select({ taskId: taskLabels.taskId }).from(taskLabels).where(and(
      eq(taskLabels.tenantId, tenantId), inArray(taskLabels.labelId, scope.labelLinks),
    ));
    for (const { taskId } of linked) labelTaskIds.add(taskId);
  }
  const linkRows = labelTaskIds.size
    ? await tx.select({ taskId: taskLabels.taskId, labelId: taskLabels.labelId }).from(taskLabels).where(and(
      eq(taskLabels.tenantId, tenantId), inArray(taskLabels.taskId, [...labelTaskIds]),
    ))
    : [];
  const taskLabelMap = mapTaskLabels(linkRows);

  const commentCounts = await readCommentCounts(tx, [...taskRows.keys()]);
  const attachmentCounts = await readAttachmentCounts(tx, [...taskRows.keys()]);

  const checkTasks: string[] = [];
  const checkSections: string[] = [];
  for (const { collection, id } of scope.ids ?? []) {
    coverage.ids.add(id);
    if (collection === "projects") { if (projectMap.has(id)) existing.add(id); }
    else if (collection === "labels") { if (labelMap.has(id)) existing.add(id); }
    else if (collection === "tasks") { if (taskMap.has(id)) existing.add(id); else checkTasks.push(id); }
    else if (collection === "sections") { if (sectionMap.has(id)) existing.add(id); else checkSections.push(id); }
  }
  if (checkTasks.length) {
    const found = await tx.select({ id: tasks.id }).from(tasks)
      .where(and(eq(tasks.tenantId, tenantId), inArray(tasks.id, checkTasks)));
    for (const { id } of found) existing.add(id);
  }
  if (checkSections.length) {
    const found = await tx.select({ id: sections.id }).from(sections)
      .where(and(eq(sections.tenantId, tenantId), inArray(sections.id, checkSections)));
    for (const { id } of found) existing.add(id);
  }

  if (scope.counts?.totalByProject?.length) {
    for (const id of scope.counts.totalByProject) counts.totalByProject.set(id, 0);
    const rows = await tx.select({ projectId: tasks.projectId, total: count() }).from(tasks)
      .where(and(eq(tasks.tenantId, tenantId), inArray(tasks.projectId, scope.counts.totalByProject)))
      .groupBy(tasks.projectId);
    for (const row of rows) counts.totalByProject.set(row.projectId, row.total);
  }
  if (scope.counts?.bySection?.length) {
    for (const id of scope.counts.bySection) counts.bySection.set(id, 0);
    const rows = await tx.select({ sectionId: tasks.sectionId, total: count() }).from(tasks)
      .where(and(eq(tasks.tenantId, tenantId), inArray(tasks.sectionId, scope.counts.bySection)))
      .groupBy(tasks.sectionId);
    for (const row of rows) if (row.sectionId) counts.bySection.set(row.sectionId, row.total);
  }
  if (scope.counts?.activeByProject?.length) {
    const projectIds = scope.counts.activeByProject.filter((id) => counts.totalByProject.get(id) !== 0);
    for (const id of scope.counts.activeByProject) counts.activeByProject.set(id, 0);
    if (projectIds.length) {
      const rows = await tx.select().from(tasks).where(and(eq(tasks.tenantId, tenantId), inArray(tasks.projectId, projectIds)));
      for (const row of rows) {
        const task = taskMap.get(row.id) ?? await readTaskRecord(reader, row);
        if (isActive(task)) counts.activeByProject.set(row.projectId, (counts.activeByProject.get(row.projectId) ?? 0) + 1);
      }
    }
  }
  if (scope.counts?.activeByLabel?.length) {
    for (const id of scope.counts.activeByLabel) counts.activeByLabel.set(id, 0);
    const activeProjectIds = [...projectMap.values()].filter((project) => !project.data.archived).map((project) => project.id);
    if (activeProjectIds.length) {
      const rows = await tx.select({ labelId: taskLabels.labelId, task: tasks }).from(taskLabels)
        .innerJoin(tasks, and(eq(tasks.tenantId, taskLabels.tenantId), eq(tasks.id, taskLabels.taskId)))
        .where(and(
          eq(taskLabels.tenantId, tenantId),
          inArray(taskLabels.labelId, scope.counts.activeByLabel),
          inArray(tasks.projectId, activeProjectIds),
        ));
      const decoded = new Map<string, Task>();
      for (const { labelId, task: row } of rows) {
        const task = taskMap.get(row.id) ?? decoded.get(row.id) ?? await readTaskRecord(reader, row);
        decoded.set(row.id, task);
        if (isActive(task)) counts.activeByLabel.set(labelId, (counts.activeByLabel.get(labelId) ?? 0) + 1);
      }
    }
  }

  return {
    ...cal,
    projects: projectMap, sections: sectionMap, tasks: taskMap, labels: labelMap, taskLabels: taskLabelMap,
    commentCounts, attachmentCounts, coverage, counts, existing,
  };
}
