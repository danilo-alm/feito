import type { TaskAttachment } from "@feito/core/types";

/** Anexo do servidor como este computador o conhece. */
export type AttachmentCopy = { attachment: TaskAttachment; stored: boolean; pending: boolean; error: string | null };

export type CopyUsage = {
  /** Limite das cópias em bytes. Zero não guarda nenhuma. */
  limit: number;
  /** Espaço livre no disco, quando o sistema informa. */
  free: number | null;
  /** Arquivos do espaço local, que não contam no limite. */
  local: number;
  spaces: { spaceId: string; bytes: number; pending: number; keep: boolean }[];
};

type Actions = {
  list: { input: { spaceId: string; taskId: string }; result: AttachmentCopy[] };
  reconcile: { input: { spaceId: string; taskId: string; attachments: TaskAttachment[] }; result: AttachmentCopy[] };
  find: { input: { spaceId: string; id: string }; result: AttachmentCopy | null };
  pending: { input: { spaceId: string }; result: AttachmentCopy[] };
  settle: { input: { spaceId: string; id: string; error: string | null }; result: boolean };
  /** Guarda a miniatura que ainda falta. Devolve `null` quando o anexo não é conhecido. */
  setThumbnail: { input: { spaceId: string; id: string; thumbnail: string }; result: AttachmentCopy | null };
  discardPending: { input: { spaceId: string; id: string }; result: boolean };
  remove: { input: { spaceId: string; id: string }; result: null };
  clear: { input: { spaceId: string }; result: null };
  setKeep: { input: { spaceId: string; keep: boolean }; result: null };
  setLimit: { input: { bytes: number }; result: null };
  usage: { input: object; result: CopyUsage };
};

/** Cópias dos anexos de cada conta. As regras de limite e descarte ficam no armazenamento nativo. */
export type AttachmentCopies = {
  run<Action extends keyof Actions>(action: Action, input: Actions[Action]["input"]): Promise<Actions[Action]["result"]>;
  save(spaceId: string, attachment: TaskAttachment, file: Blob, pending: boolean): Promise<boolean>;
  /** Os bytes do arquivo, ou `null` quando ele não está neste computador. */
  read(spaceId: string, id: string): Promise<ArrayBuffer | null>;
};

export const withCopy = ({ attachment, stored, pending, error }: AttachmentCopy): TaskAttachment =>
  ({ ...attachment, copy: { stored, pending, ...(error !== null && { error }) } });

/** Versão na memória para os testes e a prévia do navegador, sem o descarte por limite. */
export function memoryCopies(): AttachmentCopies {
  const copies = new Map<string, AttachmentCopy & { spaceId: string; file?: Blob }>();
  const off = new Set<string>();
  let limit = 2 * 1024 ** 3;
  const key = (spaceId: string, id: string) => `${spaceId}/${id}`;
  const of = (spaceId: string) => [...copies.values()].filter((copy) => copy.spaceId === spaceId);
  const view = ({ attachment, stored, pending, error }: AttachmentCopy): AttachmentCopy => ({ attachment, stored, pending, error });
  const clear = (spaceId: string) => of(spaceId).filter((copy) => !copy.pending)
    .forEach((copy) => Object.assign(copy, { stored: false, file: undefined }));
  const actions: { [Action in keyof Actions]: (input: Actions[Action]["input"]) => Actions[Action]["result"] } = {
    list: ({ spaceId, taskId }) => of(spaceId).filter(({ attachment }) => attachment.taskId === taskId).map(view),
    reconcile({ spaceId, taskId, attachments }) {
      const ids = new Set(attachments.map(({ id }) => id));
      for (const copy of of(spaceId)) {
        if (copy.attachment.taskId === taskId && !copy.pending && !ids.has(copy.attachment.id)) copies.delete(key(spaceId, copy.attachment.id));
      }
      for (const attachment of attachments) {
        const current = copies.get(key(spaceId, attachment.id));
        copies.set(key(spaceId, attachment.id), { stored: false, ...current, spaceId, attachment, pending: false, error: null });
      }
      return actions.list({ spaceId, taskId });
    },
    find({ spaceId, id }) {
      const copy = copies.get(key(spaceId, id));
      return copy ? view(copy) : null;
    },
    pending: ({ spaceId }) => of(spaceId).filter(({ pending }) => pending).map(view),
    settle({ spaceId, id, error }) {
      const copy = copies.get(key(spaceId, id));
      if (copy) Object.assign(copy, { error, pending: copy.pending && error !== null });
      return !!copy;
    },
    setThumbnail({ spaceId, id, thumbnail }) {
      const copy = copies.get(key(spaceId, id));
      if (copy) copy.attachment = { ...copy.attachment, thumbnail: copy.attachment.thumbnail ?? thumbnail };
      return copy ? view(copy) : null;
    },
    discardPending: ({ spaceId, id }) => !!copies.get(key(spaceId, id))?.pending && copies.delete(key(spaceId, id)),
    remove({ spaceId, id }) { copies.delete(key(spaceId, id)); return null; },
    clear({ spaceId }) { clear(spaceId); return null; },
    setKeep({ spaceId, keep }) {
      if (keep) off.delete(spaceId);
      else { off.add(spaceId); clear(spaceId); }
      return null;
    },
    setLimit({ bytes }) { limit = bytes; return null; },
    usage: () => ({
      limit, free: null, local: 0,
      spaces: [...new Set([...copies.values()].map(({ spaceId }) => spaceId).concat(...off))].map((spaceId) => ({
        spaceId, keep: !off.has(spaceId), pending: of(spaceId).filter(({ pending }) => pending).length,
        bytes: of(spaceId).reduce((total, copy) => total + (copy.stored ? copy.attachment.size : 0), 0),
      })),
    }),
  };
  return {
    run: async (action, input) => actions[action](input),
    async save(spaceId, attachment, file, pending) {
      if (!pending && (off.has(spaceId) || attachment.size > limit)) return false;
      copies.set(key(spaceId, attachment.id), { spaceId, attachment, file, pending, stored: true, error: null });
      return true;
    },
    read: async (spaceId, id) => await copies.get(key(spaceId, id))?.file?.arrayBuffer() ?? null,
  };
}
