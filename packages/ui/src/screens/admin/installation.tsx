"use client";
import type { ReactNode } from "react";
import { backupLate, installationProblems, useAdminInstallation, whenInSentence, whenText } from "../../client/admin";
import { formatBytes } from "../../client/attachments";
import { IconArchive, IconCode, IconDownload, IconExternal, IconPaperclip, IconTable } from "../../components/icons";
import { useT } from "../../components/language";
import { SettingsRow } from "../../components/settings";
import { ReadFallback, useToast } from "../../components/ui";
import { AdminPage, Group, Meter, useClock, Warning, type OverviewProps } from "./parts";

export const RELEASES_URL = "https://github.com/danilo-alm/feito/releases";
export const GUIDE_URL = "https://github.com/danilo-alm/feito/blob/main/docs/03-operations.md";
/** Páginas de fora que o app do computador abre pelo navegador do sistema. */
export type ExternalPage = "releases" | "guide";
export type OpenExternal = (page: ExternalPage) => Promise<void>;

function ExternalLink({ page, url, open, children }: { page: ExternalPage; url: string; open?: OpenExternal; children: ReactNode }) {
  const t = useT();
  const toast = useToast();
  return open
    ? <button type="button" className="btn ghost" onClick={() => void open(page).catch(() => toast(t("Não foi possível abrir a página no navegador."), { bad: true }))}>{children}</button>
    : <a className="btn ghost" href={url} target="_blank" rel="noopener noreferrer">{children}</a>;
}

const TOP_ACCOUNTS = 5;

export function InstallationPage({ overview, openExternal }: OverviewProps & { openExternal?: OpenExternal }) {
  const t = useT();
  const clock = useClock();
  const read = useAdminInstallation();
  const { data } = read;
  const using = overview.accounts.filter(({ usage }) => usage.bytes > 0).sort((a, b) => b.usage.bytes - a.usage.bytes);
  const bytes = using.reduce((sum, { usage }) => sum + usage.bytes, 0);
  const count = using.reduce((sum, { usage }) => sum + usage.attachments, 0);
  const attachments = count === 1 ? t("1 anexo") : t("{0} anexos", [count]);
  const accounts = using.length === 1 ? t("1 conta") : t("{0} contas", [using.length]);

  const status = (ok: boolean, good: string, bad: string) => <span className={ok ? "set-pill" : "adm-warn"}>{ok ? good : bad}</span>;
  const problems = data ? installationProblems(data) : 0;
  const late = !!data && backupLate(data.backupAt);
  const lateDays = data?.backupAt ? Math.floor((Date.now() - Date.parse(data.backupAt)) / 86_400_000) : 0;
  const release = data?.release;
  return (
    <AdminPage title={t("Instalação")} hint={t("Versão, serviços e espaço do servidor.")}>
      <div className="set-panel adm-keep">
        {!data ? <ReadFallback error={read.error} loading={read.loading} onRetry={() => void read.reload()} /> : <>
          {problems > 0 && <Warning>
            <b>{problems === 1 ? t("1 item precisa de atenção.") : t("{0} itens precisam de atenção.", [problems])}</b>{" "}
            {data.storage ? t("O app continua funcionando, mas não há uma cópia recente dos dados.")
              : t("O app continua funcionando, mas anexos não abrem nem são enviados agora.")}
          </Warning>}
          <Group title="Feito">
            <div className="set-card">
              <SettingsRow icon={<IconDownload />} label={t("Versão {0}", [data.version])}
                hint={!release ? t("Não foi possível verificar se há uma mais nova.")
                  : release.newer ? t("A {0} está disponível. A atualização é feita no servidor.", [release.version])
                  : t("É a mais recente. Verificado {0}.", [whenInSentence(release.checkedAt, clock)])}
                control={release && (release.newer ? <ExternalLink page="releases" url={RELEASES_URL} open={openExternal}>{t("Ver novidades")}</ExternalLink>
                  : <span className="set-pill">{t("Atualizado")}</span>)} />
            </div>
          </Group>
          <Group title={t("Serviços")}>
            <div className="set-card">
              <SettingsRow icon={<IconTable />} label={t("Banco de dados")} hint={`PostgreSQL ${data.database.version}, ${formatBytes(data.database.bytes)}.`}
                control={status(true, t("Funcionando"), "")} />
              <SettingsRow icon={<IconPaperclip />} label={t("Armazenamento dos anexos")}
                hint={data.storage ? t("Garage, respondendo.") : t("Sem resposta agora. Confira o serviço garage no servidor.")}
                control={status(data.storage, t("Funcionando"), t("Sem resposta"))} />
              <SettingsRow icon={<IconArchive />} label={t("Backup")}
                hint={!data.backupAt ? t("Nenhum registrado. O guia mostra como ligar o serviço de backup.")
                  : late ? t("O último terminou há {0} dias, em {1}.", [lateDays, whenText(data.backupAt, clock)])
                  : t("O último terminou {0}.", [whenInSentence(data.backupAt, clock)])}
                control={data.backupAt ? status(!late, t("Em dia"), t("Atrasado")) : <span className="adm-off">{t("Desligado")}</span>} />
            </div>
          </Group>
          {using.length > 0 && <Group title={t("Espaço dos anexos")}>
            <div className="set-card">
              <div className="stor-summary">
                <p className="stor-total"><strong>{formatBytes(bytes)}</strong><span className="hint">{t("em {0} de {1}", [attachments, accounts])}</span></p>
                <ul className="adm-top">
                  {using.slice(0, TOP_ACCOUNTS).map(({ id, email, usage }) => <li key={id}>
                    <span className="adm-mail" title={email}>{email}</span><Meter big percent={usage.bytes / using[0].usage.bytes * 100} /><b>{formatBytes(usage.bytes)}</b>
                  </li>)}
                </ul>
              </div>
            </div>
          </Group>}
        </>}
        <Group title={t("Só pelo terminal")}>
          <div className="set-card">
            <SettingsRow icon={<IconCode />} label={t("Chaves, restauração e segredos")} hint={t("Ficam fora do painel porque um erro ali pode ser irreversível.")}
              control={<ExternalLink page="guide" url={GUIDE_URL} open={openExternal}><IconExternal />{t("Ver o guia")}</ExternalLink>} />
          </div>
        </Group>
      </div>
    </AdminPage>
  );
}
