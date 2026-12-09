import { useState, useSyncExternalStore } from "react";
import { api, ApiFailure } from "@feito/ui/client/api";
import { useQuery, invalidate } from "@feito/ui/client/store";
import { IconCheck, IconGlobe, IconLink, IconMonitor, IconRefresh } from "@feito/ui/components/icons";
import { useT } from "@feito/ui/components/language";
import {
  AgentMark, agentName, CopyBlock, CreateKeyDialog, McpKeyList, mcpErrorMessage, mcpKeysQuery, type McpAgentId,
} from "@feito/ui/components/mcp-keys";
import { SettingsGroup, SettingsRow } from "@feito/ui/components/settings";
import { ReadFallback, SegmentedControl } from "@feito/ui/components/ui";
import { desktop } from "../data/native";
import { mcp, setMcpEnabled, type McpClient, type McpClients, type McpClientState } from "./native";

type Mode = "app" | "server";
type Selection = McpClient | "other";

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

function useClientHints() {
  const t = useT();
  return {
    "claude-desktop": { off: t("Reinicie o Claude depois de conectar."), on: t("Conectado. Se o Claude já estava aberto, reinicie-o.") },
    "claude-code": { off: t("Vale para as próximas sessões."), on: t("Conectado. Vale para as próximas sessões.") },
    codex: { off: t("O app e o terminal do Codex usam a mesma configuração."), on: t("Conectado. Reinicie o app do Codex ou abra uma nova sessão no terminal.") },
  } satisfies Record<McpClient, { off: string; on: string }>;
}

function Tile({ agent, status, tone, selected, onSelect }: {
  agent: McpAgentId; status: string; tone: "on" | "away" | "off" | "other"; selected: boolean; onSelect: () => void;
}) {
  return (
    <button type="button" className={`mcp-tile ${tone}`} aria-pressed={selected} onClick={onSelect}>
      <span className="mcp-tile-top">
        <AgentMark agent={agent} />
        {tone === "on" && <span className="mcp-tile-check" aria-hidden="true"><IconCheck /></span>}
      </span>
      <span className="mcp-tile-text">
        <span className="mcp-tile-name">{agentName(agent)}</span>
        <span className="mcp-tile-status">{status}</span>
      </span>
    </button>
  );
}

function ScanSkeleton() {
  const t = useT();
  return (
    <section className="mcp-sec" aria-busy="true" aria-label={t("Procurando assistentes…")}>
      <div className="mcp-sec-h"><h3>{t("Procurando assistentes…")}</h3></div>
      <div className="mcp-grid">
        {[60, 45, 55].map((width) => (
          <div key={width} className="mcp-tile skel" aria-hidden="true">
            <span className="mcp-skel mark" /><span className="mcp-skel" style={{ width: `${width}%` }} />
          </div>
        ))}
      </div>
    </section>
  );
}

