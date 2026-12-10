import { useT } from "@feito/ui/components/language";
import { useSyncExternalStore } from "react";
import { useApp } from "@feito/ui/components/app";
import { IconClock } from "@feito/ui/components/icons";
import { AccountPage } from "@feito/ui/components/account-pages";
import { DataSettings } from "@feito/ui/components/data-settings";
import { StorageSettings } from "@feito/ui/components/storage-settings";
import { SettingsGroup, SettingsRow, SettingsScreen } from "@feito/ui/components/settings";
import { setFocusTrayAlwaysVisible, useFocusTrayAlwaysVisible } from "@feito/ui/client/device-preferences";
import { version } from "../src-tauri/tauri.conf.json";
import { desktop, openSupportPage } from "./data/native";
import { McpSettings } from "./mcp/settings";
import { AppUpdateSettings } from "./app-update";
import { useRoute } from "./platform/navigation";
import { SpaceManager } from "./spaces";
import { focusTrayPlatform } from "./focus-tray";

function FocusTraySettings() {
  const t = useT();
  const alwaysVisible = useFocusTrayAlwaysVisible();
  const label = t("Sempre mostrar o Pomodoro na barra do sistema");
  return (
    <SettingsGroup id="barra-do-sistema" title={t("Barra do sistema")}>
      <div className="set-card">
        <SettingsRow icon={<IconClock />} label={label} labelFor="focus-tray-always-visible"
          hint={t("Mantém o contador visível mesmo sem uma sessão de foco ativa neste dispositivo.")}
          control={
            <button id="focus-tray-always-visible" type="button" role="switch" aria-checked={alwaysVisible}
              aria-label={label} className={`switch${alwaysVisible ? " on" : ""}`}
              onClick={() => setFocusTrayAlwaysVisible(!alwaysVisible)} />
          } />
      </div>
    </SettingsGroup>
  );
}

/** Mesmos grupos dos Ajustes do web. Os dados do espaço ficam na página Espaços de trabalho. */
export function DesktopSettings() {
  const t = useT();
  const route = useRoute();
  return (
    <SettingsScreen route={route} crumb={t("Preferências")} hint={t("Preferências deste app.")} version={version}
      openSupportPage={openSupportPage} mcp={<McpSettings />}
      general={<>{focusTrayPlatform && <FocusTraySettings />}<AppUpdateSettings /></>} />
  );
}

/** Página Espaços de trabalho, aberta pelo menu do nome: os espaços e os dados do espaço aberto. */
export function DesktopSpaces() {
  const t = useT();
  const app = useApp();
  const status = useSyncExternalStore(desktop.subscribe, desktop.getStatus);
  const paused = status.active === "server" && status.server?.syncPaused === true;
  const importsAvailable = status.active === "local"
    || (!paused && status.sync !== "offline" && status.sync !== "login");
  return (
    <AccountPage title={t("Espaços de trabalho")} hint={t("Cada espaço tem as suas tarefas. Troque quando quiser.")}>
      <SpaceManager status={status} confirm={app.confirm} />
      {status.active !== "none" && <DataSettings importsAvailable={importsAvailable} paused={paused} attachments={status.active === "local"} />}
      {status.active === "server" && <StorageSettings key={status.server?.origin} />}
    </AccountPage>
  );
}
