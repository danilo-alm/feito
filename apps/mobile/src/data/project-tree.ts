import type { ProjectSummary } from "@feito/core/types";

/** Projects in sidebar order, each followed by its subprojects. */
export function projectTree(projects: ProjectSummary[]) {
  const children = new Map<string | null, ProjectSummary[]>();
  for (const project of projects) {
    const parent = project.parentId && projects.some((item) => item.id === project.parentId) ? project.parentId : null;
    children.set(parent, [...children.get(parent) ?? [], project]);
  }
  const rows: { project: ProjectSummary; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const project of children.get(parent) ?? []) {
      rows.push({ project, depth });
      walk(project.id, depth + 1);
    }
  };
  walk(null, 0);
  return rows;
}
