"use client";
import { useRef, useState } from "react";
import { ACCOUNT_EVENTS_PAGE, type AdminAccount, type AdminAccountDetail, type AdminEvent, type AdminEventPage, type LimitOverrides } from "@feito/core/admin";
import { api } from "../../client/api";
import {
  accountEventText, actorText, ADMIN_PATH, dayText, groupName, groupOf, isAdminQuery, isNow, limitsOf, limitsSentence, NEAR_LIMIT,
  overridesText, usedPercent, whenInSentence, whenText,
} from "../../client/admin";
import { formatBytes } from "../../client/attachments";
import { useQuery } from "../../client/store";
import { useApp } from "../../components/app";
import { IconBan, IconChevronLeft, IconChevronRight, IconEdit, IconKey, IconLock, IconMonitor, IconSliders, IconTrash } from "../../components/icons";
import { useT } from "../../components/language";
import { SelectMenu } from "../../components/select-menu";
import { SettingsRow } from "../../components/settings";
import { Dialog, ReadFallback, useIsMobile } from "../../components/ui";
import { useRouter } from "../../navigation";
import { eventIcon } from "./history";
import { fileOptions, sizeOf, storageOptions } from "./limits";
import { AdminPage, Group, LinkDialog, Switch, useAdminAction, useClock, type CreatedLink, type OverviewProps } from "./parts";

type Open = "overrides" | "disable" | "remove" | "events";

export function AccountPage({ overview, id }: OverviewProps & { id: string }) {
  const t = useT();
  const account = overview.accounts.find((item) => item.id === id);
  const back = { href: `${ADMIN_PATH}/accounts`, label: t("Contas") };
  if (!account) return <AdminPage title={t("Conta não encontrada")} back={back}><p className="hint">{t("Ela pode ter sido excluída.")}</p></AdminPage>;
  return <Account key={id} overview={overview} account={account} back={back} />;
}

