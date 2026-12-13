import { useT } from "@feito/ui/components/language";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { IconDownload } from "@feito/ui/components/icons";
import { SettingsGroup, SettingsRow } from "@feito/ui/components/settings";
import { Dialog } from "@feito/ui/components/ui";
import { UpdateNoticeButton, useUpdateDismissed, useUpdateLater } from "@feito/ui/components/update-notice";
import { parseVersion, versionChange } from "@feito/core/domain/version";
import { version } from "../src-tauri/tauri.conf.json";
import { serverFirst, updateCheckInterval } from "./data/app-update";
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

const changeLabels = { patch: "Correção (patch)", minor: "Secundária (minor)", major: "Principal (major)" } as const;

function useUpdateDialog(onLater: (version: string) => void): [ReactNode, () => void] {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { available, installing, installFailed } = useAppUpdate();
  const status = useSyncExternalStore(desktop.subscribe, desktop.getStatus);
  const blocked = available ? serverFirst(available, status) : undefined;
  const change = available ? versionChange(version, available) : null;
  const target = available ? parseVersion(available) : null;
  const line = target && `${target.major}.${target.minor}`;
  const server = status.active === "server" && status.server ? { name: serverName(status.server.origin), version: status.version?.server } : undefined;
  const later = () => {
    setOpen(false);
    if (available) onLater(available);
  };
  const dialog = <Dialog open={open && !!available} onClose={() => { if (!installing) setOpen(false); }} title={t("Atualizar o Feito")} width={460}
    footer={<>
      <button type="button" className="btn ghost" disabled={installing} onClick={later}>{t("Agora não")}</button>
      <button type="button" className="btn primary" disabled={installing || !!blocked} onClick={() => void appUpdate.install()}>
        {installing ? t("Atualizando…") : t("Atualizar e reiniciar")}
      </button>
    </>}>
    <div className="dialog-b">
      <dl className="update-versions">
        <div><dt>{t("Versão atual")}</dt><dd>{version}</dd></div>
        <div><dt>{t("Nova versão")}</dt><dd>{available}</dd></div>
        {change && <div><dt>{t("Tipo de mudança")}</dt><dd>{t(changeLabels[change])}</dd></div>}
        {server && <div><dt>{t("Servidor {0}", [server.name])}</dt><dd>{server.version ?? t("Versão desconhecida")}</dd></div>}
      </dl>
      {change === "patch" && <p>{t("Só correções. Um servidor Feito próprio na versão {0} continua compatível sem atualizar.", [line ?? ""])}</p>}
      {change === "minor" && <p>{t("Traz recursos novos. Se você sincroniza com um servidor Feito próprio, ele precisa estar na versão {0} ou mais recente.", [line ?? ""])}</p>}
      {change === "major" && <p>{t("Muda a versão principal: app e servidor só sincronizam na mesma versão principal. Se você usa um servidor Feito próprio, atualize-o para a {0} ou mais recente.", [line ?? ""])}</p>}
      {blocked
        ? <p role="status">{t("Atualize o Feito no servidor {0} para a versão {1} ou mais recente antes de atualizar este app.", [serverName(blocked.origin), blocked.minimum])}</p>
        : <p className="hint">{t("O Feito será reiniciado. O que você já fez continua salvo neste computador.")}</p>}
      {installFailed && <p role="alert">{t("Não foi possível atualizar. Tente de novo.")}</p>}
    </div>
  </Dialog>;
  return [dialog, () => setOpen(true)];
}

export function AppUpdateNotice() {
  const t = useT();
  const { available } = useAppUpdate();
  const dismissed = useUpdateDismissed(available);
  const [tip, later] = useUpdateLater([t("Ajustes"), t("Geral"), t("Atualizações")].join(" › "));
  const [dialog, openDialog] = useUpdateDialog((next) => later(next, true));
  return <>
    {available && !dismissed && <UpdateNoticeButton onClick={openDialog} />}
    {dialog}
    {tip}
  </>;
}

export function AppUpdateSettings() {
  const t = useT();
  const { available, checking, failed, checkedAt } = useAppUpdate();
  const [, later] = useUpdateLater([t("Ajustes"), t("Geral"), t("Atualizações")].join(" › "));
  const [dialog, openDialog] = useUpdateDialog((next) => later(next, false));
  const hint = checking ? t("Verificando…")
    : available ? t("Versão {0} disponível.", [available])
    : failed ? t("Não foi possível verificar. Confira a conexão e tente de novo.")
    : checkedAt !== undefined ? t("Este app está atualizado.")
    : t("Versão {0}.", [version]);
  return <SettingsGroup id="atualizacoes" title={t("Atualizações")}>
    <div className="set-card">
      <SettingsRow icon={<IconDownload />} label={t("Versão do app")} hint={<span role="status">{hint}</span>}
        control={available
          ? <button type="button" className="btn" onClick={openDialog}>{t("Atualizar")}</button>
          : <button type="button" className="btn" disabled={checking} onClick={() => void appUpdate.check()}>{t("Verificar atualização")}</button>} />
    </div>
    {dialog}
  </SettingsGroup>;
}
