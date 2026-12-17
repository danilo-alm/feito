import type { Workspace } from "../product/local-workspace";
import type { ImportResult } from "../types";
import { exportLocalWorkspace, localDestinationIsEmpty } from "./local";

/** How much a space holds, as the offer to bring the local space into an account shows it. */
export type SpaceCounts = { tasks: number; projects: number };

/**
 * The offer made right after an account is connected on a device whose local space has something of its own.
 * An empty account takes the local space as it is; one with tasks can keep it apart or receive it.
 */
export type LocalOffer = { local: SpaceCounts; account: SpaceCounts & { empty: boolean } };

const counts = (workspace: Workspace): SpaceCounts => ({
  tasks: workspace.tasks.length,
  projects: workspace.projects.filter((project) => !project.isInbox).length,
});

/** Nothing to offer while the local space has only the Inbox, or the initial content nobody changed. */
export function localOffer(local: Workspace, account: Workspace): LocalOffer | undefined {
  if (localDestinationIsEmpty(local)) return undefined;
  return { local: counts(local), account: { ...counts(account), empty: localDestinationIsEmpty(account) } };
}

/** One request to the account's import routes, with the backup document as the body. */
export type ImportSend = (step: "preview" | "confirm", body: string, headers: Record<string, string>) => Promise<Response>;

async function reply<T>(response: Response) {
  const body = await response.json().catch(() => null) as (T & { error?: { message?: string } }) | null;
  if (!response.ok || !body) throw new Error(body?.error?.message ?? "Não foi possível levar as tarefas para a conta.");
  return body;
}

/**
 * Sends the local space to the account as a backup. The import always merges: the server takes an empty account's
 * place and only adds to one that has tasks, so nothing in the account is lost even if it changed since the offer.
 * An empty account also takes the local preferences. Resolves with the ID each local task received in the account.
 */
export async function sendLocalSpace(local: Workspace, accountEmpty: boolean, send: ImportSend) {
  const { document, taskIds } = exportLocalWorkspace(local);
  const body = JSON.stringify(document);
  const operationId = crypto.randomUUID();
  const preview = await reply<{ previewToken: string | null }>(await send("preview", body, { "X-Operation-Id": operationId }));
  if (!preview.previewToken) throw new Error("Não foi possível levar as tarefas para a conta.");
  const result = await reply<ImportResult>(await send("confirm", body, {
    "X-Operation-Id": operationId, "X-Preview-Token": preview.previewToken,
    "X-Restore-Mode": "merge", "X-Restore-Preferences": accountEmpty ? "backup" : "current",
  }));
  return new Map([...taskIds].flatMap(([local, backup]) => result.taskIds[backup] ? [[local, result.taskIds[backup]]] : []));
}
