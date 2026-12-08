import { ListSkeleton } from "@feito/ui/components/skeleton";
import { ReadFallback, SegmentedControl } from "@feito/ui/components/ui";
import { useState, useSyncExternalStore } from "react";
import { api, ApiFailure } from "@feito/ui/client/api";
import { useQuery, invalidate } from "@feito/ui/client/store";
import { IconGlobe, IconLink, IconList, IconMonitor } from "@feito/ui/components/icons";
import { useT } from "@feito/ui/components/language";
import { CopyBlock, McpKeys, mcpErrorMessage, mcpKeysQuery } from "@feito/ui/components/mcp-keys";
import { SettingsGroup, SettingsRow } from "@feito/ui/components/settings";
import { desktop } from "../data/native";
import { mcp, setMcpEnabled, type McpClient, type McpClients, type McpClientState } from "./native";

const host = (origin: string) => origin.replace("https://", "");

/** A chave criada para o cliente só continua existindo se ele ficou conectado. */
async function connectToServer(client: McpClient, name: string, origin: string) {
  const { id, secret } = await api.mcpKeys.create(name);
  try {
    await mcp.setClient(client, { kind: "server", origin, key: secret });
  } catch (error) {
    await api.mcpKeys.revoke(id).catch(() => undefined);
    throw error;
  }
}

/** Conecta o assistente só quando o usuário pede, porque a configuração pertence a outro app. */
function ClientRow({ client, name, state, server, hints, onChange }: {
  client: McpClient; name: string; state: McpClientState; server?: string;
  hints: { disconnected: string; connected: string }; onChange: () => Promise<void>;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const connected = server ? state.state === "server" && state.origin === server : state.state === "app";
  const change = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (connected) await mcp.setClient(client, null);
      else if (server) await connectToServer(client, name, server);
      else await mcp.setClient(client, { kind: "app" });
    } catch (failure) {
      setError(failure instanceof ApiFailure ? mcpErrorMessage(failure) : t(String(failure)));
    }
    await onChange();
    setBusy(false);
  };
  const hint = connected ? hints.connected
    : state.state === "missing" ? t("Não encontrado neste computador.")
    : state.state === "app" ? t("Conectado a este computador. Conectar aqui troca para o servidor.")
    : state.state === "server" ? t("Conectado ao servidor {0}. Conectar aqui substitui essa conexão.", [host(state.origin)])
    : hints.disconnected;
  return (
    <SettingsRow icon={<IconMonitor />} label={name} hint={<span role="status">{hint}</span>}
      control={state.state !== "missing" && (
        <button type="button" className="btn" disabled={busy} onClick={() => void change()}
          aria-label={connected ? t("Desconectar {0}", [name]) : t("Conectar {0}", [name])}>
          {busy ? t("Aguarde…") : connected ? t("Desconectar") : t("Conectar")}
        </button>
      )}
      extra={error && <p className="field-error" role="alert">{error}</p>} />
  );
}

function ClientRows({ clients, server, onChange }: { clients: McpClients; server?: string; onChange: () => Promise<void> }) {
  const t = useT();
  return (
    <>
      <ClientRow client="claude-desktop" name="Claude Desktop" state={clients.claudeDesktop} server={server} onChange={onChange} hints={{
        disconnected: t("Reinicie o Claude depois de conectar."),
        connected: t("Conectado. Se o Claude já estava aberto, reinicie-o."),
      }} />
      <ClientRow client="claude-code" name="Claude Code" state={clients.claudeCode} server={server} onChange={onChange} hints={{
        disconnected: t("Vale para as próximas sessões."),
        connected: t("Conectado. Vale para as próximas sessões."),
      }} />
      <ClientRow client="codex" name="Codex" state={clients.codex} server={server} onChange={onChange} hints={{
        disconnected: t("O app e o terminal do Codex usam a mesma configuração."),
        connected: t("Conectado. Reinicie o app do Codex ou abra uma nova sessão no terminal."),
      }} />
    </>
  );
}

