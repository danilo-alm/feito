import { api } from "@feito/ui/client/api";
import { moveInOrder, moveInTree, treeStep, type TreePlacement } from "@feito/ui/client/manual-order";
import { useApp } from "../app-context";

const refreshOrder = (key: string) => key === "nav" || key === "labels";

/**
 * Moves projects and labels in their manual order, as `useManualOrder` on the web: the new order shows at once,
 * the write goes out, and the official order of the response replaces it. Projects may change parent in the move.
 */
export function useManualOrder() {
  const app = useApp();
  const nav = app.nav;
  const moveProject = (id: string, placement: TreePlacement) => {
    if (!nav) return;
    const order = moveInTree(nav.projects, id, placement).map((project) => project.id);
    void app.run(() => moveInOrder("projects", order, () => api.projects.move(id, placement).then((result) => result.projectIds),
      { id, parentId: placement.parentId }), { revalidate: refreshOrder });
  };
  const moveLabel = (id: string, placement: TreePlacement) => {
    if (!nav) return;
    const order = moveInTree(nav.labels.map((label) => ({ id: label.id, parentId: null })), id, placement).map((label) => label.id);
    const { beforeId, afterId } = placement;
    void app.run(() => moveInOrder("labels", order, () => api.labels.move(id, { beforeId, afterId }).then((result) => result.labelIds)),
      { revalidate: refreshOrder });
  };
  /** The menu's steps for a project, without dragging: up, down, into the previous one, out of its parent. */
  const projectStep = (id: string, step: "up" | "down" | "in" | "out") => {
    const placement = nav ? treeStep(nav.projects, id, step) : null;
    return placement ? () => moveProject(id, placement) : null;
  };
  return { moveProject, moveLabel, projectStep };
}
