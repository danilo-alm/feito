import { ListSkeleton } from "@feito/ui/components/skeleton";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatBytes } from "@feito/ui/client/attachments";
import { translateMessage } from "@feito/ui/client/locale";
import { useT } from "@feito/ui/components/language";
import { IconChevronLeft, IconChevronRight } from "@feito/ui/components/icons";
import { Dialog } from "@feito/ui/components/ui";
import { useApp } from "@feito/ui/components/app";
import { desktop, saveLocalBackup } from "./data/native";
import type { DesktopStatus } from "./data/desktop";
import { pendingLabel } from "@feito/ui/components/sync-queue";
import { SpaceQueue } from "./space-queue";
import { serverName, type Confirm, type Usage } from "./space-storage";

type Server = DesktopStatus["servers"][number];
type Perform = (action: () => Promise<unknown>) => void;

function Row({ label, labelFor, hint, children }: { label: ReactNode; labelFor?: string; hint: ReactNode; children?: ReactNode }) {
  return (
    <div className="set-row space-setting">
      <span className="set-text">
        {labelFor ? <label className="set-label" htmlFor={labelFor}>{label}</label> : <span className="set-label">{label}</span>}
        <span className="hint">{hint}</span>
      </span>
      {children && <span className="set-control">{children}</span>}
    </div>
  );
}

function ActionRow({ label, hint, danger, chevron, disabled, onClick }: {
  label: string; hint: string; danger?: boolean; chevron?: boolean; disabled: boolean; onClick: () => void;
}) {
  return (
    <button type="button" className="set-row set-link" aria-disabled={disabled} onClick={() => { if (!disabled) onClick(); }}>
      <span className="set-text">
        <span className={`set-label${danger ? " tone-danger" : ""}`}>{label}</span>
        <span className="hint">{hint}</span>
      </span>
      {chevron && <IconChevronRight className="set-chev" />}
    </button>
  );
}

function Page({ title, line, active, busy, onBack, onOpen, children }: {
  title: string; line: ReactNode; active: boolean; busy: boolean; onBack: () => void; onOpen: () => void; children: ReactNode;
}) {
  const t = useT();
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { back.current?.focus(); }, []);
  return (
    <section className="space-page" aria-labelledby="space-title">
      <button ref={back} type="button" className="btn ghost space-back" onClick={onBack}><IconChevronLeft />{t("Espaços de trabalho")}</button>
      <div className="space-head">
        <div>
          <h2 id="space-title">{title}</h2>
          <p className="hint" role="status">{line}</p>
        </div>
        {active ? <span className="set-pill">{t("Em uso")}</span>
          : <button type="button" className="btn primary" disabled={busy} onClick={onOpen}>{t("Abrir espaço")}</button>}
      </div>
      {children}
    </section>
  );
}

export function LocalSpace({ active, usage, busy, onBack, onOpen, onDelete }: {
  active: boolean; usage?: Usage; busy: boolean; onBack: () => void; onOpen: () => void; onDelete: () => void;
}) {
  const t = useT();
  const app = useApp();
  const [exporting, setExporting] = useState(false);
  const exportBackup = async () => {
    setExporting(true);
    await app.run(saveLocalBackup, { success: (saved) => saved ? t("“{0}” salvo em Downloads", [saved]) : "" });
    setExporting(false);
  };
  return (
    <Page title={t("Espaço local")} line={t("Só neste computador")} active={active} busy={busy} onBack={onBack} onOpen={onOpen}>
      {usage && (
        <div className="set-card">
          <Row label={t("Anexos")} hint={t("São os originais, cifrados neste computador. Só saem quando você exclui.")}>{formatBytes(usage.local)}</Row>
        </div>
      )}
      <div className="set-card">
        <ActionRow label={exporting ? t("Exportando…") : t("Exportar backup")} disabled={busy || exporting} onClick={() => void exportBackup()}
          hint={t("As tarefas em JSON e, quando há anexos, um ZIP com tudo. Guarde em local privado.")} />
      </div>
      <div className="set-card">
        <ActionRow danger label={t("Excluir espaço local…")} hint={t("Apaga para sempre as tarefas e os anexos. Os servidores não mudam.")}
          disabled={busy} onClick={onDelete} />
      </div>
    </Page>
  );
}