function Account({ overview, account, back }: OverviewProps & { account: AdminAccount; back: { href: string; label: string } }) {
  const t = useT();
  const app = useApp();
  const act = useAdminAction();
  const mobile = useIsMobile();
  const clock = useClock();
  const detail = useQuery<AdminAccountDetail>(`admin:account:${account.id}`, () => api.admin.account(account.id));
  const [open, setOpen] = useState<Open>();
  const [link, setLink] = useState<CreatedLink>();
  const close = () => setOpen(undefined);

  const { email, enabled, admin, usage } = account;
  const own = app.me.user.id === account.id;
  const onlyAdmin = admin && overview.accounts.filter((item) => item.admin && item.enabled).length === 1;
  const group = groupOf(overview, account);
  const limits = limitsOf(overview, account);
  const seen = !account.lastSeenAt ? t("Ainda não entrou.")
    : isNow(account.lastSeenAt) ? t("Último acesso agora.") : t("Último acesso {0}.", [whenInSentence(account.lastSeenAt, clock)]);
  const created = account.createdBy
    ? t("Conta criada em {0} por {1}.", [dayText(account.createdAt, clock, true), account.createdBy])
    : t("Conta criada em {0}.", [dayText(account.createdAt, clock, true)]);

  const sessions = detail.data && [
    detail.data.sessions === 1 ? t("1 sessão") : t("{0} sessões", [detail.data.sessions]),
    detail.data.mcpKeys === 1 ? t("1 chave MCP") : t("{0} chaves MCP", [detail.data.mcpKeys]),
  ];
  const connected = !!detail.data && detail.data.sessions + detail.data.mcpKeys > 0;
  const signOut = async () => {
    if (await app.confirm({
      title: t("Encerrar as sessões de {0}?", [email]), body: t("Todos os aparelhos e assistentes desconectam. A pessoa entra de novo com a mesma senha."),
      confirmLabel: t("Encerrar"), danger: true,
    })) await act(() => api.admin.signOutAccount(account.id), t("Sessões encerradas"));
  };
  const grant = async (next: boolean) => {
    if (await app.confirm(next ? {
      title: t("{0} vai administrar?", [email]), body: t("Essa pessoa poderá ver todas as contas, mudar limites, excluir contas e tirar a sua função."),
      confirmLabel: t("Permitir"),
    } : {
      title: own ? t("Deixar de administrar?") : t("{0} deixa de administrar?", [email]),
      body: own ? t("Você perde o acesso a esta área agora.") : t("A conta continua, sem acesso a esta área."), confirmLabel: t("Confirmar"), danger: true,
    })) await act(() => api.admin.editAccount(account.id, { admin: next }));
  };
  const events = detail.data?.events ?? [];

  return (
    <AdminPage back={back} plainTitle={email} hint={own ? `${t("Esta é a sua conta.")} ${seen}` : `${created} ${seen}`}
      title={<>{email}{admin && <span className="set-pill">{t("Admin")}</span>}{!enabled && <span className="adm-off">{t("Desativada")}</span>}</>}>
      <div className="adm-stack set-panel adm-keep">
        <Group title={t("Uso")}><div className="set-card"><Usage account={account} limit={limits.attachments ? limits.storageBytes : undefined} /></div></Group>
        <Group title={t("Limites")}>
          <div className="set-card">
            <SettingsRow icon={<IconSliders />} label={t("Grupo")} labelFor="adm-account-group" hint={mobile ? undefined : limitsSentence(group, overview.maxFileBytes)}
              control={<SelectMenu id="adm-account-group" label={t("Grupo")} value={group.id}
                options={overview.groups.map(({ id, name }) => ({ value: id, label: groupName(name) }))}
                onChange={async (groupId) => { await act(() => api.admin.editAccount(account.id, { groupId }), t("Grupo da conta alterado")); }} />} />
            <SettingsRow icon={<IconEdit />} label={mobile ? t("Exceções") : t("Exceções desta conta")}
              hint={overridesText(group, account) ?? t("Nenhuma. Valem os limites do grupo.")}
              control={<button type="button" className="btn" onClick={() => setOpen("overrides")}>{t("Editar…")}</button>} />
          </div>
        </Group>
        <Group title={t("Acesso")} footer={own ? t("A senha e as sessões da sua conta ficam na página Conta. Se perder o acesso, use o terminal do servidor.") : undefined}>
          <div className="set-card">
            {!own && <>
              <SettingsRow icon={<IconKey />} label={t("Redefinir senha")}
                hint={!enabled ? t("Reative a conta antes.") : mobile ? t("Link de uso único") : t("Gera um link de uso único para você entregar.")}
                control={<button type="button" className="btn" disabled={!enabled} onClick={async () => {
                  const created = await app.run(() => api.admin.createPasswordLink(account.id), { revalidate: isAdminQuery });
                  if (created) setLink({ ...created, kind: "password" });
                }}>{t("Gerar link…")}</button>} />
              <SettingsRow icon={<IconMonitor />} label={t("Sessões abertas")}
                hint={!sessions ? detail.error ? t("Não foi possível carregar.") : t("Carregando…")
                  : !connected ? t("Nenhuma sessão nem chave MCP.")
                  : mobile ? t("{0} e {1}", sessions) : t("{0} e {1}. Encerrar desconecta todas.", sessions)}
                control={<button type="button" className="btn" disabled={!connected} onClick={() => void signOut()}>{t("Encerrar")}</button>} />
            </>}
            <SettingsRow icon={<IconLock />} label={t("Administra esta instalação")}
              hint={onlyAdmin ? own ? t("Você é a única pessoa que administra. Promova outra conta antes de sair.") : t("É a única conta que administra. Promova outra antes.")
                : !enabled ? t("Reative a conta antes.") : mobile ? undefined : t("Pode gerenciar contas, limites e ver o estado do servidor.")}
              control={<Switch label={t("Administra esta instalação")} checked={admin} disabled={onlyAdmin || (!admin && !enabled)} onChange={grant} />} />
          </div>
        </Group>
        <Group title={t("Atividade desta conta")} action={(detail.data?.eventCount ?? 0) > events.length
          && <button type="button" className="btn ghost" onClick={() => setOpen("events")}>{t("Ver toda a atividade")}</button>}>
          <div className="set-card">
            {!detail.data ? <ReadFallback error={detail.error} loading={detail.loading} onRetry={() => void detail.reload()} />
              : events.length ? events.map((event) => <SettingsRow key={event.id} icon={eventIcon(event.action)} label={accountEventText(event)}
                  hint={`${actorText(event)} · ${whenText(event.at, clock)}`} />)
              : <div className="set-row"><span className="hint">{t("Nada registrado ainda.")}</span></div>}
          </div>
        </Group>
        <Group title={t("Encerrar")}>
          <div className="set-card">
            {enabled ? (
              <SettingsRow icon={<IconBan />} label={t("Desativar conta")}
                hint={onlyAdmin ? t("Indisponível para a única conta que administra.") : mobile ? t("Guarda tudo") : t("A pessoa deixa de entrar, e tudo fica guardado até você reativar.")}
                control={<button type="button" className="btn" disabled={onlyAdmin} onClick={() => setOpen("disable")}>{t("Desativar…")}</button>} />
            ) : (
              <SettingsRow icon={<IconBan />} label={t("Conta desativada")} hint={t("A pessoa não entra. As tarefas e os anexos estão guardados.")}
                control={<button type="button" className="btn" onClick={() => void act(() => api.admin.editAccount(account.id, { enabled: true }), t("Conta reativada"))}>{t("Reativar")}</button>} />
            )}
            <SettingsRow icon={<IconTrash />} tone={onlyAdmin ? undefined : "danger"} label={t("Excluir conta")}
              hint={onlyAdmin ? t("Indisponível para a única conta que administra.") : mobile ? t("Não dá para desfazer") : t("Apaga as tarefas, os projetos e os anexos. Não dá para desfazer.")}
              control={<button type="button" className="btn danger" disabled={onlyAdmin} onClick={() => setOpen("remove")}>{t("Excluir…")}</button>} />
          </div>
        </Group>
      </div>
      <LinkDialog link={link} onClose={() => setLink(undefined)} />
      <OverridesDialog open={open === "overrides"} overview={overview} account={account} onClose={close} />
      <DisableDialog open={open === "disable"} account={account} onClose={close} />
      <RemoveDialog open={open === "remove"} account={account} mcpKeys={detail.data?.mcpKeys ?? 0} onClose={close} />
      <EventsDialog open={open === "events"} account={account} onClose={close} />
    </AdminPage>
  );
}