function ManualRow({ command }: { command: string }) {
  const t = useT();
  const label = t("Outros assistentes");
  return (
    <SettingsRow icon={<IconList />} label={label} hint={t("Adicione à configuração de servidores MCP do assistente.")}
      extra={<CopyBlock label={label} text={JSON.stringify({ mcpServers: { feito: { command, args: ["--mcp"] } } }, null, 2)} />} />
  );
}

type Mode = "app" | "server";

export function McpSettings() {
  const t = useT();
  const { enabled, error } = useSyncExternalStore(mcp.subscribe, mcp.getState);
  const status = useSyncExternalStore(desktop.subscribe, desktop.getStatus);
  const server = status.active === "server" ? status.server?.origin : undefined;
  const clientsQuery = useQuery<McpClients>("desktop:mcp:clients", mcp.clients);
  const clients = clientsQuery.data;
  const [chosen, setChosen] = useState<Mode>();
  const refresh = clientsQuery.reload;
  const usesServer = clients && Object.values(clients).some(({ state }) => state === "server");
  const mode = chosen ?? (usesServer ? "server" : "app");
  const command = useQuery<string>(enabled && mode === "app" ? "desktop:mcp:command" : null, mcp.command);
  const clientRows = !clients && <ReadFallback {...clientsQuery} onRetry={refresh} skeleton={<ListSkeleton kind="detail" rows={2} />} />;
  const modes: { id: Mode; label: string }[] = [{ id: "app", label: t("Este computador") }, { id: "server", label: t("Servidor") }];
  return (
    <SettingsGroup id="mcp" title="MCP"
      footer={t("Assistentes como o Claude podem consultar, criar, editar e concluir suas tarefas. O que eles consultam é enviado ao serviço de IA que você usa.")}>
      <div className="set-card">
        <SettingsRow icon={<IconLink />} label={t("Acesso do assistente")}
          hint={mode === "app"
            ? t("Usa o espaço de trabalho aberto neste computador. O Feito precisa estar em execução.")
            : t("Usa a conta no servidor, mesmo com o Feito fechado.")}
          control={
            <SegmentedControl count={modes.length} activeIndex={modes.findIndex(({ id }) => id === mode)}
              className="compact" role="radiogroup" aria-label={t("Acesso do assistente")}>
              {modes.map(({ id, label }) => (
                <button key={id} type="button" role="radio" aria-checked={mode === id}
                  className={`seg-o${mode === id ? " on" : ""}`} onClick={() => setChosen(id)}>{label}</button>
              ))}
            </SegmentedControl>
          } />
        {mode === "app" ? (
          <>
            <SettingsRow icon={<IconMonitor />} label={t("Permitir acesso por MCP")} labelFor="mcp-enabled"
              hint={t("Vale para os assistentes deste computador.")}
              control={<button id="mcp-enabled" type="button" role="switch" aria-checked={enabled}
                className={`switch${enabled ? " on" : ""}`} onClick={() => void setMcpEnabled(!enabled)} />}
              extra={error && <p className="field-error" role="alert">{t(error)}</p>} />
            {enabled && (clients ? <ClientRows clients={clients} onChange={refresh} /> : clientRows)}
            {enabled && (command.data ? <ManualRow command={command.data} />
              : <ReadFallback {...command} onRetry={command.reload} skeleton={<ListSkeleton kind="text" rows={2} />} />)}
          </>
        ) : server ? clients ? (
          <ClientRows clients={clients} server={server} onChange={async () => {
            await Promise.all([refresh(), invalidate((key) => key === mcpKeysQuery)]);
          }} />
        ) : clientRows : (
          <SettingsRow icon={<IconGlobe />} label={t("Nenhum servidor aberto")}
            hint={t("Abra um espaço conectado a um servidor Feito para usar esta opção.")} />
        )}
      </div>
      {mode === "server" && server && <McpKeys key={server} origin={server} />}
    </SettingsGroup>
  );
}
