import { projectExport, exportRequest } from "./project-export";
import { countsFor } from "./document";
import { exportLocalWorkspace, localDestination, restoreLocalWorkspace } from "./local";
import { restoreOptions } from "./restore-options";
import {
  applySourcePlan, invalidImport, newLabels, planSourceImport, projectPreview, readFiles, sourceCounts, sourceFor,
} from "./source-import";
import { parseDocument } from "./validate";
import { ApiError, notFound } from "../product/errors";
import { asProduct, mutateProduct, type Workspace } from "../product/local-workspace";
import { entityId } from "../validation/product";
import type { ImportPreview, ImportReceipt, ImportResult, SourceImportPreview, SourceImportResult } from "../types";

export const maxImportBytes = 32 * 1024 * 1024;
const tokenLifetime = 20 * 60_000;
const projectFile = /^\/projects\/([^/]+)\/export$/;
const sourcePath = /^\/import\/sources\/([^/]+)\/(preview|confirm)$/;
const operationPath = /^\/import\/operations\/([^/]+)$/;

export type Preview = { binding: string; token: string; expires: number };
export type ImportReceipts = Record<string, { binding: string; result: ImportReceipt }>;
type LocalImports = { workspace: Workspace; imports?: ImportReceipts; revision: number };
/** A backup restored in this commit: the IDs its tasks received, and whether the previous records left. */
export type LocalRestoration = { taskIds: Map<string, string>; replaced: boolean };
type Portability = {
  method: string;
  path: string;
  init: RequestInit;
  workspace: Workspace;
  /** Recibos do espaço local. Ausentes numa conta, que importa pelo servidor. */
  imports?: ImportReceipts;
  previews: Map<string, Preview>;
  /** Confirma que o espaço aberto ainda é o mesmo. */
  check?: () => Promise<unknown>;
  commit: <T>(run: (current: LocalImports) => Promise<{
    value: T; next?: Omit<LocalImports, "revision"> & { restored?: LocalRestoration };
  }>) => Promise<T>;
};

export function isLocalPortability(path: string, local: boolean) {
  return path === "/export" || projectFile.test(path) || (local && path.startsWith("/import/"));
}

