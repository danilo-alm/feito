import { useCallback, useEffect, useRef, useState } from "react";
import {
  ATTACHMENT_RETENTION_DAYS, type AttachmentRemovalPreview, type AttachmentRetentionDays, type AttachmentStorage, type StoredAttachment,
} from "@feito/core/types";
import { api } from "../client/api";
import { NEAR_LIMIT, usedPercent } from "../client/admin";
import { formatBytes } from "../client/attachments";
import { cacheScope } from "../client/store";
import { refreshProjects, useApp } from "./app";
import { IconCheck, IconChevronDown, IconAlert, IconClock, IconFile, IconPaperclip, IconTrash } from "./icons";
import { useT } from "./language";
import { SettingsGroup, SettingsRow } from "./settings";
import { Dialog, MenuButton, ReadFallback, useToast } from "./ui";

type T = ReturnType<typeof useT>;

const attachmentsLabel = (t: T, count: number) => count === 1 ? t("1 anexo") : t("{0} anexos", [count]);
const tasksLabel = (t: T, count: number) => count === 1 ? t("1 tarefa") : t("{0} tarefas", [count]);
const periodLabel = (t: T, days: AttachmentRetentionDays) => days === 365 ? t("1 ano") : t("{0} dias", [days]);
const ruleLabel = (t: T, days: AttachmentRetentionDays | null) =>
  days === null ? t("Nunca") : days === 365 ? t("1 ano após concluir") : t("{0} dias após concluir", [days]);

