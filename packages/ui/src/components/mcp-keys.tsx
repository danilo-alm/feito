"use client";

import { ListSkeleton } from "./skeleton";
import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import type { CreatedMcpKey, McpKey } from "@feito/core/types";
import { api, ApiFailure, errorMessage } from "../client/api";
import { commentTimeLabel } from "../client/dates";
import { translate } from "../client/locale";
import { invalidate, useQuery } from "../client/store";
import { useApp } from "./app";
import { IconAlert, IconGlobe, IconPlus } from "./icons";
import { useT } from "./language";
import { SettingsRow } from "./settings";
import { Dialog } from "./ui";

export const mcpKeysQuery = "mcp-keys";

/** Instalações anteriores ao MCP respondem que a rota não existe. */
export function mcpErrorMessage(error: unknown) {
  return error instanceof ApiFailure && error.status === 404
    ? translate("Este servidor ainda não oferece MCP. Atualize-o para usar esta opção.") : errorMessage(error);
}

export type McpAgentId = "claude-desktop" | "claude-code" | "codex" | "other";

/** Assistentes que o Feito conhece. A cor é a de um projeto, para acompanhar o tema. */
const AGENTS: Record<Exclude<McpAgentId, "other">, { name: string; mark: string; hue: string }> = {
  "claude-desktop": { name: "Claude Desktop", mark: "CD", hue: "var(--proj-terracota)" },
  "claude-code": { name: "Claude Code", mark: "CC", hue: "var(--proj-terracota)" },
  codex: { name: "Codex", mark: "Cx", hue: "var(--proj-grafite)" },
};

export function agentName(agent: McpAgentId) {
  return agent === "other" ? translate("Outro assistente") : AGENTS[agent].name;
}

/** Sigla do assistente no lugar do logo. */
export function AgentMark({ agent, small }: { agent: McpAgentId; small?: boolean }) {
  const className = `mcp-mark${small ? " sm" : ""}${agent === "other" ? " other" : ""}`;
  if (agent === "other") return <span className={className} aria-hidden="true">{"{ }"}</span>;
  const { mark, hue } = AGENTS[agent];
  return <span className={className} style={{ "--mark": hue } as CSSProperties} aria-hidden="true">{mark}</span>;
}

/** As chaves levam o nome do assistente no começo, como em “Claude Code · notebook”. */
export function keyAgent(name: string): McpAgentId {
  const found = (Object.keys(AGENTS) as (keyof typeof AGENTS)[])
    .find((id) => name === AGENTS[id].name || name.startsWith(`${AGENTS[id].name} · `));
  return found ?? "other";
}

export function CopyButton({ text, label, className = "btn", children }: { text: string; label: string; className?: string; children?: ReactNode }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // Sem permissão de área de transferência: o texto continua selecionável.
      setCopied(false);
    }
  };
  return <button type="button" className={className} aria-label={label} onClick={() => void copy()}>{copied ? t("Copiado") : children ?? t("Copiar")}</button>;
}

export function CopyBlock({ label, text, primary }: { label: string; text: string; primary?: boolean }) {
  const t = useT();
  return (
    <div className="copy-block">
      <pre tabIndex={0} aria-label={label}><code>{text}</code></pre>
      <CopyButton text={text} label={t("Copiar “{0}”", [label])} className={primary ? "btn primary" : "btn"} />
    </div>
  );
}

/** Assistentes que se conectam ao servidor por HTTP com uma chave. */
type KeyAgent = "claude-code" | "codex" | "other";
const KEY_AGENTS: KeyAgent[] = ["claude-code", "codex", "other"];

