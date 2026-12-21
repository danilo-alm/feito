"use client";
import { useId, useRef, useState, type FormEvent } from "react";
import type { AdminAccount, AdminInvite } from "@feito/core/admin";
import { api, ApiFailure, errorMessage } from "../../client/api";
import {
  ADMIN_PATH, dayText, groupName, groupOf, isAdminQuery, lastSeenText, limitsOf, limitsSentence, NEAR_LIMIT, usedPercent, whenInSentence,
} from "../../client/admin";
import { formatBytes } from "../../client/attachments";
import { invalidate } from "../../client/store";
import { useApp } from "../../components/app";
import { IconChevronRight, IconLink, IconMail, IconMore, IconPlus, IconRefresh, IconSearch, IconTrash } from "../../components/icons";
import { useT } from "../../components/language";
import { SelectMenu } from "../../components/select-menu";
import { SettingsRow } from "../../components/settings";
import { Dialog, MenuButton, useIsMobile } from "../../components/ui";
import { Link } from "../../navigation";
import { AdminPage, Group, LinkDialog, Meter, SelectField, useAdminAction, useClock, type CreatedLink, type OverviewProps } from "./parts";

type Filter = "all" | "admins" | "near" | "disabled";
/** No celular, a busca só ajuda quando a lista passa de uma tela. */
const SEARCH_FROM = 9;

function Badges({ account }: { account: AdminAccount }) {
  const t = useT();
  return <>
    {account.admin && <span className="set-pill">{t("Admin")}</span>}
    {!account.enabled && <span className="adm-off">{t("Desativada")}</span>}
  </>;
}

export function AccountsPage({ overview }: OverviewProps) {
  const t = useT();
  const mobile = useIsMobile();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [inviting, setInviting] = useState(false);
  const [link, setLink] = useState<CreatedLink>();
  const filterId = useId();
  const text = search.trim().toLowerCase();
  const near = (account: AdminAccount) => {
    const { attachments, storageBytes } = limitsOf(overview, account);
    return attachments && (usedPercent(account.usage.bytes, storageBytes) ?? 0) >= NEAR_LIMIT;
  };
  const shown = overview.accounts.filter((account) => account.email.includes(text)
    && (filter === "all" || (filter === "admins" ? account.admin : filter === "disabled" ? !account.enabled : near(account))));
  const searchable = !mobile || overview.accounts.length >= SEARCH_FROM;
  const invite = <button type="button" className={`btn primary${mobile ? " lg adm-wide" : ""}`} onClick={() => setInviting(true)}>
    <IconPlus />{mobile ? t("Convidar pessoa") : t("Convidar")}
  </button>;
  return (
    <AdminPage title={t("Contas")} hint={t("Quem entra nesta instalação e quanto espaço usa.")}>
      <div className="set-panel adm-keep">
        {mobile && invite}
        {searchable && <div className="adm-bar">
          <label className="search-field adm-search">
            <IconSearch />
            <input type="search" placeholder={t("Buscar por e-mail")} aria-label={t("Buscar por e-mail")} autoComplete="off"
              value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <label htmlFor={filterId} className="sr-only">{t("Mostrar")}</label>
          <SelectMenu<Filter> id={filterId} label={t("Mostrar")} value={filter} onChange={setFilter} options={[
            { value: "all", label: t("Todas as contas") }, { value: "admins", label: t("Administram") },
            { value: "near", label: t("Perto do limite") }, { value: "disabled", label: t("Desativadas") },
          ]} />
          {!mobile && invite}
        </div>}
        {!shown.length ? <div className="set-card"><div className="set-row"><span className="hint" role="status">{t("Nenhuma conta encontrada.")}</span></div></div>
          : mobile ? <AccountList accounts={shown} overview={overview} /> : <AccountTable accounts={shown} overview={overview} near={near} />}
        <Invites overview={overview} onLink={setLink} />
      </div>
      <InviteDialog open={inviting} overview={overview} onClose={() => setInviting(false)}
        onCreated={(created) => { setInviting(false); setLink({ ...created, kind: "invite" }); }} />
      <LinkDialog link={link} onClose={() => setLink(undefined)} />
    </AdminPage>
  );
}

