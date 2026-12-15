import { ApiFailure, errorMessage } from "./api";
import { translate } from "./locale";

// Os assistentes que usam o MCP do Feito e como configurar cada um, sem React e sem DOM: o web e o app nativo usam o mesmo texto.

export const mcpKeysQuery = "mcp-keys";

/** Instalações anteriores ao MCP respondem que a rota não existe. */
export function mcpErrorMessage(error: unknown) {
  return error instanceof ApiFailure && error.status === 404
    ? translate("Este servidor ainda não oferece MCP. Atualize-o para usar esta opção.") : errorMessage(error);
}

export type McpAgentId = "claude-desktop" | "claude-code" | "codex" | "other";

/** Assistentes que o Feito conhece. A cor é a de um projeto, para acompanhar o tema. */
export const AGENTS: Record<Exclude<McpAgentId, "other">, { name: string; mark: string; tone: "terracota" | "grafite" }> = {
  "claude-desktop": { name: "Claude Desktop", mark: "CD", tone: "terracota" },
  "claude-code": { name: "Claude Code", mark: "CC", tone: "terracota" },
  codex: { name: "Codex", mark: "Cx", tone: "grafite" },
};

export function agentName(agent: McpAgentId) {
  return agent === "other" ? translate("Outro assistente") : AGENTS[agent].name;
}

/** As chaves levam o nome do assistente no começo, como em “Claude Code · notebook”. */
export function keyAgent(name: string): McpAgentId {
  const found = (Object.keys(AGENTS) as (keyof typeof AGENTS)[])
    .find((id) => name === AGENTS[id].name || name.startsWith(`${AGENTS[id].name} · `));
  return found ?? "other";
}

/** Assistentes que se conectam ao servidor por HTTP com uma chave. */
export type KeyAgent = "claude-code" | "codex" | "other";
export const KEY_AGENTS: KeyAgent[] = ["claude-code", "codex", "other"];

export function recipe(agent: KeyAgent, address: string, secret: string) {
  if (agent === "claude-code") return {
    how: translate("Um comando no terminal"),
    step: translate("Execute este comando no terminal. Vale para as próximas sessões."),
    label: translate("Comando do Claude Code"),
    text: `claude mcp add --transport http --scope user feito ${address} --header "Authorization: Bearer ${secret}"`,
  };
  if (agent === "codex") return {
    how: translate("Trecho para {0}", ["~/.codex/config.toml"]),
    step: translate("Para o app e o terminal do Codex, adicione este trecho ao arquivo {0} e reinicie o Codex.", ["~/.codex/config.toml"]),
    label: translate("Configuração do Codex"),
    text: `[mcp_servers.feito]\nurl = ${JSON.stringify(address)}\nhttp_headers = { Authorization = "Bearer ${secret}" }`,
  };
  return {
    how: translate("Endereço e chave, para qualquer MCP por HTTP"),
    step: translate("Use o endereço do servidor e envie a chave no cabeçalho Authorization."),
    label: translate("Endereço e chave"),
    text: `${address}\nAuthorization: Bearer ${secret}`,
  };
}