function recipe(agent: KeyAgent, address: string, secret: string) {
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

/** Cria a chave já para um assistente e mostra só a configuração dele, com a chave dentro. */
export function CreateKeyDialog({ open, origin, initialAgent = "claude-code", onClose }: {
  open: boolean; origin: string; initialAgent?: KeyAgent; onClose: () => void;
}) {
  const t = useT();
  const app = useApp();
  const [agent, setAgent] = useState<KeyAgent>(initialAgent);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ key: CreatedMcpKey; agent: KeyAgent }>();
  useEffect(() => {
    if (!open) return;
    setAgent(initialAgent);
    setLabel("");
    setCreated(undefined);
  }, [open, initialAgent]);
  const address = `${origin}/api/mcp`;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const extra = label.trim();
    const name = agent === "other" ? extra || agentName("other") : extra ? `${agentName(agent)} · ${extra}` : agentName(agent);
    setBusy(true);
    const key = await app.run(() => api.mcpKeys.create(name));
    setBusy(false);
    if (!key) return;
    setCreated({ key, agent });
    await invalidate((query) => query === mcpKeysQuery);
  };
  const done = created && recipe(created.agent, address, created.key.secret);
  return (
    <Dialog open={open} onClose={onClose} width={520}
      title={created ? t("Chave criada para {0}", [agentName(created.agent)]) : t("Nova chave de acesso")}
      footer={created && <button type="button" className="btn" onClick={onClose}>{t("Concluir")}</button>}>
      {created && done ? (
        <div className="dialog-b mcp-created">
          <p className="hint">{t("O trecho abaixo já leva o endereço e a chave.")}</p>
          <div className="mcp-warn" role="status"><IconAlert /><span>{t("Copie agora. Depois de fechar, a chave não aparece de novo.")}</span></div>
          <p>{done.step}</p>
          <CopyBlock label={done.label} text={done.text} primary />
          <CopyButton text={created.key.secret} label={t("Copiar só a chave")} className="btn ghost mcp-link">{t("Copiar só a chave")}</CopyButton>
        </div>
      ) : (
        <form onSubmit={(event) => void submit(event)}>
          <div className="dialog-b">
            <p className="hint">{t("Escolha onde vai usar. O Feito mostra só o trecho desse assistente.")}</p>
            <fieldset className="mcp-pick">
              <legend>{t("Para qual assistente?")}</legend>
              {KEY_AGENTS.map((id) => (
                <label key={id}>
                  <input type="radio" name="mcp-agent" value={id} checked={agent === id} onChange={() => setAgent(id)} />
                  <AgentMark agent={id} small />
                  <span className="set-text">
                    <span className="set-label">{agentName(id)}</span>
                    <span>{recipe(id, address, "").how}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="field">
              <label htmlFor="mcp-key-name">{t("Nome da chave")} <span className="mcp-optional">{t("(opcional)")}</span></label>
              <input id="mcp-key-name" className="input" value={label} maxLength={80} placeholder={t("notebook do trabalho")}
                onChange={(event) => setLabel(event.target.value)} aria-describedby="mcp-key-name-hint" />
              <span id="mcp-key-name-hint" className="hint">{t("Ajuda a reconhecer a chave quando o mesmo assistente roda em mais de um computador.")}</span>
            </div>
          </div>
          <div className="dialog-f">
            <button type="button" className="btn ghost" onClick={onClose}>{t("Cancelar")}</button>
            <button type="submit" className="btn primary" disabled={busy}>{busy ? t("Aguarde…") : t("Criar chave")}</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function KeyRow({ item }: { item: McpKey }) {
  const t = useT();
  const app = useApp();
  const when = (instant: string) => commentTimeLabel(instant, app.reference, app.timezone, app.timeFormat);
  const revoke = async () => {
    const confirmed = await app.confirm({
      title: t("Revogar “{0}”?", [item.name]), body: t("O assistente que usa esta chave perde o acesso na hora."),
      confirmLabel: t("Revogar"), danger: true,
    });
    if (!confirmed) return;
    await app.run(() => api.mcpKeys.revoke(item.id), { success: t("Chave revogada") });
    await invalidate((query) => query === mcpKeysQuery);
  };
  return (
    <div className="set-row">
      <AgentMark agent={keyAgent(item.name)} small />
      <span className="set-text">
        <span className="set-label">{item.name}</span>
        <span className="hint">{item.lastUsedAt ? t("Último uso: {0}", [when(item.lastUsedAt)]) : t("Criada: {0}. Ainda não foi usada.", [when(item.createdAt)])}</span>
      </span>
      <div className="set-control">
        <button type="button" className="btn ghost danger" aria-label={t("Revogar {0}", [item.name])} onClick={() => void revoke()}>{t("Revogar")}</button>
      </div>
    </div>
  );
}

export function useMcpKeys() {
  return useQuery<{ keys: McpKey[] }>(mcpKeysQuery, api.mcpKeys.list);
}

/** Chaves da conta, com a sigla do assistente de cada uma. */
export function McpKeyList({ title, action, children }: { title: string; action?: ReactNode; children?: ReactNode }) {
  const t = useT();
  const keys = useMcpKeys();
  return (
    <section className="mcp-sec" aria-label={title}>
      <div className="mcp-sec-h"><h3>{title}</h3>{action}</div>
      <div className="set-card">
        {keys.error && !keys.data ? (
          <div className="set-row">
            <p className="field-error" role="alert">{mcpErrorMessage(keys.error)}</p>
            <div className="set-control"><button type="button" className="btn ghost" onClick={() => void keys.reload()}>{t("Tentar de novo")}</button></div>
          </div>
        ) : !keys.data ? <ListSkeleton rows={2} kind="detail" />
          : keys.data.keys.length ? keys.data.keys.map((item) => <KeyRow key={item.id} item={item} />)
          : <div className="set-row"><span className="set-text"><span className="set-label">{t("Nenhuma chave ainda")}</span>
              <span className="hint">{t("Crie uma para cada assistente que vai usar o Feito.")}</span></span></div>}
      </div>
      {children}
    </section>
  );
}

/** Endereço do servidor e chaves da conta, para assistentes em qualquer computador. */
export function McpKeys({ origin }: { origin: string }) {
  const t = useT();
  const keys = useMcpKeys();
  const [creating, setCreating] = useState(false);
  const count = keys.data?.keys.length;
  const addressLabel = t("Endereço do servidor MCP");
  return (
    <>
      <div className="set-card mcp-summary">
        <SettingsRow icon={<IconGlobe />}
          label={<span role="status">{count === undefined ? addressLabel : count === 0 ? t("Nenhuma chave ativa") : count === 1 ? t("1 chave ativa") : t("{0} chaves ativas", [count])}</span>}
          hint={t("Use o endereço abaixo e uma chave em qualquer computador. Cada assistente recebe a sua.")}
          extra={<CopyBlock label={addressLabel} text={`${origin}/api/mcp`} />} />
      </div>
      <McpKeyList title={t("Chaves de acesso")}
        action={<button type="button" className="btn primary" disabled={!keys.data} onClick={() => setCreating(true)}><IconPlus />{t("Criar chave")}</button>}>
        <p className="set-foot">{t("Uma chave vale até você revogá-la ou trocar a senha.")}</p>
      </McpKeyList>
      <CreateKeyDialog open={creating} origin={origin} onClose={() => setCreating(false)} />
    </>
  );
}
