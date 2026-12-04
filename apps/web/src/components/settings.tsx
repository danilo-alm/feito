"use client";

import { translateMessage } from "@feito/ui/client/locale";
import { useT } from "@feito/ui/components/language";

import { useState } from "react";
import { useApp } from "@feito/ui/components/app";
import { IconClock, IconLock, IconLogout, IconMail, IconMonitor, IconRepeat, IconUpload } from "@feito/ui/components/icons";
import { DataSettings } from "@feito/ui/components/data-settings";
import { McpKeys } from "@feito/ui/components/mcp-keys";
import { AgendaSettings, AppearanceSettings, ArchivedSettings, SettingsGroup, SettingsLinkRow, SettingsRow, SettingsTabs, SettingsVersion } from "@feito/ui/components/settings";
import { version } from "../../package.json";
import { useToast } from "@feito/ui/components/ui";
import { PageHeader } from "@feito/ui/components/chrome";
import { Link } from "@feito/ui/navigation";
import { persistBrowserData, useBrowserStatus, workspace } from "@/browser/client";
import { browserRouter, useBrowserRoute } from "@/browser/navigation";
import { OfflineStatus } from "./offline-status";
import { ConnectionSettings } from "./connection-settings";
import { pendingLabel } from "@feito/ui/components/sync-queue";
import { AccountQueue, useDiscardRejected } from "./account-queue";
import { syncLabels, discardMessage } from "./sync-labels";

export function BrowserSettings() {
  const t = useT();
  const route = useBrowserRoute();
  const status = useBrowserStatus();
  const importsAvailable = status.space.kind === "local" || (status.sync !== "offline" && status.sync !== "login");
  return (
    <>
      <PageHeader crumb={t("Conta e preferências")} mobileTitle={t("Ajustes")} back="/browse" />
      <div className="content"><div className="settings">
        <div className="page-h">
          <h1 className="title">{t("Ajustes")}</h1>
          <p className="hint">{t("Conta, preferências e seus dados.")}</p>
        </div>
        <SettingsTabs route={route} tabs={[
          { id: "aparencia", label: t("Aparência"), content: <AppearanceSettings /> },
          { id: "fuso", label: t("Fuso horário"), content: <AgendaSettings /> },
          { id: "archived", label: t("Projetos arquivados"), content: <ArchivedSettings /> },
          { id: "dados", label: t("Dados"), content: <DataSettings importsAvailable={importsAvailable} /> },
          { id: "mcp", label: "MCP", content: <McpSettings /> },
          { id: "conta", label: t("Conta"), anchors: ["sync", "acesso-offline"], content: <><AccountSettings /><OfflineStatus /></> },
        ]} />
        <SettingsVersion version={version} />
      </div></div>
    </>
  );
}

function McpSettings() {
  const t = useT();
  const local = useBrowserStatus().space.kind === "local";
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
  const status = useBrowserStatus();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const local = status.space.kind === "local";
  const logout = async () => {
    setBusy(true);
    try {
      const { pending } = await workspace.logout(false, status.epoch);
      if (pending) {
        const confirmed = await app.confirm({
          title: t("Sair e descartar alterações?"), body: discardMessage(pending),
          confirmLabel: t("Sair e descartar"), danger: true,
        });
        if (!confirmed) return;
        await workspace.logout(true, status.epoch);
      }
      browserRouter.replace("/sign-in");
    } catch {
      toast(t("Não foi possível apagar os dados da conta neste navegador. Tente de novo."), { bad: true });
    } finally {
      setBusy(false);
    }
  };

  const localSpace = async () => {
    try {
      persistBrowserData();
      await workspace.openLocal(app.me.preferences.locale);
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

  return (
    <>
      <SettingsGroup id="conta" title={t("Conta")}>
        <div className="set-card">
          <SettingsRow icon={<IconMail />} label={t("E-mail de acesso")} hint={app.me.user.email} />
          {status.sync === "login" || status.sync === "offline"
            ? <SettingsRow icon={<IconLock />} label={t("Trocar senha")} hint={t("Conecte-se à conta para trocar a senha.")} />
            : <SettingsLinkRow href="/change-password" icon={<IconLock />} label={t("Trocar senha")}
              hint={t("Quem administra esta instalação pode ajudar a recuperar o acesso.")} />}
          <SettingsLinkRow onClick={() => void localSpace()} icon={<IconMonitor />} label={t("Abrir espaço sem conta")}
            hint={t("A cópia e a fila desta conta ficam guardadas neste navegador.")} />
          <SettingsRow icon={<IconLogout />} label={t("Sessão")} hint={t("Apaga a cópia desta conta de todas as abas neste navegador.")}
            control={<button type="button" className="icon-btn" aria-label={t("Sair")} data-tooltip={t("Encerrar sessão")}
              disabled={busy} onClick={() => void logout()}><IconLogout /></button>} />
        </div>
      </SettingsGroup>
      <SettingsGroup id="sync" title={t("Sincronização")}>
        <div className="set-card">
          <SettingsRow icon={<IconClock />} label={<span role="status">{t(syncLabels[status.sync])}</span>}
            control={<><ConnectionSettings email={app.me.user.email} />{status.sync === "login"
              ? <Link className="btn" href="/sign-in?reauthenticate=1&next=%2Fsettings">{t("Entrar novamente")}</Link>
              : <button type="button" className="icon-btn" aria-label={t("Sincronizar agora")} data-tooltip={t("Sincronizar agora")} disabled={status.sync === "syncing"}
                onClick={() => void workspace.sync({ force: true })}><IconRepeat /></button>}</>}
            extra={(status.error || status.notice || status.blocked) && <div className="set-status">
              {status.error && <p className="field-error" role="alert">{status.error && t(status.error)}</p>}
              {status.notice && <p className="hint">{status.notice && translateMessage(status.notice)}</p>}
              {status.blocked && <button type="button" className="btn ghost danger"
                onClick={() => void discard(status.blocked!)}>{t("Descartar alteração rejeitada")}</button>}
            </div>} />
          <SettingsLinkRow onClick={() => setQueueOpen(true)} icon={<IconUpload />} label={t("Alterações pendentes")}
            hint={<span role="status">{status.pending ? pendingLabel(status.pending) : t("Nenhuma alteração pendente.")}</span>} />
        </div>
        <AccountQueue open={queueOpen} onClose={() => setQueueOpen(false)} />
      </SettingsGroup>
    </>
  );
}