/** Lê o resumo, descartando respostas antigas e as de outra conta. */
function useStorage() {
  const [data, setData] = useState<AttachmentStorage>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(true);
  const sequence = useRef(0);
  const reload = useCallback(async () => {
    const request = ++sequence.current;
    const scope = cacheScope();
    setLoading(true);
    try {
      const next = await api.storage.read();
      if (request !== sequence.current || scope !== cacheScope()) return;
      setData(next);
      setError(undefined);
    } catch (reason) {
      if (request === sequence.current) setError(reason);
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload();
    return () => { sequence.current++; };
  }, [reload]);
  return { data, error, loading, reload };
}

/** Espaço dos anexos da conta, com a limpeza manual e a regra que o servidor aplica sozinho. */
export function StorageSettings() {
  const t = useT();
  const app = useApp();
  const { data, error, loading, reload } = useStorage();
  const [reviewing, setReviewing] = useState(false);
  const [listing, setListing] = useState(false);
  const [busy, setBusy] = useState(false);

  const setRule = async (days: AttachmentRetentionDays | null) => {
    if (busy || days === data?.retentionDays) return;
    setBusy(true);
    try {
      if (days !== null) {
        const due = await app.run(() => api.storage.previewRemoval(days));
        if (!due) return;
        if (due.count && !await app.confirm({
          title: t("Remover sozinho após {0}?", [periodLabel(t, days)]),
          body: t("{0} ({1}) já passaram do prazo e saem na próxima limpeza, em até uma hora. Não dá para desfazer.",
            [attachmentsLabel(t, due.count), formatBytes(due.bytes)]),
          confirmLabel: t("Ativar"), danger: true,
        })) return;
      }
      await app.run(() => api.storage.setRetention(days));
      await reload();
    } finally {
      setBusy(false);
    }
  };

  // Um servidor de antes dos limites não informa nenhum dos dois.
  const off = data?.allowed === false;
  const limited = !off && data?.limitBytes != null;
  if (off && !data.count) return (
    <SettingsGroup id="armazenamento" title={t("Armazenamento")}><div className="set-card"><AttachmentsOff /></div></SettingsGroup>
  );
  return (
    <SettingsGroup id="armazenamento" title={t("Armazenamento")}
      footer={(limited ? `${t("O limite é definido por quem administra esta instalação.")} ` : "") + t("Tarefas recorrentes e projetos arquivados ficam de fora. Anexos removidos não voltam: exporte um backup antes, se quiser guardar.")}>
      {!data ? <div className="set-card"><ReadFallback error={error} loading={loading} onRetry={() => void reload()} skeleton={
        <div className="set-row" aria-busy="true"><span className="hint">{t("Medindo os anexos…")}</span></div>} /></div> : (
        <div className="set-card">
          {off && <AttachmentsOff />}
          <Summary storage={data} />
          {data.count > 0 && (
            <SettingsRow icon={<IconTrash />} label={t("Liberar espaço")}
              hint={t("Remove os anexos de tarefas concluídas há algum tempo. Você vê o que sai antes de confirmar.")}
              control={<button type="button" className="btn" disabled={busy} onClick={() => setReviewing(true)}>{t("Revisar…")}</button>} />
          )}
          <SettingsRow icon={<IconClock />} label={t("Remover sozinho")}
            hint={data.retentionDays === null ? t("Os anexos ficam até você excluir.")
              : t("Uma vez por dia, saem os anexos de tarefas concluídas há {0} ou mais. Reabrir a tarefa antes disso mantém os anexos.",
                [periodLabel(t, data.retentionDays)])}
            control={<MenuButton className="btn" label={t("Remover sozinho: {0}", [ruleLabel(t, data.retentionDays)])}
              title={t("Remover sozinho")} items={() => [null, ...ATTACHMENT_RETENTION_DAYS].map((days) => ({
                label: ruleLabel(t, days), disabled: busy, onSelect: () => void setRule(days),
                icon: days === data.retentionDays ? <IconCheck /> : <span className="stor-unchecked" />,
              }))}>{ruleLabel(t, data.retentionDays)}<IconChevronDown /></MenuButton>} />
          {data.largest.length > 0 && (
            <SettingsRow icon={<IconFile />} label={t("Maiores anexos")}
              hint={t("{0} · {1}", [data.largest[0].name, formatBytes(data.largest[0].size)])}
              control={<button type="button" className="btn ghost" aria-expanded={listing} aria-controls="stor-largest"
                onClick={() => setListing((open) => !open)}>{listing ? t("Ocultar") : t("Ver lista")}</button>}
              extra={listing && <AttachmentList id="stor-largest" items={data.largest} />} />
          )}
        </div>
      )}
      <RemovalDialog open={reviewing} onClose={() => setReviewing(false)} retentionDays={data?.retentionDays ?? null}
        onDone={() => void reload()} />
    </SettingsGroup>
  );
}

function AttachmentsOff() {
  const t = useT();
  return <SettingsRow icon={<IconPaperclip />} label={t("Anexos desligados")}
    hint={t("Quem administra esta instalação desligou o envio de anexos nesta conta. O botão de anexar some das tarefas.")}
    control={<span className="adm-off">{t("Desligado")}</span>} />;
}

function Summary({ storage }: { storage: AttachmentStorage }) {
  const t = useT();
  const { bytes, count, taskCount, open, completed, archived, measuring } = storage;
  const limit = storage.allowed === false ? null : storage.limitBytes ?? null;
  const percent = usedPercent(bytes, limit);
  const near = percent !== undefined && percent >= NEAR_LIMIT;
  const whole = Math.max(limit ?? 0, bytes);
  const parts = [
    { key: "open", label: t("Tarefas abertas"), bytes: open },
    { key: "completed", label: t("Tarefas concluídas"), bytes: completed },
    { key: "archived", label: t("Projetos arquivados"), bytes: archived },
  ];
  const description = parts.map(({ label, bytes: value }) => t("{0}: {1}", [label, formatBytes(value)])).join(", ");
  return (
    <div className="stor-summary">
      <p className="stor-total">
        <strong>{formatBytes(bytes)}</strong>
        <span className="hint">{limit !== null ? t("de {0}, em {1}", [formatBytes(limit), attachmentsLabel(t, count)]) : count ? t("{0} em {1}", [attachmentsLabel(t, count), tasksLabel(t, taskCount)]) : t("Nenhum anexo nesta conta.")}</span>
      </p>
      {bytes > 0 && (
        <>
          <div className="stor-bar" role="img" aria-label={description}>
            {parts.map(({ key, bytes: value }) => value > 0 && <span key={key} className={`stor-${key}`} style={{ width: `${value / whole * 100}%` }} />)}
          </div>
          <ul className="stor-legend">
            {parts.map(({ key, label, bytes: value }) => (
              <li key={key}><i aria-hidden="true" className={`stor-${key}`} />{label}<b>{formatBytes(value)}</b></li>
            ))}
          </ul>
        </>
      )}
      {near && <div className="mcp-warn" role="status"><IconAlert /><span>{bytes >= limit!
        ? t("O espaço acabou. Novos anexos não são enviados. Os que já existem continuam aqui.")
        : t("Restam {0}. Quando acabar, novos anexos não são enviados. Os que já existem continuam aqui.", [formatBytes(limit! - bytes)])}</span></div>}
      {measuring > 0 && <p className="hint" role="status">{t("Ainda medindo {0}. Os totais mudam em alguns minutos.", [attachmentsLabel(t, measuring)])}</p>}
    </div>
  );
}

function AttachmentList({ items, id }: { items: StoredAttachment[]; id?: string }) {
  const t = useT();
  return (
    <ul id={id} className="stor-list">
      {items.map((item) => (
        <li key={item.id}>
          <span className="stor-name">{item.name}</span>
          <span className="hint">{item.completedAt ? t("{0} (concluída)", [item.taskTitle]) : item.taskTitle}</span>
          <span className="stor-size">{formatBytes(item.size)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Prévia do que sai, por prazo, antes de remover. A remoção leva o que estiver no prazo quando confirmada. */
function RemovalDialog({ open, onClose, retentionDays, onDone }: {
  open: boolean; onClose: () => void; retentionDays: AttachmentRetentionDays | null; onDone: () => void;
}) {
  const t = useT();
  const app = useApp();
  const toast = useToast();
  const [days, setDays] = useState<AttachmentRetentionDays>(retentionDays ?? 90);
  const [preview, setPreview] = useState<AttachmentRemovalPreview>();
  const [error, setError] = useState<unknown>();
  const [daily, setDaily] = useState(false);
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  const cancel = useRef<HTMLButtonElement>(null);

  const load = useCallback(async (period: AttachmentRetentionDays) => {
    const request = ++sequence.current;
    setError(undefined);
    try {
      const next = await api.storage.previewRemoval(period);
      if (request === sequence.current) setPreview(next);
    } catch (reason) {
      if (request === sequence.current) setError(reason);
    }
  }, []);
  useEffect(() => {
    if (!open) return;
    setDays(retentionDays ?? 90);
    setDaily(false);
    setPreview(undefined);
    return () => { sequence.current++; };
  }, [open, retentionDays]);
  useEffect(() => { if (open) void load(days); }, [open, days, load]);

  const current = preview?.olderThanDays === days ? preview : undefined;
  const remove = async () => {
    if (!current?.count) return;
    setBusy(true);
    try {
      const removed = await app.run(() => api.storage.remove(days), { revalidate: refreshProjects });
      if (!removed) return;
      if (daily && retentionDays !== days) await app.run(() => api.storage.setRetention(days));
      toast(removed.count ? t("{0} removidos, {1} liberados", [attachmentsLabel(t, removed.count), formatBytes(removed.bytes)])
        : t("Nada mais estava no prazo."));
      onDone();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={() => { if (!busy) onClose(); }} title={t("Liberar espaço")} width={520} initialFocus={cancel}
      footer={<>
        <button ref={cancel} type="button" className="btn ghost" disabled={busy} onClick={onClose}>{t("Cancelar")}</button>
        <button type="button" className="btn danger" disabled={busy || !current?.count} onClick={() => void remove()}>
          {current?.count ? t("Remover {0}", [attachmentsLabel(t, current.count)]) : t("Remover")}
        </button>
      </>}>
      <div className="dialog-b stor-review">
        <p className="hint">{t("Remove os anexos de tarefas concluídas antes do prazo. As tarefas, os comentários e o histórico ficam.")}</p>
        <fieldset className="stor-periods">
          <legend>{t("Concluídas há mais de")}</legend>
          <div className="stor-chips">
            {ATTACHMENT_RETENTION_DAYS.map((value) => (
              <button key={value} type="button" className={`stor-chip${value === days ? " on" : ""}`} aria-pressed={value === days}
                disabled={busy} onClick={() => setDays(value)}>{periodLabel(t, value)}</button>
            ))}
          </div>
        </fieldset>
        {error ? <ReadFallback error={error} loading={false} onRetry={() => void load(days)} /> : (
          <div className="stor-result" aria-busy={!current || undefined}>
            <p className="stor-total" role="status">
              <strong>{current ? formatBytes(current.bytes) : "…"}</strong>
              <span className="hint">{!current ? t("Calculando…") : current.count
                ? t("{0} de {1}. Não dá para desfazer.", [attachmentsLabel(t, current.count), tasksLabel(t, current.taskCount)])
                : t("Nenhum anexo neste prazo.")}</span>
            </p>
            {current && current.largest.length > 0 && <AttachmentList items={current.largest} />}
            {current && current.count > current.largest.length
              && <p className="hint">{t("e mais {0}", [attachmentsLabel(t, current.count - current.largest.length)])}</p>}
          </div>
        )}
        {retentionDays !== days && (
          <label className="stor-daily">
            <input type="checkbox" checked={daily} disabled={busy} onChange={(event) => setDaily(event.target.checked)} />
            <span>{t("Fazer isso uma vez por dia (Remover sozinho)")}</span>
          </label>
        )}
      </div>
    </Dialog>
  );
}
