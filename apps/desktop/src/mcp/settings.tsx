import { useEffect, useState, useSyncExternalStore } from "react";
import { IconLink, IconList } from "@feito/ui/components/icons";
import { useT } from "@feito/ui/components/language";
import { SettingsGroup, SettingsRow } from "@feito/ui/components/settings";
import { mcp, setMcpEnabled } from "./native";

function ConnectionRow({ label, hint, text }: { label: string; hint: string; text: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <SettingsRow icon={<IconList />} label={label} hint={hint}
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
  useEffect(() => {
    if (enabled) void mcp.command().then(setCommand, () => setCommand(undefined));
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
        {enabled && command && (
          <>
            <ConnectionRow label="Claude Code" hint={t("Execute no terminal.")}
              text={`claude mcp add --scope user feito -- "${command}" --mcp`} />
            <ConnectionRow label="Claude Desktop" hint={t("Adicione ao arquivo claude_desktop_config.json e reinicie o Claude.")}
              text={JSON.stringify({ mcpServers: { feito: { command, args: ["--mcp"] } } }, null, 2)} />
          </>
        )}
      </div>
    </SettingsGroup>
  );
}
