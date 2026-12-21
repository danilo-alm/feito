"use client";
import { useId, useState, type ReactNode } from "react";
import type { AdminLink, AdminOverview } from "@feito/core/admin";
import { isAdminQuery, whenText, type Clock } from "../../client/admin";
import { useApp } from "../../components/app";
import { PageHeader } from "../../components/chrome";
import { IconAlert, IconChevronLeft } from "../../components/icons";
import { useT } from "../../components/language";
import { CopyBlock } from "../../components/mcp-keys";
import { SelectMenu, type SelectOption } from "../../components/select-menu";
import { Dialog, useIsMobile } from "../../components/ui";
import { useTitlebar } from "../../components/titlebar";
import { Link } from "../../navigation";

export function useClock(): Clock {
  const { reference, timezone, timeFormat } = useApp();
  return { reference, timezone, timeFormat };
}

/** Executa uma mudança e lê a administração de novo. Devolve se deu certo. */
export function useAdminAction() {
  const app = useApp();
  return async (action: () => Promise<unknown>, success?: string) =>
    await app.run(async () => { await action(); return true; }, { success, revalidate: isAdminQuery }) === true;
}

/** Cabeçalho das telas. Em telas largas, só as de dentro têm o botão de voltar; as quatro seções estão no menu ao lado. */
export function AdminPage({ title, plainTitle, hint, back, children }: {
  title: ReactNode; plainTitle?: string; hint?: ReactNode; back?: { href: string; label: string }; children: ReactNode;
}) {
  const mobile = useIsMobile();
  const titlebar = useTitlebar();
  const name = plainTitle ?? String(title);
  return (
    <>
      <PageHeader mobileTitle={name} back={back?.href ?? "/admin"} backLabel={back?.label} focus={false} />
      <div className="content">
        <div className="settings">
          <div className="page-h">
            {back && (!mobile || titlebar) && <Link className="btn ghost set-back" href={back.href}><IconChevronLeft />{back.label}</Link>}
            <h1 className="title adm-title">{title}</h1>
            {hint && !mobile && <p className="hint">{hint}</p>}
          </div>
          {children}
        </div>
      </div>
    </>
  );
}

export function Group({ title, action, footer, children }: { title: string; action?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="set-group" aria-labelledby={id}>
      {action ? <div className="mcp-sec-h"><h2 id={id} className="adm-h2">{title}</h2>{action}</div> : <h2 id={id}>{title}</h2>}
      {children}
      {footer && <p className="set-foot">{footer}</p>}
    </section>
  );
}

export function Switch({ id, label, checked, disabled, onChange }: {
  id?: string; label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  return <button id={id} type="button" role="switch" aria-checked={checked} aria-label={label} aria-busy={busy} disabled={disabled}
    className={`switch${checked ? " on" : ""}`} onClick={() => {
      if (busy) return;
      setBusy(true);
      void onChange(!checked).finally(() => setBusy(false));
    }} />;
}

export function SelectField<T extends string>({ label, hint, value, options, onChange }: {
  label: string; hint?: string; value: T; options: readonly SelectOption<T>[]; onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="field adm-field">
      <label htmlFor={id}>{label}</label>
      <SelectMenu id={id} label={label} value={value} options={options} onChange={onChange} fill />
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function Warning({ children }: { children: ReactNode }) {
  return <div className="mcp-warn" role="status"><IconAlert /><span>{children}</span></div>;
}

export function Meter({ percent, label, warn, big }: { percent: number; label?: string; warn?: boolean; big?: boolean }) {
  return <span className={`adm-meter${big ? " big" : ""}${warn ? " warn" : ""}`} role={label ? "img" : undefined} aria-label={label}>
    <span style={{ width: `${percent}%` }} />
  </span>;
}

export type CreatedLink = AdminLink & { kind: "invite" | "password" };

/** O link aparece uma vez só, aqui. O segredo vai depois do #, que o navegador não envia ao servidor. */
export function LinkDialog({ link, onClose }: { link: CreatedLink | undefined; onClose: () => void }) {
  const t = useT();
  const { account } = useApp();
  const clock = useClock();
  const [shown, setShown] = useState(link);
  if (link && link !== shown) setShown(link);
  const password = shown?.kind === "password";
  const url = shown ? `${account.server?.origin ?? ""}/${password ? "reset-password" : "invite"}#${shown.token}` : "";
  return (
    <Dialog open={!!link} onClose={onClose} width={520}
      title={!shown ? "" : password ? t("Link para {0}", [shown.email!]) : shown.email ? t("Convite para {0}", [shown.email]) : t("Convite criado")}
      footer={<button type="button" className="btn" onClick={onClose}>{t("Concluir")}</button>}>
      {shown && <div className="dialog-b adm-dialog">
        <p className="hint">{password ? t("Ao abrir, a pessoa escolhe uma nova senha. A atual vale até lá.")
          : shown.email ? t("Entregue este link à pessoa. Ela escolhe a própria senha ao abrir.")
          : t("Entregue este link à pessoa. Ela escolhe o e-mail e a senha ao abrir.")}</p>
        <Warning>{password ? t("Confirme que o pedido veio mesmo da pessoa. Quem tiver o link entra na conta.")
          : shown.email ? t("Copie agora. Depois de fechar, o link não aparece de novo.")
          : t("Copie agora. Depois de fechar, o link não aparece de novo. Quem abrir primeiro cria a conta.")}</Warning>
        <CopyBlock label={password ? t("Link de nova senha") : t("Link do convite")} text={url} primary />
        <p className="hint">{password
          ? t("Funciona uma vez e vale por 24 horas. No próximo acesso, a pessoa vê que você criou o link.")
          : t("Funciona uma vez e vale até {0}.", [whenText(shown.expiresAt, clock)])}</p>
      </div>}
    </Dialog>
  );
}

export type OverviewProps = { overview: AdminOverview };
