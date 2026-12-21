import { useState, useSyncExternalStore, type ReactNode } from "react";
import { api, ApiFailure } from "@feito/ui/client/api";
import { useQuery, invalidate } from "@feito/ui/client/store";
import { IconGlobe, IconKey, IconLink, IconMonitor, IconRefresh } from "@feito/ui/components/icons";
import { useT } from "@feito/ui/components/language";
import {
  AgentMark, agentName, CopyButton, CreateKeyDialog, McpBlocked, McpKeyList, mcpErrorMessage, mcpKeysQuery, useMcpBlocked, useMcpKeys, type McpAgentId,
} from "@feito/ui/components/mcp-keys";
import { ListSkeleton } from "@feito/ui/components/skeleton";
import { SettingsGroup, SettingsRow } from "@feito/ui/components/settings";
import { ReadFallback, SegmentedControl, useToast } from "@feito/ui/components/ui";
import { desktop } from "../data/native";
import { mcp, setMcpEnabled, type McpClient, type McpClients, type McpClientState } from "./native";

type Mode = "app" | "server";

const host = (origin: string) => origin.replace("https://", "");

const CLIENTS: { id: McpClient; field: keyof McpClients }[] = [
  { id: "claude-desktop", field: "claudeDesktop" },
  { id: "claude-code", field: "claudeCode" },
  { id: "codex", field: "codex" },
];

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

/** Conectado no modo escolhido, ligado a outro lugar (o outro modo ou outro servidor) ou livre. */
function connectionOf(state: McpClientState, mode: Mode, server?: string) {
  if (mode === "app" ? state.state === "app" : state.state === "server" && state.origin === server) return "on";
  return state.state === "app" || state.state === "server" ? "away" : "off";
}

/** O que fazer depois de conectar, avisado uma vez em vez de ocupar a tela. */
function useConnectedHints() {
  const t = useT();
  return {
    "claude-desktop": t("Conectado. Se o Claude já estava aberto, reinicie-o."),
    "claude-code": t("Conectado. Vale para as próximas sessões."),
    codex: t("Conectado. Reinicie o app do Codex ou abra uma nova sessão no terminal."),
  } satisfies Record<McpClient, string>;
}

/** Linha de um assistente: a sigla aparece também no celular, onde os ícones das linhas somem. */
function AssistantRow({ agent, label, hint, control, extra }: {
  agent: McpAgentId; label: string; hint: ReactNode; control: ReactNode; extra?: ReactNode;
}) {
  return (
    <div className="set-row">
      <AgentMark agent={agent} />
      <span className="set-text"><span className="set-label">{label}</span><span className="hint">{hint}</span></span>
      {control && <div className="set-control">{control}</div>}
      {extra && <div className="set-extra">{extra}</div>}
    </div>
  );
}

function ScanSkeleton() {
  const t = useT();
  return (
    <section className="mcp-sec" aria-busy="true" aria-label={t("Procurando assistentes…")}>
      <div className="mcp-sec-h"><h3>{t("Assistentes")}</h3></div>
      <div className="set-card"><ListSkeleton rows={3} kind="detail" /></div>
    </section>
  );
}

