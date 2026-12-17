"use client";

import { DEFAULT_LOCALE, translateMessage } from "@feito/ui/client/locale";
import { useT } from "@feito/ui/components/language";

import { useState } from "react";
import { useApp } from "@feito/ui/components/app";
import { IconGlobe, IconLock, IconMail, IconMonitor, IconRepeat, IconUpload } from "@feito/ui/components/icons";
import { DataSettings } from "@feito/ui/components/data-settings";
import { McpKeys } from "@feito/ui/components/mcp-keys";
import { StorageSettings } from "@feito/ui/components/storage-settings";
import { SettingsGroup, SettingsLinkRow, SettingsRow, SettingsScreen } from "@feito/ui/components/settings";
import { version } from "../../package.json";
import { useToast } from "@feito/ui/components/ui";
import { Link } from "@feito/ui/navigation";
import { persistBrowserData, useWorkspaceStatus, workspace } from "@/browser/client";
import { browserRouter, useBrowserRoute } from "@/browser/navigation";
import { OfflineStatus } from "./offline-status";
import { ConnectionRow } from "./connection-settings";
import { pendingLabel } from "@feito/ui/client/queue-labels";
import { AccountQueue, useDiscardRejected } from "./account-queue";
import { syncLabels } from "./sync-labels";
import { AccountPage } from "@feito/ui/components/account-pages";

export function BrowserSettings() {
  const t = useT();
  const route = useBrowserRoute();
  return (
    <SettingsScreen route={route} crumb={t("Preferências")} hint={t("Preferências deste app.")} version={version}
      mcp={<McpSettings />} />
  );
}

/** Página Conta, aberta pelo menu do nome: acesso, sincronização, este navegador e os dados do espaço. Sair fica no próprio menu. */
export function BrowserAccount() {
  const t = useT();
  const status = useWorkspaceStatus();
  const importsAvailable = status.space.kind === "local" || (status.sync !== "offline" && status.sync !== "login");
  return (
    <AccountPage title={t("Conta")} hint={t("Acesso, sincronização, este navegador e os dados do espaço.")}>
      <AccountSettings />
      <DataSettings importsAvailable={importsAvailable} />
      {status.space.kind !== "local" && <StorageSettings />}
      <OfflineStatus />
    </AccountPage>
  );
}

function McpSettings() {
  const t = useT();
  const local = useWorkspaceStatus().space.kind === "local";
  return (
    <SettingsGroup id="mcp" title="MCP"
      footer={t("Assistentes como o Claude podem consultar, criar, editar e concluir suas tarefas. O que eles consultam é enviado ao serviço de IA que você usa.")}>
      {local
        ? <div className="set-card"><SettingsLinkRow href="/sign-in?reauthenticate=1" icon={<IconMail />} label={t("Entrar em uma conta")}
            hint={t("O MCP usa as tarefas da conta. As deste espaço ficam só neste navegador.")} /></div>
        : <McpKeys origin={window.location.origin} />}
    </SettingsGroup>
  );
}

export function AccountSettings() {
  const t = useT();
  const app = useApp();
  const status = useWorkspaceStatus();
  const toast = useToast();
  const [queueOpen, setQueueOpen] = useState(false);
  const local = status.space.kind === "local";

  const localSpace = async () => {
    try {
      persistBrowserData();
      await workspace.openLocal(app.me.preferences.locale ?? DEFAULT_LOCALE);
      browserRouter.replace("/today");
    } catch {
      toast(t("Não foi possível abrir o espaço sem conta. Tente de novo."), { bad: true });
    }
  };

  const discard = useDiscardRejected();
  if (local) return (
    <SettingsGroup id="conta" title={t("Espaço neste navegador")}>
      <div className="set-card">
        <SettingsRow icon={<IconMonitor />} label={t("Espaço sem conta")} hint={t("As tarefas deste espaço ficam neste navegador.")} />
        <SettingsLinkRow href="/sign-in?reauthenticate=1" icon={<IconMail />} label={t("Entrar em uma conta")}
          hint={t("Abra uma cópia sincronizada da sua conta em um espaço separado.")} />
      </div>
    </SettingsGroup>
  );

  const host = window.location.host;
  const reconnect = status.sync === "login";
  return (
    <>
      <SettingsGroup id="conta" title={t("Servidor")}>
        <div className="set-card">
          <SettingsRow icon={<IconGlobe />} label={host}
            hint={<span role="status">{app.me.user.email} · {t(syncLabels[status.sync])}</span>}
            control={<span className="set-pill">{t("Em uso")}</span>}
            extra={(status.error || status.notice || status.blocked) && <div className="set-status">
              {status.error && <p className="field-error" role="alert">{t(status.error)}</p>}
              {status.notice && <p className="hint">{translateMessage(status.notice)}</p>}
              {status.blocked && <button type="button" className="btn ghost danger"
                onClick={() => void discard(status.blocked!)}>{t("Descartar alteração rejeitada")}</button>}
            </div>} />
        </div>
        <div className="set-card">
          <SettingsRow icon={<IconRepeat />} label={t("Sincronizar")} hint={t("Acontece enquanto este espaço está aberto.")}
            control={reconnect
              ? <Link className="btn" href="/sign-in?reauthenticate=1&next=%2Faccount">{t("Entrar novamente")}</Link>
              : <button type="button" className="btn ghost" aria-label={t("Sincronizar agora")} disabled={status.sync === "syncing"}
                onClick={() => void workspace.sync({ force: true })}>{t("Agora")}</button>} />
          <SettingsLinkRow onClick={() => setQueueOpen(true)} icon={<IconUpload />} label={t("Alterações pendentes")}
            hint={<span role="status">{status.pending ? pendingLabel(status.pending) : t("Nenhuma alteração pendente.")}</span>} />
          <ConnectionRow email={app.me.user.email} />
          {status.sync === "offline" || reconnect
            ? <SettingsRow icon={<IconLock />} label={t("Trocar senha")} hint={t("Conecte-se à conta para trocar a senha.")} />
            : <SettingsLinkRow href="/change-password" icon={<IconLock />} label={t("Trocar senha")}
              hint={t("Quem administra esta instalação pode ajudar a recuperar o acesso.")} />}
        </div>
        <AccountQueue open={queueOpen} onClose={() => setQueueOpen(false)} />
      </SettingsGroup>
      <SettingsGroup id="navegador" title={t("Este navegador")}>
        <div className="set-card">
          <SettingsLinkRow onClick={() => void localSpace()} icon={<IconMonitor />} label={t("Abrir espaço sem conta")}
            hint={t("A cópia e a fila desta conta ficam guardadas neste navegador.")} />
        </div>
      </SettingsGroup>
    </>
  );
}
