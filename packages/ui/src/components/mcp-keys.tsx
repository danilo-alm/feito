"use client";

import { ListSkeleton } from "./skeleton";
import { useState } from "react";
import type { CreatedMcpKey, McpKey } from "@feito/core/types";
import { api, ApiFailure, errorMessage } from "../client/api";
import { commentTimeLabel } from "../client/dates";
import { translate } from "../client/locale";
import { useQuery } from "../client/store";
import { useApp } from "./app";
import { IconGlobe, IconLock, IconPlus } from "./icons";
import { useT } from "./language";
import { SettingsRow } from "./settings";

export const mcpKeysQuery = "mcp-keys";

/** Instalações anteriores ao MCP respondem que a rota não existe. */
export function mcpErrorMessage(error: unknown) {
  return error instanceof ApiFailure && error.status === 404
    ? translate("Este servidor ainda não oferece MCP. Atualize-o para usar esta opção.") : errorMessage(error);
}

export function CopyBlock({ label, text }: { label: string; text: string }) {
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
  return (
    <div className="copy-block">
      <pre tabIndex={0} aria-label={label}><code>{text}</code></pre>
      <button type="button" className="btn" aria-label={t("Copiar “{0}”", [label])} onClick={() => void copy()}>
        {copied ? t("Copiado") : t("Copiar")}
      </button>
    </div>
  );
}

function KeyRow({ item, onRevoked }: { item: McpKey; onRevoked: () => Promise<unknown> }) {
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
    await onRevoked();
  };
  return (
    <SettingsRow icon={<IconLock />} label={item.name}
      hint={item.lastUsedAt ? t("Último uso: {0}", [when(item.lastUsedAt)]) : t("Criada: {0}. Ainda não foi usada.", [when(item.createdAt)])}
      control={<button type="button" className="btn ghost danger" aria-label={t("Revogar {0}", [item.name])}
        onClick={() => void revoke()}>{t("Revogar")}</button>} />
  );
}

/** Endereço do servidor e chaves da conta, para assistentes em qualquer computador. */
export function McpKeys({ origin }: { origin: string }) {
  const t = useT();
  const app = useApp();
  const keys = useQuery<{ keys: McpKey[] }>(mcpKeysQuery, api.mcpKeys.list);
  const [created, setCreated] = useState<CreatedMcpKey>();
  const address = `${origin}/api/mcp`;
  const create = async () => {
    const name = await app.prompt({ title: t("Nova chave de acesso"), label: t("Nome do assistente"), confirmLabel: t("Criar chave") });
    if (!name?.trim()) return;
    const key = await app.run(() => api.mcpKeys.create(name.trim()));
    if (key) setCreated(key);
    await keys.reload();
  };
  const revoked = async (id: string) => {
    if (created?.id === id) setCreated(undefined);
    await keys.reload();
  };
  const addressLabel = t("Endereço do servidor MCP");
  return (
    <div className="set-card">
      <SettingsRow icon={<IconGlobe />} label={addressLabel}
        hint={t("Use em assistentes que aceitam um servidor MCP por HTTP com uma chave de acesso.")}
        extra={<CopyBlock label={addressLabel} text={address} />} />
      <SettingsRow icon={<IconPlus />} label={t("Chaves de acesso")}
        hint={t("Cada chave dá a um assistente acesso às tarefas desta conta, até você revogá-la ou trocar a senha.")}
        control={<button type="button" className="btn" disabled={!keys.data} onClick={() => void create()}>{t("Criar chave")}</button>}
        extra={keys.error && !keys.data ? (
          <div className="set-status">
            <p className="field-error" role="alert">{mcpErrorMessage(keys.error)}</p>
            <button type="button" className="btn ghost" onClick={() => void keys.reload()}>{t("Tentar de novo")}</button>
          </div>
        ) : created && (
          <div className="set-status" role="status">
            <p>{t("Copie a chave agora. Ela não aparece de novo.")}</p>
            <CopyBlock label={t("Chave de acesso")} text={created.secret} />
            <p>{t("Para o Claude Code, execute este comando no terminal:")}</p>
            <CopyBlock label={t("Comando do Claude Code")}
              text={`claude mcp add --transport http --scope user feito ${address} --header "Authorization: Bearer ${created.secret}"`} />
            <p>{t("Para o app e o terminal do Codex, adicione este trecho ao arquivo {0} e reinicie o Codex.", ["~/.codex/config.toml"])}</p>
            <CopyBlock label={t("Configuração do Codex")}
              text={`[mcp_servers.feito]\nurl = ${JSON.stringify(address)}\nhttp_headers = { Authorization = "Bearer ${created.secret}" }`} />
          </div>
        )} />
      {!keys.data && !keys.error && <ListSkeleton rows={2} kind="detail" />}
      {keys.data?.keys.map((item) => <KeyRow key={item.id} item={item} onRevoked={() => revoked(item.id)} />)}
    </div>
  );
}
