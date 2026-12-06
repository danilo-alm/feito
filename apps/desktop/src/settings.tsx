import { useT } from "@feito/ui/components/language";
import { useSyncExternalStore } from "react";
import { useApp } from "@feito/ui/components/app";
import { IconMonitor } from "@feito/ui/components/icons";
import { DataSettings } from "@feito/ui/components/data-settings";
import { SettingsScreen } from "@feito/ui/components/settings";
import { version } from "../src-tauri/tauri.conf.json";
import { desktop, openSupportPage } from "./data/native";
import { McpSettings } from "./mcp/settings";
import { useRoute } from "./platform/navigation";
import { serverName } from "./space-storage";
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
    <SettingsScreen route={route} crumb={t("Espaços e preferências")} hint={t("Espaços, preferências e seus dados.")} version={version}
      openSupportPage={openSupportPage}
      data={<DataSettings importsAvailable={importsAvailable} paused={paused} attachments={status.active === "local"} />} mcp={<McpSettings />}
      account={{
        id: "espacos", label: t("Espaços de trabalho"), icon: <IconMonitor />,
        hint: status.active === "server" && status.server ? serverName(status.server.origin) : t("Espaço local"),
        content: <SpaceManager status={status} confirm={app.confirm} />,
      }} />
  );
}