function useUsage(overview: OverviewProps["overview"]) {
  const t = useT();
  return (account: AdminAccount) => {
    const { attachments, storageBytes } = limitsOf(overview, account);
    return {
      attachments,
      percent: attachments ? usedPercent(account.usage.bytes, storageBytes) : undefined,
      used: formatBytes(account.usage.bytes),
      of: !attachments ? t("anexos desligados") : storageBytes === null ? t("sem limite") : t("de {0}", [formatBytes(storageBytes)]),
    };
  };
}

function AccountTable({ accounts, overview, near }: OverviewProps & { accounts: AdminAccount[]; near: (account: AdminAccount) => boolean }) {
  const t = useT();
  const clock = useClock();
  const usage = useUsage(overview);
  return (
    <table className="adm-table">
      <thead><tr>
        <th scope="col" style={{ width: "40%" }}>{t("Conta")}</th><th scope="col" style={{ width: "16%" }}>{t("Grupo")}</th>
        <th scope="col" style={{ width: "26%" }}>{t("Espaço dos anexos")}</th><th scope="col" style={{ width: "18%" }}>{t("Último acesso")}</th>
      </tr></thead>
      <tbody>
        {accounts.map((account) => {
          const { percent, used, of } = usage(account);
          return (
            <tr key={account.id}>
              <th scope="row">
                <Link className="adm-acc" href={`${ADMIN_PATH}/accounts/${account.id}`}><span className="adm-mail" title={account.email}>{account.email}</span><Badges account={account} /></Link>
              </th>
              <td className="adm-cut">{groupName(groupOf(overview, account).name)}</td>
              <td><div className="adm-use">
                <span><b>{used}</b> {of}</span>
                {!!percent && <Meter percent={percent} label={t("{0}% do espaço", [percent])} warn={near(account)} />}
              </div></td>
              <td>{lastSeenText(account.lastSeenAt, clock)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function AccountList({ accounts, overview }: OverviewProps & { accounts: AdminAccount[] }) {
  const usage = useUsage(overview);
  return (
    <ul className="set-card set-list">
      {accounts.map((account) => {
        const { attachments, used, of } = usage(account);
        return (
          <li key={account.id}>
            <Link className="set-row set-link" href={`${ADMIN_PATH}/accounts/${account.id}`}>
              <span className="set-text">
                <span className="set-label">{account.email}<Badges account={account} /></span>
                <span className="hint">{groupName(groupOf(overview, account).name)} · {used}{attachments ? " " : " · "}{of}</span>
              </span>
              <IconChevronRight className="set-chev" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Invites({ overview, onLink }: OverviewProps & { onLink: (link: CreatedLink) => void }) {
  const t = useT();
  const app = useApp();
  const act = useAdminAction();
  const mobile = useIsMobile();
  const clock = useClock();
  const closed = t("O cadastro é fechado: só entra quem recebe um convite. Aqui aparecem as contas e o espaço que usam, nunca as tarefas.");
  if (!overview.invites.length) return <p className="set-foot">{closed}</p>;

  const renew = async (invite: AdminInvite) => {
    const link = await app.run(() => api.admin.renewInvite(invite.id), { revalidate: isAdminQuery });
    if (link) onLink({ ...link, kind: "invite" });
  };
  const cancel = async (invite: AdminInvite) => {
    if (await app.confirm({
      title: invite.email ? t("Cancelar o convite de {0}?", [invite.email]) : t("Cancelar este convite?"),
      body: t("O link que você entregou deixa de funcionar."), confirmLabel: t("Cancelar convite"), danger: true,
    })) await act(() => api.admin.cancelInvite(invite.id), t("Convite cancelado"));
  };
  const hint = (invite: AdminInvite) => [
    ...invite.email ? [] : [t("Criado {0}", [whenInSentence(invite.createdAt, clock)])],
    ...mobile ? [] : [t("Grupo {0}", [groupName(groupOf(overview, invite).name)])],
    invite.expired ? t("venceu {0}", [whenInSentence(invite.expiresAt, clock).split(",")[0]]) : t("vale até {0}", [dayText(invite.expiresAt, clock)]),
  ].join(" · ");
  return (
    <Group title={t("Convites pendentes")} footer={closed}>
      <div className="set-card">
        {overview.invites.map((invite) => {
          const name = invite.email ?? t("Convite sem e-mail");
          return <SettingsRow key={invite.id} icon={invite.email ? <IconMail /> : <IconLink />} label={name} hint={hint(invite)}
            control={mobile ? (
              <MenuButton className="icon-btn" label={t("Ações de {0}", [name])} title={name} items={() => [
                { label: t("Gerar novo link"), icon: <IconRefresh />, onSelect: () => void renew(invite) },
                { label: t("Cancelar convite"), icon: <IconTrash />, danger: true, onSelect: () => void cancel(invite) },
              ]}><IconMore /></MenuButton>
            ) : <>
              <button type="button" className="btn ghost" onClick={() => void renew(invite)}>{t("Gerar novo link")}</button>
              <button type="button" className="btn ghost danger" onClick={() => void cancel(invite)}>{t("Cancelar")}</button>
            </>} />;
        })}
      </div>
    </Group>
  );
}

function InviteDialog({ open, overview, onClose, onCreated }: OverviewProps & {
  open: boolean; onClose: () => void; onCreated: (link: Awaited<ReturnType<typeof api.admin.createInvite>>) => void;
}) {
  const t = useT();
  const initial = overview.groups.find(({ isDefault }) => isDefault)!;
  const [email, setEmail] = useState("");
  const [groupId, setGroupId] = useState(initial.id);
  const [days, setDays] = useState<"1" | "7" | "30">("7");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const field = useRef<HTMLInputElement>(null);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) { setEmail(""); setGroupId(initial.id); setDays("7"); setError(undefined); }
  }
  const group = overview.groups.find(({ id }) => id === groupId) ?? initial;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (field.current && !field.current.checkValidity()) return setError(t("Confira o e-mail."));
    setBusy(true);
    setError(undefined);
    try {
      const link = await api.admin.createInvite({ email: email.trim() || null, groupId: group.id, days: Number(days) as 1 | 7 | 30 });
      onCreated(link);
    } catch (failure) {
      setError(failure instanceof ApiFailure && failure.code === "VALIDATION_FAILED" ? t("Confira o e-mail.") : errorMessage(failure));
    } finally {
      setBusy(false);
      void invalidate(isAdminQuery);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title={t("Convidar pessoa")} width={520} initialFocus={field}>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <div className="dialog-b adm-dialog">
          <div className="field">
            <label htmlFor="adm-invite-email">{t("E-mail")} <span className="mcp-optional">{t("(opcional)")}</span></label>
            <input ref={field} id="adm-invite-email" className="input" type="email" autoComplete="off" placeholder={t("pessoa@exemplo.org")}
              value={email} onChange={(event) => { setEmail(event.target.value); setError(undefined); }}
              aria-invalid={!!error} aria-describedby="adm-invite-hint" />
            <span id="adm-invite-hint" className={error ? "field-error" : "hint"} role={error ? "alert" : undefined}>
              {error ?? t("Se ficar vazio, a pessoa escolhe o e-mail e a senha ao abrir o link.")}
            </span>
          </div>
          <SelectField label={t("Grupo de limites")} value={group.id} onChange={setGroupId} hint={limitsSentence(group, overview.maxFileBytes)}
            options={overview.groups.map(({ id, name }) => ({ value: id, label: groupName(name) }))} />
          <SelectField label={t("O convite vale por")} value={days} onChange={setDays}
            options={[{ value: "1", label: t("1 dia") }, { value: "7", label: t("{0} dias", [7]) }, { value: "30", label: t("{0} dias", [30]) }]} />
        </div>
        <div className="dialog-f">
          <button type="button" className="btn ghost" onClick={onClose}>{t("Cancelar")}</button>
          <button type="submit" className="btn primary" disabled={busy}>{busy ? t("Aguarde…") : t("Criar convite")}</button>
        </div>
      </form>
    </Dialog>
  );
}
