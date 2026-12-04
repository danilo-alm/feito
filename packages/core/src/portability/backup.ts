import { z } from "zod";
import { attachmentKind, maxAttachmentsPerTask, normalizeContentType } from "../domain/attachments";
import { attachmentDuration, attachmentName, instant } from "../validation/product";
import type { PortableDocument } from "./document";
import { maxImportBytes } from "./local-request";
import { invalidImport } from "./source-import";
import { parseDocument } from "./validate";
import { readZip } from "./zip";

// O backup com anexos é um ZIP com o JSON de sempre, os arquivos e um índice que liga cada arquivo à tarefa.
export const backupDocument = "dados.json";
const backupIndex = "anexos.json";
const maxIndexBytes = 16 * 1024 * 1024;

const index = z.strictObject({
  type: z.literal("feito-attachments"),
  schemaVersion: z.literal(1),
  attachments: z.array(z.strictObject({
    path: z.string(),
    /** Referência da tarefa em `dados.json`. */
    taskId: z.string(),
    name: attachmentName,
    contentType: z.string(),
    size: z.number().int().min(0),
    durationMs: attachmentDuration.nullable(),
    createdAt: instant,
  })),
});

export type BackupAttachment = Omit<z.infer<typeof index>["attachments"][number], "path"> & { file: () => Promise<Blob> };
export type Backup = {
  document: Blob;
  /** Tarefas na ordem do documento, que a restauração mantém. */
  tasks: PortableDocument["tasks"];
  attachments: BackupAttachment[];
};

const invalid = (message: string) => invalidImport([{ path: "", message }]);

/** Lê o backup em ZIP e confere os anexos antes de qualquer mudança. Devolve `null` para outros arquivos. */
export async function openBackup(file: Blob, maxBytes: number): Promise<Backup | null> {
  const start = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (start[0] !== 0x50 || start[1] !== 0x4b) return null;
  const entries = await readZip(file).catch(() => { throw invalid("O arquivo ZIP está incompleto ou corrompido."); });
  const entry = entries.get(backupDocument);
  if (!entry || entry.size > maxImportBytes) throw invalid("O arquivo ZIP não é um backup do Feito.");
  const read = (path: string) => entries.get(path)!.read()
    .catch(() => { throw invalid(`O arquivo “${path}” do backup está corrompido.`); });
  const document = await read(backupDocument);
  // Os erros do documento aparecem na prévia, junto com os do JSON comum.
  const tasks = parseDocument(new Uint8Array(await document.arrayBuffer())).document?.tasks ?? [];
  if (!tasks.length) return { document, tasks, attachments: [] };

  const listed = entries.get(backupIndex);
  if (!listed || listed.size > maxIndexBytes) throw invalid("A lista de anexos do backup é inválida.");
  let content: unknown;
  try {
    content = JSON.parse(await (await read(backupIndex)).text());
  } catch {
    // Recusado pela validação.
  }
  const parsed = index.safeParse(content);
  const known = new Set(tasks.map(({ id }) => id));
  const perTask = new Map<string, number>();
  if (!parsed.success || parsed.data.attachments.some(({ taskId }) => {
    perTask.set(taskId, (perTask.get(taskId) ?? 0) + 1);
    return !known.has(taskId) || perTask.get(taskId)! > maxAttachmentsPerTask;
  })) throw invalid("A lista de anexos do backup é inválida.");
  return {
    document, tasks,
    attachments: parsed.data.attachments.map(({ path, ...attachment }) => {
      if (entries.get(path)?.size !== attachment.size || attachment.size > maxBytes) {
        throw invalid(`O arquivo do anexo “${attachment.name}” não está no backup ou tem outro tamanho.`);
      }
      const contentType = normalizeContentType(attachment.contentType, attachment.name);
      const timed = ["audio", "video"].includes(attachmentKind(contentType));
      return { ...attachment, contentType, durationMs: timed ? attachment.durationMs : null, file: () => read(path) };
    }),
  };
}
