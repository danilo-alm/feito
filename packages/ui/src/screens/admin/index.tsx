"use client";
import { useEffect, useLayoutEffect, useState, type FormEvent } from "react";
import { api, ApiFailure, errorMessage } from "../../client/api";
import { ADMIN_PATH, groupName, installationProblems, isAdminQuery, useAdminInstallation, useAdminOverview } from "../../client/admin";
import { invalidate } from "../../client/store";
import { serverHost } from "../../components/admin-sidebar";
import { useApp } from "../../components/app";
import { PageHeader } from "../../components/chrome";
import { IconChevronLeft, IconChevronRight, IconClock, IconMonitor, IconSliders, IconUser, Logo } from "../../components/icons";
import { useT } from "../../components/language";
import { SettingsLinkRow } from "../../components/settings";
import { Dialog, ReadFallback, useIsMobile } from "../../components/ui";
import { Link, usePathname, useRouter } from "../../navigation";
import { AccountPage } from "./account";
import { AccountsPage } from "./accounts";
import { HistoryPage } from "./history";
import { InstallationPage, type OpenExternal } from "./installation";
import { GroupPage, LimitsPage } from "./limits";
import type { OverviewProps } from "./parts";

const code = (error: unknown) => error instanceof ApiFailure ? error.code : undefined;

/**
 * Administração da instalação, no web e no app do computador. O servidor confere a função e a senha em cada pedido;
 * aqui só se escolhe o que mostrar.
 */
export function AdminScreen({ openExternal }: { openExternal?: OpenExternal }) {
  const t = useT();
  const { account } = useApp();
  const router = useRouter();
  const overview = useAdminOverview(!!account.server);
  // Ao sair, nada da administração continua na memória: ao voltar com a senha vencida, aparece só a confirmação.
  useEffect(() => () => { window.setTimeout(() => void invalidate(isAdminQuery)); }, []);

  const locked = code(overview.error) === "ADMIN_LOCKED";
  if (!account.server) return <Unavailable text={t("Conecte-se ao servidor para administrar a instalação.")} />;
  if (code(overview.error) === "ADMIN_REQUIRED") return <Unavailable text={t("Esta conta não administra a instalação.")} />;
  if (!overview.data) {
    if (locked) return <Gate />;
    return <>
      <PageHeader back="/browse" focus={false} />
      <div className="content"><div className="settings"><ReadFallback error={overview.error} loading={overview.loading} onRetry={() => void overview.reload()} /></div></div>
    </>;
  }
  return <>
    <Section overview={overview.data} openExternal={openExternal} />
    {/* A senha venceu com uma tela aberta: ela é pedida por cima, sem perder o que estava sendo editado. */}
    <Dialog open={locked} onClose={() => router.push("/today")} closeLabel={t("Voltar às tarefas")} title={t("Confirme sua senha")} width={440}>
      <div className="dialog-b"><UnlockForm /></div>
    </Dialog>
  </>;
}

function Section({ overview, openExternal }: OverviewProps & { openExternal?: OpenExternal }) {
  const mobile = useIsMobile();
  const pathname = usePathname();
  const [section, id] = pathname.slice(ADMIN_PATH.length + 1).split("/");
  // Uma lista longa não pode abrir a página seguinte já no fim, onde fica a exclusão.
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  if (!section && mobile) return <SectionList overview={overview} />;
  if (section === "limits") return id ? <GroupPage overview={overview} id={id} /> : <LimitsPage overview={overview} />;
  if (section === "history") return <HistoryPage />;
  if (section === "installation") return <InstallationPage overview={overview} openExternal={openExternal} />;
  return id ? <AccountPage overview={overview} id={id} /> : <AccountsPage overview={overview} />;
}

function Unavailable({ text }: { text: string }) {
  const t = useT();
  return <>
    <PageHeader mobileTitle={t("Administração")} back="/browse" focus={false} />
    <div className="content"><div className="settings">
      <div className="page-h"><h1 className="title">{t("Administração")}</h1><p className="hint">{text}</p></div>
      <div><Link className="btn" href="/today">{t("Voltar às tarefas")}</Link></div>
    </div></div>
  </>;
}

/** No celular, as seções são a primeira tela, no lugar do menu lateral. */
function SectionList({ overview }: OverviewProps) {
  const t = useT();
  const { account } = useApp();
  const installation = useAdminInstallation().data;
  const problems = installation && installationProblems(installation);
  const groups = overview.groups.length;
  const rows = [
    { path: "accounts", icon: <IconUser />, label: t("Contas"), value: String(overview.accounts.length) },
    { path: "limits", icon: <IconSliders />, label: t("Limites"), value: groups === 1 ? groupName(overview.groups[0].name) : t("{0} grupos", [groups]) },
    { path: "history", icon: <IconClock />, label: t("Histórico") },
    { path: "installation", icon: <IconMonitor />, label: t("Instalação"), value: problems === undefined ? undefined : problems ? t("Precisa de atenção") : t("Tudo certo") },
  ];
  return <>
    <PageHeader mobileTitle={t("Administração")} back="/browse" focus={false} />
    <div className="content"><div className="settings">
      <div className="page-h"><h1 className="title">{t("Administração")}</h1></div>
      <ul className="set-card set-list">
        {rows.map(({ path, icon, label, value }) => <li key={path}>
          <SettingsLinkRow href={`${ADMIN_PATH}/${path}`} icon={icon} label={label}
            trailing={<>{value && <span className="set-value">{value}</span>}<IconChevronRight className="set-chev" /></>} />
        </li>)}
      </ul>
      <p className="set-foot">{serverHost(account.server?.origin)} · {t("Versão {0}", [overview.version])}</p>
    </div></div>
  </>;
}

function Gate() {
  const t = useT();
  const { account } = useApp();
  return (
    <div className="adm-auth">
      <Link className="btn ghost adm-leave" href="/today"><IconChevronLeft />{t("Voltar às tarefas")}</Link>
      <div className="adm-auth-in">
        <div className="adm-auth-h">
          <span className="adm-logo"><Logo size={48} /></span>
          <h1>{t("Confirme sua senha")}</h1>
          <p className="sub">{account.server?.here === "computer" ? t("A administração fica aberta por 15 minutos neste computador.")
            : t("A administração fica aberta por 15 minutos neste navegador.")}</p>
        </div>
        <div className="panel adm-form"><UnlockForm /></div>
      </div>
    </div>
  );
}

function UnlockForm() {
  const t = useT();
  const { me } = useApp();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.admin.unlock(password);
      await invalidate(isAdminQuery);
    } catch (failure) {
      setPassword("");
      setError(code(failure) === "INVALID_CREDENTIALS" ? t("Senha incorreta.")
        : code(failure) === "RATE_LIMITED" ? t("Muitas tentativas. Aguarde alguns minutos e tente de novo.") : errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="adm-unlock" onSubmit={(event) => void submit(event)} noValidate>
      <input type="email" autoComplete="username" value={me.user.email} readOnly hidden />
      <div className="field">
        <label htmlFor="adm-password">{t("Senha de {0}", [me.user.email])}</label>
        <input id="adm-password" className="input" type="password" autoComplete="current-password" autoFocus value={password}
          onChange={(event) => setPassword(event.target.value)} aria-invalid={!!error} aria-describedby={error ? "adm-password-error" : undefined} />
        {error && <span id="adm-password-error" className="field-error" role="alert">{error}</span>}
      </div>
      <button type="submit" className="btn primary lg adm-wide" disabled={busy || !password}>{busy ? t("Aguarde…") : t("Abrir a administração")}</button>
    </form>
  );
}