/** O Feito procura os assistentes deste computador e mostra só os que encontrou, um por linha. */
function Assistants({ clients, mode, server, scanning, onRescan, onChange }: {
  clients: McpClients; mode: Mode; server?: string; scanning: boolean; onRescan: () => void; onChange: () => Promise<void>;
}) {
  const t = useT();
  const toast = useToast();
  const hints = useConnectedHints();
  const found = CLIENTS.filter(({ field }) => clients[field].state !== "missing");
  const [manual, setManual] = useState(false);
  const [busy, setBusy] = useState<McpClient>();
  const [error, setError] = useState<{ client: McpClient; message: string }>();
  const [creating, setCreating] = useState(false);
  const command = useQuery<string>(mode === "app" ? "desktop:mcp:command" : null, mcp.command);

  if (scanning) return <ScanSkeleton />;

  if (!found.length && !manual) return (
    <section className="set-card mcp-empty" aria-labelledby="mcp-empty-h">
      <span className="mcp-empty-icon" aria-hidden="true"><IconMonitor /></span>
      <h3 id="mcp-empty-h">{t("Nenhum assistente encontrado")}</h3>
      <p>{t("O Feito procura Claude Desktop, Claude Code e Codex. Instale um e procure de novo, ou configure à mão.")}</p>
      <div className="mcp-empty-actions">
        <button type="button" className="btn primary" onClick={onRescan}>{t("Procurar de novo")}</button>
        <button type="button" className="btn" onClick={() => setManual(true)}>{t("Configurar à mão")}</button>
      </div>
    </section>
  );

  const change = async (client: McpClient, connected: boolean) => {
    setBusy(client);
    setError(undefined);
    try {
      if (connected) await mcp.setClient(client, null);
      else if (mode === "server" && server) await connectToServer(client, agentName(client), server);
      else await mcp.setClient(client, { kind: "app" });
      if (!connected) toast(hints[client]);
    } catch (failure) {
      setError({ client, message: failure instanceof ApiFailure ? mcpErrorMessage(failure) : t(String(failure)) });
    }
    await onChange();
    setBusy(undefined);
  };
  const config = command.data && JSON.stringify({ mcpServers: { feito: { command: command.data, args: ["--mcp"] } } }, null, 2);

  return (
    <section className="mcp-sec" aria-labelledby="mcp-found-h">
      <div className="mcp-sec-h">
        <h3 id="mcp-found-h">{t("Assistentes")}</h3>
        <button type="button" className="icon-btn" aria-label={t("Procurar de novo")} data-tooltip={t("Procurar de novo")}
          onClick={onRescan}><IconRefresh /></button>
      </div>
      <div className="set-card mcp-list">
        {found.map(({ id, field }) => {
          const state = clients[field];
          const tone = connectionOf(state, mode, server);
          const name = agentName(id);
          const connected = tone === "on";
          const status = connected ? t("Conectado")
            : tone === "off" ? t("Não conectado")
            : state.state === "app" ? t("Usa este computador") : t("Usa outro servidor");
          return (
            <AssistantRow key={id} agent={id} label={name}
              hint={<span className={connected ? "mcp-on" : tone === "away" ? "mcp-away" : undefined}>{status}</span>}
              control={(
                <button type="button" className={connected ? "btn" : "btn primary"} disabled={!!busy}
                  aria-label={connected ? t("Desconectar {0}", [name]) : t("Conectar {0}", [name])}
                  onClick={() => void change(id, connected)}>
                  {busy === id ? t("Aguarde…") : connected ? t("Desconectar") : t("Conectar")}
                </button>
              )}
              extra={error?.client === id && <p className="field-error" role="alert">{error.message}</p>} />
          );
        })}
        <AssistantRow agent="other" label={t("Outro assistente")} hint={t("Configuração manual")}
          control={mode === "server"
            ? server && <button type="button" className="btn" onClick={() => setCreating(true)}>{t("Criar chave")}</button>
            : config ? <CopyButton text={config} label={t("Copiar a configuração para outros assistentes")} />
            : command.error ? <button type="button" className="btn ghost" onClick={() => void command.reload()}>{t("Tentar de novo")}</button>
            : null} />
      </div>
      {server && <CreateKeyDialog open={creating} origin={server} initialAgent="other" onClose={() => setCreating(false)} />}
    </section>
  );
}

/** As chaves do servidor numa linha; a lista abre a partir dela. */
function ServerKeys({ server }: { server: string }) {
  const t = useT();
  const keys = useMcpKeys();
  const [open, setOpen] = useState(false);
  const count = keys.data?.keys.length;
  return (
    <>
      <div className="set-card">
        <SettingsRow icon={<IconKey />} label={t("Chaves no servidor")}
          hint={count === undefined ? host(server) : count === 0 ? t("Nenhuma chave ativa") : count === 1 ? t("1 chave ativa") : t("{0} chaves ativas", [count])}
          control={(
            <button type="button" className="btn ghost" aria-expanded={open} aria-controls="mcp-keys"
              onClick={() => setOpen(!open)}>{open ? t("Ocultar") : t("Gerenciar")}</button>
          )} />
      </div>
      {open && <div id="mcp-keys"><McpKeyList title={t("Chaves no servidor {0}", [host(server)])} /></div>}
    </>
  );
}