function Usage({ account: { usage }, limit }: { account: AdminAccount; /** Ausente com os anexos desligados. */ limit: number | null | undefined }) {
  const t = useT();
  const count = usage.attachments === 1 ? t("1 anexo") : t("{0} anexos", [usage.attachments]);
  const percent = limit ? usedPercent(usage.bytes, limit) : undefined;
  return (
    <div className="stor-summary">
      <p className="stor-total"><strong>{formatBytes(usage.bytes)}</strong><span className="hint">
        {limit === undefined ? t("anexos desligados, {0} guardados", [count]) : limit === null ? t("sem limite de espaço, em {0}", [count])
          : t("de {0}, em {1}", [formatBytes(limit), count])}
      </span></p>
      {percent !== undefined && <div className="stor-bar" role="img" aria-label={t("{0}% do espaço", [percent])}>
        {percent > 0 && <span className={percent >= NEAR_LIMIT ? "stor-completed" : "stor-open"} style={{ width: `${percent}%` }} />}
      </div>}
    </div>
  );
}

const FOLLOW = "follow";

function OverridesDialog({ open, overview, account, onClose }: OverviewProps & { open: boolean; account: AdminAccount; onClose: () => void }) {
  const t = useT();
  const act = useAdminAction();
  const [draft, setDraft] = useState<LimitOverrides>(account.overrides);
  const [wasOpen, setWasOpen] = useState(open);
  const [busy, setBusy] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDraft(account.overrides);
  }
  const group = groupOf(overview, account);
  const follow = { value: FOLLOW, label: t("Seguir o grupo") };
  const set = <K extends keyof LimitOverrides>(key: K, value: LimitOverrides[K] | typeof FOLLOW) => setDraft((current) => {
    const { [key]: _, ...rest } = current;
    return value === FOLLOW ? rest : { ...rest, [key]: value };
  });
  const line = (key: keyof LimitOverrides, label: string, own: string, value: string, options: { value: string; label: string }[], onChange: (value: string) => void) => (
    <div className="adm-lim">
      <span className="set-text"><label htmlFor={`adm-over-${key}`} className="set-label">{label}</label><span className="hint">{t("Do grupo: {0}", [own])}</span></span>
      <SelectMenu id={`adm-over-${key}`} label={label} value={value} options={[follow, ...options]} onChange={onChange} />
    </div>
  );
  const choice = (key: "attachments" | "mcp" | "publicLinks", label: string, yes: string, no: string) => line(key, label, group[key] ? yes : no,
    draft[key] === undefined ? FOLLOW : draft[key] ? "yes" : "no", [{ value: "yes", label: t("Permitir") }, { value: "no", label: t("Bloquear") }],
    (value) => set(key, value === FOLLOW ? FOLLOW : value === "yes"));
  const size = (key: "storageBytes" | "fileBytes", label: string, options: { value: string; label: string }[], own: string) => line(key, label, own,
    draft[key] === undefined ? FOLLOW : String(draft[key]), options, (value) => set(key, value === FOLLOW ? FOLLOW : sizeOf(value)));
  const max = overview.maxFileBytes;
  const save = async () => {
    setBusy(true);
    if (await act(() => api.admin.editAccount(account.id, { overrides: draft }), t("Exceções salvas"))) onClose();
    setBusy(false);
  };
  return (
    <Dialog open={open} onClose={onClose} title={t("Exceções de {0}", [account.email])} width={560} footer={<>
      <button type="button" className="btn ghost" disabled={!Object.keys(draft).length} onClick={() => setDraft({})}>{t("Limpar exceções")}</button>
      <span style={{ flex: 1 }} />
      <button type="button" className="btn ghost" onClick={onClose}>{t("Cancelar")}</button>
      <button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>{t("Salvar")}</button>
    </>}>
      <div className="dialog-b adm-dialog">
        <p className="hint">{t("Só o que você mudar aqui deixa de seguir o grupo {0}.", [groupName(group.name)])}</p>
        <div className="adm-lims">
          {choice("attachments", t("Anexos"), t("permitidos"), t("desligados"))}
          {size("storageBytes", t("Espaço total"), storageOptions(t, draft.storageBytes), group.storageBytes === null ? t("sem limite") : formatBytes(group.storageBytes))}
          {size("fileBytes", t("Tamanho por arquivo"), fileOptions(max, draft.fileBytes), formatBytes(Math.min(group.fileBytes ?? max, max)))}
          {choice("mcp", "MCP", t("permitido"), t("bloqueado"))}
          {choice("publicLinks", t("Links públicos"), t("permitidos"), t("bloqueados"))}
        </div>
      </div>
    </Dialog>
  );
}

