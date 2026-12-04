import { useEffect, useState, useSyncExternalStore } from "react";
import { IconLink, IconList, IconMonitor } from "@feito/ui/components/icons";
import { useT } from "@feito/ui/components/language";
import { SettingsGroup, SettingsRow } from "@feito/ui/components/settings";
import { mcp, setMcpEnabled, type McpClient, type McpClients, type McpClientState } from "./native";

/** Conecta o assistente só quando o usuário pede, porque a configuração pertence a outro app. */
function ClientRow({ client, name, state, hints, onChange }: {
  client: McpClient; name: string; state: McpClientState; hints: Record<McpClientState, string>; onChange: () => Promise<void>;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const connected = state === "connected";
  const change = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await mcp.setClient(client, !connected);
    } catch (failure) {
      setError(String(failure));
    }
    await onChange();
    setBusy(false);
  };
  return (
    <SettingsRow icon={<IconMonitor />} label={name} hint={<span role="status">{hints[state]}</span>}
      control={state !== "missing" && (
        <button type="button" className="btn" disabled={busy} onClick={() => void change()}
          aria-label={connected ? t("Desconectar {0}", [name]) : t("Conectar {0}", [name])}>
          {busy ? t("Aguarde…") : connected ? t("Desconectar") : t("Conectar")}
        </button>
      )}
      extra={error && <p className="field-error" role="alert">{t(error)}</p>} />
  );
}

function ManualRow({ command }: { command: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const label = t("Outros assistentes");
  const text = JSON.stringify({ mcpServers: { feito: { command, args: ["--mcp"] } } }, null, 2);
  return (
    <SettingsRow icon={<IconList />} label={label} hint={t("Adicione à configuração de servidores MCP do assistente.")}
      control={
        <button type="button" className="btn" aria-label={t("Copiar “{0}”", [label])} onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
          } catch {
            // Sem permissão de área de transferência: o texto continua selecionável.
            setCopied(false);
          }
        }}>{copied ? t("Copiado") : t("Copiar")}</button>
      }
      extra={<pre className="mcp-config" tabIndex={0} aria-label={label}><code>{text}</code></pre>} />
  );
}

export function McpSettings() {
  const t = useT();
  const { enabled, error } = useSyncExternalStore(mcp.subscribe, mcp.getState);
  const [command, setCommand] = useState<string>();
  const [clients, setClients] = useState<McpClients>();
  const refresh = () => mcp.clients().then(setClients, () => setClients(undefined));
  useEffect(() => {
    if (!enabled) return;
    void mcp.command().then(setCommand, () => setCommand(undefined));
    void refresh();
  }, [enabled]);
  return (
    <SettingsGroup id="mcp" title="MCP"
      footer={t("O assistente usa o espaço de trabalho aberto, com o Feito em execução. O que ele consulta é enviado ao serviço de IA que você usa.")}>
      <div className="set-card">
        <SettingsRow icon={<IconLink />} label={t("Permitir acesso por MCP")} labelFor="mcp-enabled"
          hint={t("Assistentes neste computador, como o Claude, podem consultar, criar, editar e concluir suas tarefas.")}
          control={<button id="mcp-enabled" type="button" role="switch" aria-checked={enabled}
            className={`switch${enabled ? " on" : ""}`} onClick={() => void setMcpEnabled(!enabled)} />}
          extra={error && <p className="field-error" role="alert">{t(error)}</p>} />
        {enabled && clients && (
          <>
            <ClientRow client="claude-desktop" name="Claude Desktop" state={clients.claudeDesktop} onChange={refresh} hints={{
              missing: t("Não encontrado neste computador."),
              disconnected: t("Reinicie o Claude depois de conectar."),
              connected: t("Conectado. Se o Claude já estava aberto, reinicie-o."),
            }} />
            <ClientRow client="claude-code" name="Claude Code" state={clients.claudeCode} onChange={refresh} hints={{
              missing: t("Não encontrado neste computador."),
              disconnected: t("Vale para as próximas sessões."),
              connected: t("Conectado. Vale para as próximas sessões."),
            }} />
          </>
        )}
        {enabled && command && <ManualRow command={command} />}
      </div>
    </SettingsGroup>
  );
}