export function McpSettings() {
  const t = useT();
  const { enabled, error } = useSyncExternalStore(mcp.subscribe, mcp.getState);
  const status = useSyncExternalStore(desktop.subscribe, desktop.getStatus);
  const server = status.active === "server" ? status.server?.origin : undefined;
  const clientsQuery = useQuery<McpClients>("desktop:mcp:clients", mcp.clients);
  const clients = clientsQuery.data;
  const [chosen, setChosen] = useState<Mode>();
  const [scanning, setScanning] = useState(false);
  const refresh = clientsQuery.reload;
  const usesServer = clients && Object.values(clients).some(({ state }) => state === "server");
  const mode = chosen ?? (usesServer ? "server" : "app");
  const blocked = useMcpBlocked() && mode === "server" && !!server;
  const modes: { id: Mode; label: string }[] = [{ id: "app", label: t("Este computador") }, { id: "server", label: t("Servidor") }];
  const rescan = async () => {
    setScanning(true);
    await refresh();
    setScanning(false);
  };
  const onChange = mode === "server"
    ? async () => { await Promise.all([refresh(), invalidate((key) => key === mcpKeysQuery)]); }
    : refresh;
  const where = mode === "app" ? t("Este computador, com o Feito aberto.")
    : server ? t("A conta em {0}, mesmo com o Feito fechado.", [host(server)])
    : t("A conta no servidor, mesmo com o Feito fechado.");
  return (
    <SettingsGroup id="mcp" title="MCP" footer={t("O que os assistentes consultam é enviado ao serviço de IA que você usa.")}>
      <div className="set-card">
        <SettingsRow icon={<IconLink />} label={t("Acesso por MCP")}
          hint={enabled ? t("Assistentes consultam, criam, editam e concluem suas tarefas.") : t("Ligue para que assistentes como o Claude usem suas tarefas.")}
          control={(
            <button id="mcp-enabled" type="button" role="switch" aria-checked={enabled} aria-label={t("Permitir acesso por MCP")}
              className={`switch${enabled ? " on" : ""}`} onClick={() => void setMcpEnabled(!enabled)} />
          )}
          extra={error && <p className="field-error" role="alert">{t(error)}</p>} />
        {enabled && (
          <div className="set-row mcp-mode">
            <span className="set-text">
              <span className="set-label">{t("Conectar por")}</span>
              <span className="hint">{where}</span>
            </span>
            <div className="set-control">
              <SegmentedControl count={modes.length} activeIndex={modes.findIndex(({ id }) => id === mode)}
                className="compact" role="radiogroup" aria-label={t("Conectar por")}>
                {modes.map(({ id, label }) => (
                  <button key={id} type="button" role="radio" aria-checked={mode === id}
                    className={`seg-o${mode === id ? " on" : ""}`} onClick={() => setChosen(id)}>{label}</button>
                ))}
              </SegmentedControl>
            </div>
          </div>
        )}
      </div>
      {enabled && (mode === "server" && !server ? (
        <div className="set-card">
          <SettingsRow icon={<IconGlobe />} label={t("Nenhum servidor aberto")}
            hint={t("Abra um espaço conectado a um servidor Feito para usar esta opção.")} />
        </div>
      ) : blocked ? <McpBlocked /> : clients
        ? <Assistants key={mode} clients={clients} mode={mode} server={server} scanning={scanning}
            onRescan={() => void rescan()} onChange={onChange} />
        : clientsQuery.error ? <ReadFallback {...clientsQuery} onRetry={refresh} skeleton={null} /> : <ScanSkeleton />)}
      {enabled && mode === "server" && server && !blocked && <ServerKeys key={server} server={server} />}
    </SettingsGroup>
  );
}