function DisableDialog({ open, account, onClose }: { open: boolean; account: AdminAccount; onClose: () => void }) {
  const t = useT();
  const act = useAdminAction();
  const cancel = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onClose={onClose} title={t("Desativar {0}?", [account.email])} width={440} initialFocus={cancel} footer={<>
      <button ref={cancel} type="button" className="btn ghost" onClick={onClose}>{t("Cancelar")}</button>
      <button type="button" className="btn danger" disabled={busy} onClick={async () => {
        setBusy(true);
        if (await act(() => api.admin.editAccount(account.id, { enabled: false }), t("Conta desativada"))) onClose();
        setBusy(false);
      }}>{t("Desativar")}</button>
    </>}>
      <div className="dialog-b adm-dialog">
        <p>{t("A pessoa sai de todos os aparelhos e não consegue entrar. As tarefas e os anexos ficam guardados e continuam ocupando espaço.")}</p>
        <p className="hint">{t("Dá para reativar quando quiser.")}</p>
      </div>
    </Dialog>
  );
}

function RemoveDialog({ open, account, mcpKeys, onClose }: { open: boolean; account: AdminAccount; mcpKeys: number; onClose: () => void }) {
  const t = useT();
  const act = useAdminAction();
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setTyped("");
  }
  const { email, usage } = account;
  const confirmed = typed.trim().toLowerCase() === email;
  const remove = async () => {
    if (!confirmed || busy) return;
    setBusy(true);
    if (await act(() => api.admin.removeAccount(account.id), t("Conta excluída"))) {
      onClose();
      router.replace(`${ADMIN_PATH}/accounts`);
    }
    setBusy(false);
  };
  return (
    <Dialog open={open} onClose={() => { if (!busy) onClose(); }} title={t("Excluir {0}?", [email])} width={480}>
      <form onSubmit={(event) => { event.preventDefault(); void remove(); }}>
        <div className="dialog-b adm-dialog">
          <p>{t("Saem do servidor, sem volta:")}</p>
          <ul className="stor-list">
            <li><span className="stor-name">{t("Tarefas, projetos e etiquetas")}</span><span className="stor-size">{t("tudo")}</span></li>
            <li><span className="stor-name">{usage.attachments === 1 ? t("1 anexo") : t("{0} anexos", [usage.attachments])}</span><span className="stor-size">{formatBytes(usage.bytes)}</span></li>
            <li><span className="stor-name">{t("Links públicos e chaves MCP")}</span><span className="stor-size">{usage.publicLinks + mcpKeys}</span></li>
          </ul>
          <p className="hint">{t("Se a pessoa quiser guardar algo, peça que exporte antes. Backups antigos ainda têm uma cópia até vencerem.")}</p>
          <div className="field">
            <label htmlFor="adm-remove">{t("Digite {0} para confirmar", [email])}</label>
            <input id="adm-remove" className="input" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={email} value={typed} disabled={busy}
              onChange={(event) => setTyped(event.target.value)} />
          </div>
        </div>
        <div className="dialog-f">
          <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>{t("Cancelar")}</button>
          <button type="submit" className="btn danger" disabled={!confirmed || busy}>{busy ? t("Excluindo…") : t("Excluir conta")}</button>
        </div>
      </form>
    </Dialog>
  );
}

