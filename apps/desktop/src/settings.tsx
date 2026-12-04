import { useT } from "@feito/ui/components/language";
import { useSyncExternalStore } from "react";
import { useApp } from "@feito/ui/components/app";
import { PageHeader } from "@feito/ui/components/chrome";
import { DataSettings } from "@feito/ui/components/data-settings";
import { AgendaSettings, AppearanceSettings, ArchivedSettings, SettingsTabs, SettingsVersion } from "@feito/ui/components/settings";
import { version } from "../src-tauri/tauri.conf.json";
import { desktop } from "./data/native";
import { McpSettings } from "./mcp/settings";
import { useRoute } from "./platform/navigation";
import { SpaceManager } from "./spaces";

/**
 * Mesmos grupos dos Ajustes do web, com os espaços de trabalho no lugar da conta.
 */
export function DesktopSettings() {
  const t = useT();
  const route = useRoute();
  const app = useApp();
  const status = useSyncExternalStore(desktop.subscribe, desktop.getStatus);

  const paused = status.active === "server" && status.server?.syncPaused === true;
  const importsAvailable = status.active === "local"
    || (!paused && status.sync !== "offline" && status.sync !== "login");

  return (
    <>
      <PageHeader crumb={t("Espaços e preferências")} mobileTitle={t("Ajustes")} back="/browse" />
      <div className="content">
        <div className="settings">
          <div className="page-h">
            <h1 className="title">{t("Ajustes")}</h1>
            <p className="hint">{t("Espaços, preferências e seus dados.")}</p>
          </div>
          <SettingsTabs route={route} tabs={[
            { id: "aparencia", label: t("Aparência"), content: <AppearanceSettings /> },
            { id: "fuso", label: t("Fuso horário"), content: <AgendaSettings /> },
            { id: "archived", label: t("Projetos arquivados"), content: <ArchivedSettings /> },
            { id: "dados", label: t("Dados"), content: <DataSettings importsAvailable={importsAvailable} paused={paused} attachments={status.active === "local"} /> },
            { id: "mcp", label: "MCP", content: <McpSettings /> },
            { id: "espacos", label: t("Espaços de trabalho"), content: <SpaceManager status={status} confirm={app.confirm} /> },
          ]} />
          <SettingsVersion version={version} />
        </div>
      </div>
    </>
  );
}
