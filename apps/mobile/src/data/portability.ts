import { requireOptionalNativeModule } from "expo";
import { Directory, File as FSFile, Paths } from "expo-file-system";
import { api, ApiFailure } from "@feito/ui/client/api";
import { workspace } from "./workspace";

const native = requireOptionalNativeModule<{ share(uri: string): Promise<boolean> }>("FeitoAttachmentPreview");

/** A file chosen in Files: its name and its bytes, which go as the body of an import. */
export type PickedFile = { name: string; size: number; bytes: Uint8Array<ArrayBuffer> };

/**
 * Writes the backup of the open space to the cache and opens the share sheet, where it can be saved to
 * Files or sent with AirDrop. The file is removed when the sheet closes, so no copy stays in the app.
 * Resolves with the file name when the person finished an action.
 */
export async function shareBackup(): Promise<string | undefined> {
  let response: Response;
  try {
    response = await workspace.fetch(api.portability.exportUrl(), { method: "GET", credentials: "same-origin", cache: "no-store" });
  } catch {
    throw new ApiFailure(0, "NETWORK_ERROR", "Sem conexão com o servidor. Tente de novo.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: { code?: string; message?: string } } | null;
    throw new ApiFailure(response.status, body?.error?.code ?? "INTERNAL_ERROR", body?.error?.message ?? "Não foi possível exportar o backup.");
  }
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const name = (encoded ? decodeURIComponent(encoded) : /filename="([^"]+)"/i.exec(disposition)?.[1] ?? "feito-dados.json")
    .replace(/[/\\:]/g, "-");
  const bytes = new Uint8Array(await response.arrayBuffer());
  const dir = new Directory(Paths.cache, "exports");
  dir.create({ intermediates: true, idempotent: true });
  const file = new FSFile(dir, name);
  file.create({ overwrite: true });
  file.write(bytes);
  try {
    if (!native) throw new ApiFailure(0, "DOWNLOAD_FAILED", "Não foi possível compartilhar o arquivo.");
    return await native.share(file.uri) ? name : undefined;
  } finally {
    try { file.delete(); } catch { /* Already gone. */ }
  }
}

/** Opens Files for one or more documents of the given types. Resolves with nothing when cancelled. */
export async function pickFiles(types: string[], multiple = false): Promise<PickedFile[]> {
  const picked = multiple
    ? await FSFile.pickFileAsync({ multipleFiles: true, mimeTypes: types })
    : await FSFile.pickFileAsync({ mimeTypes: types });
  if (picked.canceled) return [];
  const files = Array.isArray(picked.result) ? picked.result : [picked.result];
  return Promise.all(files.map(async (file) => ({ name: file.name, size: file.size, bytes: await file.bytes() as Uint8Array<ArrayBuffer> })));
}