function EventsDialog({ open, account, onClose }: { open: boolean; account: AdminAccount; onClose: () => void }) {
  const t = useT();
  const clock = useClock();
  const [page, setPage] = useState(1);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setPage(1);
  }
  const read = useQuery<AdminEventPage>(open ? `admin:events:${account.id}:${page}` : null, () => api.admin.accountEvents(account.id, page));
  // A página anterior fica na tela até a próxima chegar, para a lista não piscar.
  const [last, setLast] = useState<{ page: number; data: AdminEventPage }>();
  if (read.data && read.data !== last?.data) setLast({ page, data: read.data });
  const shown = read.data ? { page, data: read.data } : last;
  const total = shown?.data.total ?? 0;
  const first = shown ? (shown.page - 1) * ACCOUNT_EVENTS_PAGE + 1 : 0;
  return (
    <Dialog open={open} onClose={onClose} title={t("Atividade de {0}", [account.email])} width={560} footer={<>
      <span className="hint adm-range" role="status">{shown && t("{0} a {1} de {2}", [first, Math.min(first + ACCOUNT_EVENTS_PAGE - 1, total), total])}</span>
      <button type="button" className="btn" disabled={page === 1} onClick={() => setPage(page - 1)}><IconChevronLeft />{t("Anterior")}</button>
      <button type="button" className="btn" disabled={page * ACCOUNT_EVENTS_PAGE >= total} onClick={() => setPage(page + 1)}>{t("Próxima")}<IconChevronRight /></button>
    </>}>
      <div className="dialog-b adm-events" aria-busy={!read.data}>
        {!shown || read.error ? <ReadFallback error={read.error} loading={read.loading} onRetry={() => void read.reload()} />
          : <div className="set-card">{shown.data.events.map((event: AdminEvent) => (
              <div key={event.id} className="set-row">
                <span className="set-text"><span className="set-label">{accountEventText(event)}</span><span className="hint">{actorText(event)}</span></span>
                <span className="adm-time">{whenText(event.at, clock)}</span>
              </div>
            ))}</div>}
      </div>
    </Dialog>
  );
}