/** O Feito procura os assistentes deste computador e mostra só os que encontrou. */
function Assistants({ clients, mode, server, scanning, onRescan, onChange }: {
  clients: McpClients; mode: Mode; server?: string; scanning: boolean; onRescan: () => void; onChange: () => Promise<void>;
}) {
  const t = useT();
  const hints = useClientHints();
  const found = CLIENTS.filter(({ field }) => clients[field].state !== "missing");
  const [manual, setManual] = useState(false);
  const [picked, setPicked] = useState<Selection>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ client: Selection; message: string }>();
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
        <button type="button" className="btn" onClick={() => { setManual(true); setPicked("other"); }}>{t("Configurar à mão")}</button>
      </div>
    </section>
  );

  const tones = new Map(found.map(({ id, field }) => [id, connectionOf(clients[field], mode, server)] as const));
  const selected: Selection = picked === "other" || (picked && tones.has(picked)) ? picked
    : found.find(({ id }) => tones.get(id) === "off")?.id ?? found[0]?.id ?? "other";
  const statusOf = (id: McpClient) => {
    const tone = tones.get(id);
    const state = clients[CLIENTS.find((client) => client.id === id)!.field];
    if (tone === "on") return mode === "server" ? t("Conectado ao servidor") : t("Conectado");
    if (tone === "off") return t("Disponível");
    return state.state === "app" ? t("Usa este computador") : t("Usa outro servidor");
  };

  const change = async (client: McpClient) => {
    const connected = tones.get(client) === "on";
    // O escolhido continua escolhido depois de conectar, mesmo que deixe de ser o primeiro livre.
    setPicked(client);
    setBusy(true);
    setError(undefined);
    try {
      if (connected) await mcp.setClient(client, null);
      else if (mode === "server" && server) await connectToServer(client, agentName(client), server);
      else await mcp.setClient(client, { kind: "app" });
    } catch (failure) {
      setError({ client, message: failure instanceof ApiFailure ? mcpErrorMessage(failure) : t(String(failure)) });
    }
    await onChange();
    setBusy(false);
  };

  let detail: string;
  let away = false;
  if (selected === "other") {
    detail = mode === "server"
      ? t("Para um assistente que o Feito não reconhece: crie uma chave e use o endereço do servidor.")
      : t("Para um assistente que o Feito não reconhece: cole este trecho na configuração de servidores MCP dele.");
  } else {
    const tone = tones.get(selected);
    const state = clients[CLIENTS.find((client) => client.id === selected)!.field];
    away = tone === "away";
    detail = tone === "on" ? hints[selected].on
      : state.state === "app" ? t("Conectado a este computador. Conectar aqui troca para o servidor.")
      : state.state === "server" ? t("Conectado ao servidor {0}. Conectar aqui substitui essa conexão.", [host(state.origin)])
      : hints[selected].off;
  }
  const connected = selected !== "other" && tones.get(selected) === "on";
  const name = agentName(selected);
  const otherLabel = t("Configuração para outros assistentes");

  return (
    <section className="mcp-sec" aria-labelledby="mcp-found-h">
      <div className="mcp-sec-h">
        <h3 id="mcp-found-h">{t("Encontrados neste computador")}</h3>
        <button type="button" className="btn ghost mcp-rescan" onClick={onRescan}><IconRefresh />{t("Procurar de novo")}</button>
      </div>
      <div className="mcp-grid">
        {found.map(({ id }) => (
          <Tile key={id} agent={id} status={statusOf(id)} tone={tones.get(id)!} selected={selected === id}
            onSelect={() => { setPicked(id); setError(undefined); }} />
        ))}
        <Tile agent="other" status={t("Configuração manual")} tone="other" selected={selected === "other"}
          onSelect={() => { setPicked("other"); setError(undefined); }} />
      </div>
      <div className="set-card mcp-detail">
        <div className="mcp-detail-row">
          <AgentMark agent={selected} />
          <span className="set-text">
            <span className="set-label">{name}</span>
            <span className={`hint${away ? " mcp-away" : ""}`} role="status">{detail}</span>
          </span>
          {selected !== "other" ? (
            <button type="button" className={connected ? "btn" : "btn primary"} disabled={busy} onClick={() => void change(selected)}
              aria-label={connected ? t("Desconectar {0}", [name]) : t("Conectar {0}", [name])}>
              {busy ? t("Aguarde…") : connected ? t("Desconectar") : t("Conectar")}
            </button>
          ) : mode === "server" && server && (
            <button type="button" className="btn primary" onClick={() => setCreating(true)}>{t("Criar chave")}</button>
          )}
        </div>
        {error?.client === selected && <div className="mcp-detail-extra"><p className="field-error" role="alert">{error.message}</p></div>}
        {selected === "other" && mode === "app" && (
          <div className="mcp-detail-extra">
            {command.data
              ? <CopyBlock label={otherLabel} text={JSON.stringify({ mcpServers: { feito: { command: command.data, args: ["--mcp"] } } }, null, 2)} />
              : <ReadFallback {...command} onRetry={command.reload} skeleton={null} />}
          </div>
        )}
      </div>
      {server && <CreateKeyDialog open={creating} origin={server} initialAgent="other" onClose={() => setCreating(false)} />}
    </section>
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
  const active = mode === "server" ? !!server : enabled;
  const modes: { id: Mode; label: string }[] = [{ id: "app", label: t("Este computador") }, { id: "server", label: t("Servidor") }];
  const count = clients ? CLIENTS.filter(({ field }) => connectionOf(clients[field], mode, server) === "on").length : 0;
  const rescan = async () => {
    setScanning(true);
    await refresh();
    setScanning(false);
  };
  const onChange = mode === "server"
    ? async () => { await Promise.all([refresh(), invalidate((key) => key === mcpKeysQuery)]); }
    : refresh;
  const summary = mode === "app" && !enabled ? t("Acesso por MCP desligado")
    : count === 0 ? t("Nenhum assistente conectado")
    : count === 1 ? t("1 assistente usa o Feito") : t("{0} assistentes usam o Feito", [count]);
  return (
    <SettingsGroup id="mcp" title="MCP" footer={t("O que os assistentes consultam é enviado ao serviço de IA que você usa.")}>
      <div className="set-card mcp-summary">
        <SettingsRow icon={<IconLink />}
          label={<span role="status">{summary}</span>}
          hint={mode === "app" && !enabled
            ? t("Ligue para que assistentes como o Claude consultem e editem suas tarefas.")
            : t("Eles podem consultar, criar, editar e concluir suas tarefas.")}
          control={mode === "app" && (
            <button id="mcp-enabled" type="button" role="switch" aria-checked={enabled} aria-label={t("Permitir acesso por MCP")}
              className={`switch${enabled ? " on" : ""}`} onClick={() => void setMcpEnabled(!enabled)} />
          )}
          extra={error && <p className="field-error" role="alert">{t(error)}</p>} />
        <div className="set-row">
          <span className="set-text">
            <span className="set-label">{t("Onde o assistente lê as tarefas")}</span>
            <span className="hint">{mode === "app"
              ? t("Usa o espaço de trabalho aberto neste computador. O Feito precisa estar em execução.")
              : server
                ? t("Usa a conta em {0}, mesmo com o Feito fechado. Cada assistente recebe uma chave ao conectar.", [host(server)])
                : t("Usa a conta no servidor, mesmo com o Feito fechado.")}</span>
          </span>
          <div className="set-control">
            <SegmentedControl count={modes.length} activeIndex={modes.findIndex(({ id }) => id === mode)}
              className="compact" role="radiogroup" aria-label={t("Onde o assistente lê as tarefas")}>
              {modes.map(({ id, label }) => (
                <button key={id} type="button" role="radio" aria-checked={mode === id}
                  className={`seg-o${mode === id ? " on" : ""}`} onClick={() => setChosen(id)}>{label}</button>
              ))}
            </SegmentedControl>
          </div>
        </div>
      </div>
      {mode === "server" && !server ? (
        <div className="set-card">
          <SettingsRow icon={<IconGlobe />} label={t("Nenhum servidor aberto")}
            hint={t("Abra um espaço conectado a um servidor Feito para usar esta opção.")} />
        </div>
      ) : active && (clients
        ? <Assistants key={mode} clients={clients} mode={mode} server={server} scanning={scanning}
            onRescan={() => void rescan()} onChange={onChange} />
        : clientsQuery.error ? <ReadFallback {...clientsQuery} onRetry={refresh} skeleton={null} /> : <ScanSkeleton />)}
      {mode === "server" && server && <McpKeyList key={server} title={t("Chaves no servidor {0}", [host(server)])} />}
    </SettingsGroup>
  );
}