export function ServerSpace({ server, status, summary, issue, usage, busy, perform, confirm, onBack, onEdit }: {
  server: Server; status: DesktopStatus; summary: string; confirm?: Confirm; issue?: ReactNode; usage?: Usage; busy: boolean; perform: Perform;
  onBack: () => void; onEdit: () => void;
}) {
  const t = useT();
  const [removing, setRemoving] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const { origin } = server;
  const active = status.active === "server" && status.server?.origin === origin;
  const copies = usage?.servers.get(origin);
  const syncing = !server.syncPaused;
  return (
    <Page title={serverName(origin)} line={`${server.email} · ${summary}`} active={active} busy={busy}
      onBack={onBack} onOpen={() => perform(() => desktop.openServer(origin))}>
      {issue}
      <div className="set-card">
        <Row label={t("Sincronizar")} labelFor="space-sync" hint={server.syncPaused ? t("Pausado. As mudanças ficam na fila deste computador.")
          : t("Acontece enquanto este espaço está aberto.")}>
          {active && syncing && status.sync !== "login" && (
            <button type="button" className="btn ghost" aria-label={t("Sincronizar agora")} disabled={busy || status.sync === "syncing"}
              onClick={() => perform(desktop.sync)}>{t("Agora")}</button>
          )}
          <button id="space-sync" type="button" role="switch" aria-checked={syncing} className={`switch${syncing ? " on" : ""}`}
            onClick={() => { if (!busy) perform(() => desktop.setSyncPaused(origin, syncing)); }} />
        </Row>
        <ActionRow chevron label={t("Alterações pendentes")} hint={server.pending ? pendingLabel(server.pending) : t("Nenhuma alteração pendente.")}
          disabled={false} onClick={() => setQueueOpen(true)} />
        <ActionRow chevron label={t("Conexão")} hint={t("Endereço, e-mail e senha")} disabled={busy} onClick={onEdit} />
      </div>
      {copies && (
        <div className="set-card">
          <Row label={t("Guardar cópias dos anexos")} labelFor="space-copies" hint={t("Só desta conta. Outras contas não têm acesso a elas.")}>
            <button id="space-copies" type="button" role="switch" aria-checked={copies.keep} className={`switch${copies.keep ? " on" : ""}`}
              onClick={() => { if (!busy) perform(() => desktop.attachments.setKeep(origin, !copies.keep)); }} />
          </Row>
          <Row label={t("{0} em uso", [formatBytes(copies.bytes)])} hint={copies.pending === 0 ? t("Os arquivos continuam no servidor.")
            : copies.pending === 1 ? t("1 anexo ainda não foi enviado e fica aqui.") : t("{0} anexos ainda não foram enviados e ficam aqui.", [copies.pending])}>
            <button type="button" className="btn" disabled={busy || !copies.bytes} onClick={() => perform(() => desktop.attachments.clear(origin))}>{t("Limpar cópias")}</button>
          </Row>
        </div>
      )}
      <div className="set-card">
        {active && status.sync !== "login" && (
          <ActionRow label={t("Sair da conta")} hint={t("Para de sincronizar. As tarefas e as cópias continuam neste computador.")}
            disabled={busy} onClick={() => perform(desktop.signOut)} />
        )}
        <ActionRow danger label={t("Remover deste computador…")} hint={t("Apaga daqui as tarefas e as cópias desta conta. Nada muda no servidor.")}
          disabled={busy} onClick={() => setRemoving(true)} />
      </div>
      <SpaceQueue origin={origin} status={status} confirm={confirm} open={queueOpen} onClose={() => setQueueOpen(false)} />
      <RemoveServerDialog open={removing} server={server} active={active} bytes={copies?.bytes ?? 0}
        onClose={() => setRemoving(false)} onRemoved={onBack} />
    </Page>
  );
}

function RemoveServerDialog({ open, server, active, bytes, onClose, onRemoved }: {
  open: boolean; server: Server; active: boolean; bytes: number; onClose: () => void; onRemoved: () => void;
}) {
  const t = useT();
  const { origin } = server;
  const cancel = useRef<HTMLButtonElement>(null);
  const [left, setLeft] = useState<{ changes: number; uploads: number }>();
  const [busy, setBusy] = useState<"sending" | "removing">();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    setLeft(undefined);
    setError(undefined);
    let current = true;
    desktop.unsentItems(origin).then((value) => { if (current) setLeft(value); },
      () => { if (current) setError(t("Não foi possível abrir ou gravar os dados neste computador.")); });
    return () => { current = false; };
  }, [open, origin, attempt]);

  const run = async (kind: "sending" | "removing", action: () => Promise<void>) => {
    setBusy(kind);
    setError(undefined);
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("Não foi possível concluir a ação."));
    } finally {
      setBusy(undefined);
    }
  };
  const send = () => void run("sending", async () => {
    const next = await desktop.sendUnsent(origin);
    setLeft(next);
    if (next.changes || next.uploads) setError(t("Não foi possível enviar tudo. Confira a conexão e entre de novo, se for preciso."));
  });
  const remove = () => void run("removing", async () => {
    await desktop.removeServer(origin);
    onRemoved();
  });

  const unsent = !!left && (left.changes > 0 || left.uploads > 0);
  const changes = left?.changes === 1 ? t("1 mudança") : t("{0} mudanças", [left?.changes ?? 0]);
  const uploads = left?.uploads === 1 ? t("1 anexo") : t("{0} anexos", [left?.uploads ?? 0]);
  const waiting = [left?.changes && changes, left?.uploads && uploads].filter(Boolean).join(" + ");
  return (
    <Dialog open={open} onClose={() => { if (!busy) onClose(); }} title={t("Remover {0}?", [serverName(origin)])} width={440} initialFocus={cancel}
      footer={<>
        <button ref={cancel} type="button" className="btn ghost" disabled={!!busy} onClick={onClose}>{t("Cancelar")}</button>
        {unsent && <button type="button" className="btn" disabled={!!busy} onClick={send}>
          {busy === "sending" ? t("Enviando…") : active ? t("Enviar antes") : t("Abrir e enviar")}</button>}
        <button type="button" className="btn danger" disabled={!!busy || !left} onClick={remove}>{unsent ? t("Remover e perder") : t("Remover")}</button>
      </>}>
      <div className="dialog-b space-remove">
        <p>{t("As tarefas e {0} de anexos de {1} saem deste computador. No servidor, nada muda.", [formatBytes(bytes), server.email])}</p>
        {!left && !error && <ListSkeleton kind="text" rows={2} />}
        {!left && error && <button type="button" className="btn" onClick={() => setAttempt((value) => value + 1)}>{t("Tentar de novo")}</button>}
        {unsent && (
          <div className="space-unsent" role="alert">
            <strong>{t("Ainda não enviado: {0}", [waiting])}</strong>
            {t("Se você remover agora, isso se perde.")}
          </div>
        )}
        {error && <p className="field-error" role="alert">{translateMessage(error)}</p>}
      </div>
    </Dialog>
  );
}
