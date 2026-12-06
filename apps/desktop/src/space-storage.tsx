import { useCallback, useEffect, useRef, useState } from "react";
import { formatBytes } from "@feito/ui/client/attachments";
import { useT } from "@feito/ui/components/language";
import { IconCheck, IconChevronDown } from "@feito/ui/components/icons";
import { SettingsGroup } from "@feito/ui/components/settings";
import { MenuButton } from "@feito/ui/components/ui";
import { desktop } from "./data/native";
import type { DesktopStatus } from "./data/desktop";

const MB = 1024 ** 2;
const limits = [0, 500 * MB, 1024 * MB, 2048 * MB, 5120 * MB, 10240 * MB];
const colors = ["var(--accent)", "var(--proj-azul)", "var(--proj-laranja)", "var(--proj-violeta)"];

export type Usage = NonNullable<Awaited<ReturnType<typeof desktop.attachments.usage>>>;
export type Confirm = (options: { title: string; body: string; confirmLabel: string; danger?: boolean }) => Promise<boolean>;

export const serverName = (origin: string) => origin.replace(/^https:\/\//, "");

/** Uso do disco pelos anexos. Muda ao sincronizar e pelas ações desta tela. */
export function useAttachmentUsage(status: DesktopStatus) {
  const [usage, setUsage] = useState<Usage>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(true);
  const sequence = useRef(0);
  const reload = useCallback(async () => {
    const request = ++sequence.current;
    setLoading(true);
    try {
      const next = await desktop.attachments.usage();
      if (request === sequence.current) {
        setUsage(next);
        setError(undefined);
      }
    } catch (reason) {
      if (request === sequence.current) setError(reason);
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload();
    return () => { sequence.current++; };
  }, [reload, status]);
  return { usage, error, loading, reload };
}

export function AttachmentStorage({ status, usage, busy, perform, confirm }: {
  status: DesktopStatus; usage: Usage; busy: boolean; perform: (action: () => Promise<unknown>) => void; confirm: Confirm;
}) {
  const t = useT();
  const servers = status.servers.map(({ origin }, index) => (
    { origin, bytes: usage.servers.get(origin)?.bytes ?? 0, color: colors[index % colors.length] }
  ));
  const total = servers.reduce((sum, { bytes }) => sum + bytes, 0);
  const scale = Math.max(usage.limit, total, 1);
  const limitLabel = (bytes: number) => bytes ? formatBytes(bytes) : t("Não guardar");
  const summary = usage.limit ? t("{0} usados de {1}", [formatBytes(total), formatBytes(usage.limit)]) : t("{0} em uso", [formatBytes(total)]);

  const setLimit = (bytes: number) => perform(async () => {
    const excess = total - bytes;
    if (excess > 0 && !await confirm({
      title: bytes ? t("Reduzir o limite para {0}?", [formatBytes(bytes)]) : t("Não guardar cópias?"),
      body: `${t("Até {0} de cópias saem deste computador, começando pelas que você não abre há mais tempo.", [formatBytes(excess)])} ${
        t("Os arquivos continuam nos servidores. O que ainda não foi enviado fica aqui até chegar lá.")}`,
      confirmLabel: bytes ? t("Reduzir limite") : t("Não guardar"),
    })) return;
    await desktop.attachments.setLimit(bytes);
  });

  if (!servers.length && !status.hasLocal) return null;
  return (
    <SettingsGroup id="anexos-computador" title={t("Anexos neste computador")}>
      <div className="set-card">
        {servers.length > 0 && (
          <div className="set-row">
            <span className="set-text">
              <span className="set-label">{t("Cópias dos servidores")}</span>
              <span className="hint">{t("Abrem na hora e sem conexão. Quando o limite enche, as que você não abre há mais tempo saem.")}</span>
            </span>
            <MenuButton className="btn space-limit" label={t("Limite de disco: {0}", [limitLabel(usage.limit)])} title={t("Limite de disco")}
              note={usage.free === null ? undefined : t("Há {0} livres neste computador.", [formatBytes(usage.free)])}
              items={() => limits.map((bytes) => ({
                label: limitLabel(bytes), disabled: busy, onSelect: () => { if (bytes !== usage.limit) setLimit(bytes); },
                icon: bytes === usage.limit ? <IconCheck /> : <span className="space-unchecked" />,
              }))}>{limitLabel(usage.limit)}<IconChevronDown /></MenuButton>
            <div className="space-usage">
              <div className="space-bar" role="img" aria-label={summary}>
                {servers.map(({ origin, bytes, color }) => bytes > 0
                  && <span key={origin} style={{ width: `${bytes / scale * 100}%`, background: color }} />)}
              </div>
              <div className="space-legend">
                {servers.map(({ origin, bytes, color }) => (
                  <span key={origin}><i aria-hidden="true" style={{ background: color }} />{serverName(origin)}, {formatBytes(bytes)}</span>
                ))}
                <strong>{summary}</strong>
              </div>
            </div>
          </div>
        )}
        {status.hasLocal && (
          <div className="set-row space-setting">
            <span className="set-text">
              <span className="set-label">{t("Arquivos do espaço local")}</span>
              <span className="hint">{t("São os originais. Ficam fora do limite e nunca saem sozinhos.")}</span>
            </span>
            <span className="set-control">{formatBytes(usage.local)}</span>
          </div>
        )}
      </div>
    </SettingsGroup>
  );
}
