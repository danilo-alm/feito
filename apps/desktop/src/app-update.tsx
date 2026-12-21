import { useT } from "@feito/ui/components/language";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { formatBytes } from "@feito/ui/client/attachments";
import { IconChevronRight, IconDownload } from "@feito/ui/components/icons";
import { SettingsGroup, SettingsRow } from "@feito/ui/components/settings";
import { Dialog } from "@feito/ui/components/ui";
import { UpdateNoticeButton, useUpdateDismissed, useUpdateLater } from "@feito/ui/components/update-notice";
import { parseVersion, versionChange } from "@feito/core/domain/version";
import { version } from "../src-tauri/tauri.conf.json";
import { downloadPercent, serverFirst, updateCheckInterval, type AppUpdateState } from "./data/app-update";
import { appUpdate, desktop } from "./data/native";
import { serverName } from "./space-storage";

const useAppUpdate = () => useSyncExternalStore(appUpdate.subscribe, appUpdate.getState);

/** Verifica logo depois da abertura, a cada hora e ao voltar para a janela depois do intervalo. */
export function AppUpdateWatcher() {
  useEffect(() => {
    const check = () => { if (appUpdate.due()) void appUpdate.check(); };
    const first = window.setTimeout(check, 5_000);
    const timer = window.setInterval(check, updateCheckInterval);
    window.addEventListener("focus", check);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, []);
  return null;
}

function useBlockingServer(available: string | null) {
  const status = useSyncExternalStore(desktop.subscribe, desktop.getStatus);
  return { status, blocked: available ? serverFirst(available, status) : undefined };
}

/** Barra do download. Sem porcentagem, ela só mostra que o trabalho continua. */
function UpdateProgress({ percent, failed }: { percent: number | null; failed?: boolean }) {
  const t = useT();
  return <span className={`update-progress${percent === null ? " unknown" : ""}${failed ? " failed" : ""}`} role="progressbar"
    aria-label={t("Progresso da atualização")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}>
    <i style={percent === null ? undefined : { transform: `scaleX(${percent / 100})` }} />
  </span>;
}

function DownloadFigures({ update, failed }: { update: AppUpdateState; failed?: boolean }) {
  const t = useT();
  const percent = downloadPercent(update);
  const received = formatBytes(update.received);
  return <div className="update-figures">
    {percent !== null && <strong>{failed ? t("Parou em {0}", [`${percent}%`]) : `${percent}%`}</strong>}
    <span>{update.total ? t("{0} de {1}", [received, formatBytes(update.total)]) : received}</span>
  </div>;
}

function UpdateOffer({ available }: { available: string }) {
  const t = useT();
  const { status, blocked } = useBlockingServer(available);
  const change = versionChange(version, available);
  const target = parseVersion(available);
  const line = target ? `${target.major}.${target.minor}` : "";
  const server = status.active === "server" && status.server ? { name: serverName(status.server.origin), version: status.version?.server } : undefined;
  return <>
    <div className="update-versions">
      <p><span>{t("Versão atual")}</span><strong>{version}</strong></p>
      <IconChevronRight />
      <p className="new"><span>{t("Nova versão")}</span><strong>{available}</strong></p>
    </div>
    {server && <p className="hint">{t("Servidor {0}", [server.name])}: {server.version ?? t("Versão desconhecida")}</p>}
    {change === "patch" && <p>{t("Só correções. Um servidor Feito próprio na versão {0} continua compatível sem atualizar.", [line])}</p>}
    {change === "minor" && <p>{t("Traz recursos novos. Se você sincroniza com um servidor Feito próprio, ele precisa estar na versão {0} ou mais recente.", [line])}</p>}
    {change === "major" && <p>{t("Muda a versão principal: app e servidor só sincronizam na mesma versão principal. Se você usa um servidor Feito próprio, atualize-o para a {0} ou mais recente.", [line])}</p>}
    {blocked
      ? <p role="status">{t("Atualize o Feito no servidor {0} para a versão {1} ou mais recente antes de atualizar este app.", [serverName(blocked.origin), blocked.minimum])}</p>
      : <p className="hint">{t("O Feito será reiniciado no fim. O que você já fez continua salvo neste computador.")}</p>}
  </>;
}

/** O mesmo diálogo acompanha a oferta, o download, a instalação e a falha. */
function UpdateDialog({ onLater }: { onLater: (version: string) => void }) {
  const t = useT();
  const update = useAppUpdate();
  const { available, phase, error } = update;
  const { blocked } = useBlockingServer(available);
  const panel = useRef<HTMLDivElement>(null);
  const open = update.dialog !== null && available !== null;
  const installing = phase === "installing";
  // A instalação não tem botões: o foco fica no diálogo em vez de se perder na página.
  useEffect(() => { if (open && installing) panel.current?.focus(); }, [open, installing]);

  const title = error ? t("Não foi possível atualizar")
    : phase === "downloading" ? t("Baixando o Feito {0}", [available ?? ""])
    : installing ? t("Instalando o Feito {0}", [available ?? ""])
    : t("Atualizar o Feito");
  const close = appUpdate.closeDialog;

  const footer = error ? <>
    <button type="button" className="btn ghost" onClick={close}>{t("Fechar")}</button>
    <button type="button" className="btn primary" disabled={!!blocked} onClick={() => void (error === "install" ? appUpdate.install() : appUpdate.start())}>{t("Tentar de novo")}</button>
  </> : phase === "downloading" ? <>
    <button type="button" className="btn ghost" onClick={appUpdate.cancel}>{t("Cancelar")}</button>
    <button type="button" className="btn" onClick={close}>{t("Continuar usando")}</button>
  </> : installing ? undefined : <>
    <button type="button" className="btn ghost" onClick={() => {
      close();
      if (available && phase === "idle") onLater(available);
    }}>{t("Agora não")}</button>
    <button type="button" className="btn primary" disabled={!!blocked} onClick={() => void (phase === "ready" ? appUpdate.install() : appUpdate.start())}>
      {phase === "ready" ? t("Reiniciar para atualizar") : t("Atualizar e reiniciar")}
    </button>
  </>;

  return <Dialog open={open} onClose={close} title={title} width={460} footer={footer} hideHeader={installing} panelRef={panel}>
    {installing && <div className="dialog-h update-installing"><h2>{title}</h2></div>}
    <div className="dialog-b">
      {error ? <>
        {error === "download" && update.received > 0 && <>
          {update.total && <UpdateProgress percent={downloadPercent(update)} failed />}
          <DownloadFigures update={update} failed />
        </>}
        <p role="alert">{error === "download"
          ? t("O download foi interrompido. Confira a conexão e tente de novo: ele recomeça do início.")
          : t("A instalação não terminou. Tente de novo.")}</p>
        <p className="hint">{t("Nada mudou: você continua na versão {0}.", [version])}</p>
      </> : phase === "downloading" ? <>
        <UpdateProgress percent={downloadPercent(update)} />
        <DownloadFigures update={update} />
        <p className="hint">{t("Quando terminar, o Feito reinicia sozinho. Se você continuar usando o app, ele espera e avisa quando estiver pronto.")}</p>
      </> : installing ? <>
        <UpdateProgress percent={null} />
        <div role="status">
          <strong>{t("Instalando…")}</strong>
          <p className="hint">{t("O Feito vai fechar e abrir de novo sozinho.")}</p>
        </div>
      </> : available && <UpdateOffer available={available} />}
    </div>
  </Dialog>;
}

export function AppUpdateNotice() {
  const t = useT();
  const update = useAppUpdate();
  const { available, phase, error } = update;
  const { blocked } = useBlockingServer(available);
  const dismissed = useUpdateDismissed(available);
  const [tip, later] = useUpdateLater([t("Ajustes"), t("Geral"), t("Atualizações")].join(" › "));
  const active = phase !== "idle" || error !== null;
  const progress = phase === "downloading" ? { percent: downloadPercent(update) } : undefined;
  const ready = phase === "ready" || phase === "installing";
  return <>
    {available && (active || !dismissed) && <UpdateNoticeButton progress={progress} ready={ready} failed={error === "download"}
      onClick={() => { if (ready && !blocked) void appUpdate.install(); else appUpdate.openDialog("notice"); }} />}
    <span className="sr-only" role="status">{phase === "ready" && !error ? t("A versão {0} já foi baixada. Reinicie para atualizar.", [available ?? ""]) : ""}</span>
    <UpdateDialog onLater={(next) => later(next, update.dialog === "notice")} />
    {tip}
  </>;
}

export function AppUpdateSettings() {
  const t = useT();
  const update = useAppUpdate();
  const { available, checking, failed, checkedAt, phase } = update;
  const { blocked } = useBlockingServer(available);
  const percent = downloadPercent(update);
  const openDialog = () => appUpdate.openDialog("settings");
  const hint = checking ? t("Verificando…")
    : phase === "downloading" ? percent === null ? t("Baixando a atualização") : t("Baixando a atualização: {0}", [`${percent}%`])
    : phase !== "idle" ? t("A versão {0} já foi baixada. Reinicie para atualizar.", [available ?? ""])
    : available ? t("Versão {0} disponível.", [available])
    : failed ? t("Não foi possível verificar. Confira a conexão e tente de novo.")
    : checkedAt !== undefined ? t("Este app está atualizado.")
    : t("Versão {0}.", [version]);
  return <SettingsGroup id="atualizacoes" title={t("Atualizações")}>
    <div className="set-card">
      {/* O progresso muda várias vezes por segundo: fora do download, a dica é anunciada. */}
      <SettingsRow icon={<IconDownload />} label={t("Versão do app")} hint={<span role={phase === "downloading" ? undefined : "status"}>{hint}</span>}
        control={phase === "downloading"
          ? <button type="button" className="btn" onClick={openDialog}>{t("Ver progresso")}</button>
          : phase !== "idle"
          ? <button type="button" className="btn" onClick={() => { if (blocked) openDialog(); else void appUpdate.install(); }}>{t("Reiniciar para atualizar")}</button>
          : available
          ? <button type="button" className="btn" onClick={openDialog}>{t("Atualizar")}</button>
          : <button type="button" className="btn" disabled={checking} onClick={() => void appUpdate.check()}>{t("Verificar atualização")}</button>} />
    </div>
  </SettingsGroup>;
}
