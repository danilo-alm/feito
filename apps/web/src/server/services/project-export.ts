import "server-only";
import { exportRequest, projectExport } from "@feito/core/portability/project-export";
import type { ProductAccess } from "@/server/db/product";
import { readProjectView } from "@/server/db/product-reads";

export { exportRequest };

/** Reads only the exported project's sections, tasks and labels, as its page does. */
export async function exportProject(access: ProductAccess, id: string, request: ReturnType<typeof exportRequest>) {
  const { product } = await readProjectView(access, id);
  return projectExport(product, id, request);
}