function attachment(fileName: string) {
  return { "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(fileName) };
}

/** Exportação da cópia local e, no espaço local, importação e restauração. Usado no navegador e no desktop. */
export async function localPortability({ method, path, init, workspace, imports, previews, check, commit }: Portability) {
  const url = new URL(path, "https://feito.invalid");
  const project = projectFile.exec(url.pathname);
  if (method === "GET" && project) {
    const file = projectExport(asProduct(workspace), project[1], exportRequest(url.searchParams));
    return new Response(file.body, { headers: { "Content-Type": file.contentType, ...attachment(file.fileName) } });
  }
  if (method === "GET" && url.pathname === "/export") {
    const { document, referenceDate } = exportLocalWorkspace(workspace);
    return Response.json(document, { headers: attachment(`feito-dados-${referenceDate}.json`) });
  }
  if (!imports) throw notFound();
  const operation = operationPath.exec(url.pathname);
  if (method === "GET" && operation) {
    const receipt = imports[operation[1]];
    if (!receipt) throw notFound();
    return Response.json({ ...receipt.result, status: "completed" });
  }

  const sourceParts = sourcePath.exec(url.pathname);
  const source = sourceParts ? sourceFor(sourceParts[1]) : undefined;
  const action = sourceParts?.[2] ?? url.pathname.split("/").at(-1);
  if (method !== "POST" || (action !== "preview" && action !== "confirm")) throw notFound();
  const headers = new Headers(init.headers);
  const operationId = entityId.safeParse(headers.get("X-Operation-Id"));
  // The browser and the desktop send a Blob; the phone sends the bytes, as React Native's Blob cannot be read.
  const body = init.body;
  const size = body instanceof Uint8Array ? body.byteLength : body instanceof Blob ? body.size : Infinity;
  if (!operationId.success || size > maxImportBytes) {
    throw invalidImport([{ path: "", message: "Escolha um arquivo de até 32 MB para importar." }]);
  }
  const id = operationId.data;
  const bytes = body instanceof Uint8Array ? new Uint8Array(body).buffer : await (body as Blob).arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const binding = (source ?? "backup") + ":" + Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  const backup = source ? undefined : parseDocument(new Uint8Array(bytes));
  const files = source && readFiles(new Uint8Array(bytes));
  const options = !source && action === "confirm" ? restoreOptions(headers) : undefined;
  await check?.();

  if (action === "preview") {
    const product = asProduct(workspace);
    const result = source && files ? planSourceImport(product, source, files) : undefined;
    const possible = !!(backup?.document || result?.plan);
    const expires = Date.now() + tokenLifetime;
    const token = possible ? crypto.randomUUID() : null;
    for (const [key, preview] of previews) {
      if (preview.expires <= Date.now() || previews.size >= 20) previews.delete(key);
    }
    if (token) previews.set(id, { binding, token, expires });
    const metadata = { previewToken: token, expiresAt: token ? new Date(expires).toISOString() : null };
    if (source && result) {
      return Response.json({
        ...metadata, source, target: result.target && { id: result.target.id, name: result.target.data.name },
        counts: result.plan ? sourceCounts(result.plan, newLabels(product, result.plan).size, result.target) : null,
        projects: result.plan ? projectPreview(result.plan) : [],
        warnings: result.warnings, errors: result.errors, referenceDate: product.referenceDate,
      } satisfies SourceImportPreview);
    }
    return Response.json({
      ...metadata,
      schemaVersion: backup?.schemaVersion ?? null,
      counts: backup?.document ? countsFor(backup.document) : null,
      errors: backup?.errors ?? [],
      destination: localDestination(workspace, backup?.document ?? undefined),
    } satisfies ImportPreview);
  }

  const result = await commit<ImportResult | SourceImportResult>(async (current) => {
    const receipt = current.imports?.[id];
    if (receipt) {
      if (receipt.binding !== binding) throw new ApiError(409, "IMPORT_OPERATION_CONFLICT", "A operação já foi usada para outro arquivo.");
      return { value: receipt.result };
    }
    const preview = previews.get(id);
    if (!preview || preview.token !== headers.get("X-Preview-Token") || preview.expires <= Date.now() || preview.binding !== binding) {
      throw new ApiError(410, "PREVIEW_EXPIRED", "Escolha o arquivo de novo para gerar uma prévia.");
    }
    let { workspace } = current;
    let value: ImportResult | SourceImportResult;
    let restored: LocalRestoration | undefined;
    if (source && files) {
      const randomUUID = () => crypto.randomUUID();
      const access = { workspace, allocateId: randomUUID, revision: current.revision };
      value = await mutateProduct(access, { all: true }, (product) => {
        const result = planSourceImport(product, source, files);
        if (!result.plan) throw invalidImport(result.errors);
        const summary = sourceCounts(result.plan, newLabels(product, result.plan).size, result.target);
        return { operationId: id, summary, projectIds: applySourcePlan(product, result.plan, result.target, randomUUID) };
      });
      workspace = access.workspace;
    } else {
      if (!backup?.document) throw invalidImport(backup?.errors ?? []);
      const restoration = restoreLocalWorkspace(workspace, backup.document, options!);
      ({ workspace } = restoration);
      restored = { taskIds: restoration.taskIds, replaced: restoration.replaced };
      value = { operationId: id, summary: countsFor(backup.document), taskIds: Object.fromEntries(restoration.taskIds) };
    }
    const saved: ImportReceipt = "taskIds" in value
      ? { operationId: id, summary: value.summary, taskIds: value.taskIds }
      : { operationId: id, summary: value.summary };
    return {
      value, next: { workspace, imports: { ...current.imports, [id]: { binding, result: saved } }, restored },
    };
  });
  previews.delete(id);
  await check?.();
  return Response.json(result);
}
