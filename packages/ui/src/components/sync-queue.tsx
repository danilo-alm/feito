"use client";

import { ListSkeleton } from "./skeleton";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { referenceDate } from "@feito/core/domain/preferences";
import type { QueueAction, QueueEntry, QueueTarget } from "@feito/core/product/queue-entries";
import { commentTimeLabel } from "../client/dates";
import { inSentence, intlLocale, translate as t, translateMessage } from "../client/locale";
import { useApp } from "./app";
import { useT } from "./language";
import { IconAlert, IconClock, IconUpload } from "./icons";
import { useFlip, useReadReveal } from "./motion";
import { Dialog, ReadFallback } from "./ui";
import { EmptyState } from "./empty-state";

const targetLabels: Record<QueueTarget, string> = {
  task: "Tarefa", comment: "Comentário", project: "Projeto", section: "Seção", label: "Etiqueta", preferences: "Preferências",
};
const actionLabels: Record<Exclude<QueueAction, "edit">, string> = {
  create: "Criação", delete: "Exclusão", complete: "Conclusão", reopen: "Reabertura", move: "Posição", duplicate: "Cópia",
  archive: "Arquivamento", unarchive: "Reativação", recurrence: "Repetição", view: "Visualização",
};
const fieldLabels: Record<string, string> = {
  title: "Título", name: "Nome", description: "Descrição", priority: "Prioridade", dueDate: "Data", dueTime: "Horário",
  labelIds: "Etiquetas", recurrence: "Repetição", destination: "Posição", parentId: "Posição", color: "Cor", icon: "Ícone",
  defaultSectionName: "Seção", body: "Texto", timezone: "Fuso horário", timeFormat: "Formato de hora", locale: "Idioma",
  todayLayout: "Visualização", upcomingLayout: "Visualização", todayTimeline: "Visualização",
  theme: "Aparência", lightTheme: "Aparência", darkTheme: "Aparência", accent: "Aparência",
  displayName: "Perfil", nickname: "Perfil", avatar: "Perfil",
};
/** Uma fila maior que isto aparece cortada. O fim dela só muda depois de o começo sair. */
const maxRows = 200;

export function pendingLabel(count: number) {
  return count === 1 ? t("1 alteração pendente") : t("{0} alterações pendentes", [count]);
}

function changeLabel({ target, action, fields }: QueueEntry) {
  const changes = action === "edit"
    ? [...new Set(fields.flatMap((field) => fieldLabels[field] ?? []))] : [actionLabels[action]];
  const list = new Intl.ListFormat(intlLocale(), { type: "conjunction" }).format(changes.map((label) => inSentence(t(label))));
  return list ? t("{0}: {1}", [t(targetLabels[target]), list]) : t(targetLabels[target]);
}

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

type Failure = { id: string; reason?: string };
type QueueProps = {
  /** Lê a fila deste espaço. Precisa ser estável entre renderizações. */
  read: () => Promise<QueueEntry[]>;
  /** Muda sempre que a fila ou o estado do envio pode ter mudado. */
  version: unknown;
  /** Estado da sincronização em texto. */
  label?: string;
  syncing: boolean;
  /** Recusada pelo servidor. As seguintes esperam por ela. */
  blocked?: string;
  error?: string;
  /** O servidor não responde, com ou sem alterações na fila. */
  offline?: boolean;
  sending?: readonly string[];
  /** Envia a fila agora. Ausente quando o espaço não pode sincronizar. */
  onSync?: () => void;
  /** Pergunta e descarta. */
  onDiscard: (id: string) => Promise<void>;
  /** Ação no lugar de sincronizar, como entrar de novo. */
  action?: ReactNode;
};

function QueueRow({ entry, state, failure, onSync, onDiscard }: {
  entry: QueueEntry; state: "waiting" | "sending" | "failed"; failure?: Failure; onSync?: () => void; onDiscard: () => void;
}) {
  const t = useT();
  const zone = deviceZone();
  const { timeFormat } = useApp();
  const Icon = state === "failed" ? IconAlert : state === "sending" ? IconUpload : IconClock;
  // Durante o reenvio os botões continuam no lugar para não perder o foco.
  const waiting = state === "sending";
  return (
    <li className="queue-row" data-flip={entry.id} data-queue={state}>
      <Icon aria-hidden="true" />
      <div className="queue-text">
        <strong>{entry.name ?? t(targetLabels[entry.target])}</strong>
        <span className="hint">{changeLabel(entry)} · <time dateTime={entry.authoredAt}>{commentTimeLabel(entry.authoredAt, referenceDate(zone), zone, timeFormat)}</time></span>
      </div>
      <span className="queue-state">{state === "failed" ? t("Com erro") : state === "sending" ? t("Enviando") : t("Pendente")}</span>
      {failure && (
        <div className="queue-failure">
          {failure.reason && <p role="alert">{translateMessage(failure.reason)}</p>}
          <p className="hint">{t("As próximas mudanças esperam por ela. Descartar restaura o valor do servidor.")}</p>
          <div className="queue-actions">
            {onSync && <button type="button" className="btn" aria-disabled={waiting} onClick={() => { if (!waiting) onSync(); }}>{t("Tentar de novo")}</button>}
            <button type="button" className="btn ghost danger" aria-disabled={waiting} onClick={() => { if (!waiting) onDiscard(); }}>{t("Descartar…")}</button>
          </div>
        </div>
      )}
    </li>
  );
}

function QueueList({ read, version, label, syncing, blocked, error, offline, sending, onSync, onDiscard, action }: QueueProps) {
  const t = useT();
  const list = useRef<HTMLDivElement>(null);
  const [entries, setEntries] = useState<QueueEntry[]>();
  const [readError, setReadError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<Failure>();
  useFlip(list);
  useReadReveal(entries ? true : readError ? undefined : false, { ref: list, selector: ":scope > :is(.queue-list, .empty)" });

  useEffect(() => {
    let current = true;
    read().then((next) => {
      if (!current) return;
      setEntries(next);
      setReadError(undefined);
    }, (reason: unknown) => {
      if (current) setReadError(reason ?? new Error());
    });
    // Uma leitura antiga que termine depois não substitui a nova.
    return () => { current = false; };
  }, [read, version, attempt]);

  // A falha só deixa de valer quando a nova tentativa termina.
  useEffect(() => {
    if (!syncing) setFailure(blocked ? { id: blocked, reason: error } : undefined);
  }, [syncing, blocked, error]);

  // O controle com o foco pode sair da tela. O foco volta ao painel.
  useEffect(() => {
    if (document.activeElement === document.body) list.current?.closest<HTMLElement>("[role=dialog]")?.focus();
  }, [entries, failure]);

  const inFlight = new Set(syncing ? sending : undefined);
  const hidden = entries ? entries.length - maxRows : 0;
  return (
    <div ref={list} className="dialog-b queue">
      <div className="queue-head">
        <p className="hint" role="status">{[label, !!entries?.length && pendingLabel(entries.length)].filter(Boolean).join(" · ")}</p>
        {action || (onSync && !failure && <button type="button" className="btn" aria-disabled={syncing} onClick={() => { if (!syncing) onSync(); }}>
          {error && !blocked ? t("Tentar de novo") : t("Sincronizar agora")}</button>)}
      </div>
      {error && !blocked && !offline && <p className="queue-error" role="alert">{translateMessage(error)}</p>}
      {offline && !!entries && <EmptyState image="connection" title={<span role="alert">{t("Sem conexão com o servidor")}</span>}>
        {entries.length === 0 && t("O que você muda sem conexão espera aqui até ser enviado.")}
      </EmptyState>}
      {!entries
        ? <ReadFallback error={readError && new Error(t("Não foi possível ler a fila deste espaço."))} loading={false} skeleton={<ListSkeleton kind="detail" rows={3} />}
          onRetry={() => { setReadError(undefined); setAttempt((value) => value + 1); }} />
        : entries.length === 0
          ? !offline && <EmptyState image="sync" title={t("Nenhuma alteração pendente.")}>{t("O que você muda sem conexão espera aqui até ser enviado.")}</EmptyState>
          : <ul className="queue-list" aria-label={t("Alterações pendentes")}>
            {entries.slice(0, maxRows).map((entry) => (
              <QueueRow key={entry.id} entry={entry} failure={failure?.id === entry.id ? failure : undefined}
                state={inFlight.has(entry.id) ? "sending" : failure?.id === entry.id ? "failed" : "waiting"}
                onSync={onSync} onDiscard={() => void onDiscard(entry.id)} />
            ))}
          </ul>}
      {!!entries && !!readError && <p className="hint" role="alert">{t("Não foi possível ler a fila deste espaço.")} <button type="button" className="btn ghost" onClick={() => setAttempt((value) => value + 1)}>{t("Tentar de novo")}</button></p>}
      {hidden > 0 && <p className="hint">{t("Mais {0} na fila.", [hidden])}</p>}
    </div>
  );
}

/** As alterações de um espaço que ainda não chegaram ao servidor, na ordem de envio. */
export function SyncQueue({ open, onClose, ...queue }: QueueProps & { open: boolean; onClose: () => void }) {
  const t = useT();
  return (
    <Dialog open={open} onClose={onClose} title={t("Alterações pendentes")}>
      <QueueList {...queue} />
    </Dialog>
  );
}
