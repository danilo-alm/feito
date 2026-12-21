"use client";
import { useState, type FormEvent } from "react";
import type { LimitGroup } from "@feito/core/admin";
import { api, errorMessage } from "../../client/api";
import {
  accountsOver, ADMIN_PATH, FILE_SIZES, groupName, groupOf, isAdminQuery, limitsLine, limitsOf, STORAGE_SIZES,
} from "../../client/admin";
import { formatBytes } from "../../client/attachments";
import { invalidate } from "../../client/store";
import { useApp } from "../../components/app";
import { IconArchive, IconChevronRight, IconFile, IconLink, IconPaperclip, IconPlus, IconShare, IconSliders, IconText, IconTrash, IconUser } from "../../components/icons";
import { useT } from "../../components/language";
import { SelectMenu } from "../../components/select-menu";
import { SettingsLinkRow, SettingsRow } from "../../components/settings";
import { Dialog, useIsMobile } from "../../components/ui";
import { useRouter } from "../../navigation";
import { AdminPage, Group, SelectField, Switch, useAdminAction, type OverviewProps } from "./parts";

type T = ReturnType<typeof useT>;

/** O valor de um campo de tamanho. "null" é sem limite, ou o máximo do servidor. */
export const sizeOf = (value: string) => value === "null" ? null : Number(value);

const withCurrent = (sizes: number[], current: number | null | undefined) =>
  [...new Set(current ? [...sizes, current] : sizes)].sort((a, b) => a - b).map((size) => ({ value: String(size), label: formatBytes(size) }));

export const storageOptions = (t: T, current?: number | null) =>
  [...withCurrent(STORAGE_SIZES, current), { value: "null", label: t("Sem limite") }];
/** Nenhuma opção passa do máximo do servidor, que é também o que vale sem um limite próprio. */
export const fileOptions = (max: number, current?: number | null) =>
  [...withCurrent(FILE_SIZES.filter((size) => size < max), current && current < max ? current : null), { value: "null", label: formatBytes(max) }];
const fileValue = (bytes: number | null, max: number) => String(bytes !== null && bytes < max ? bytes : null);

const accountsLabel = (t: T, count: number) => count === 1 ? t("1 conta") : t("{0} contas", [count]);
const membersOf = ({ accounts }: OverviewProps["overview"], group: LimitGroup) => accounts.filter(({ groupId }) => groupId === group.id);

export function LimitsPage({ overview }: OverviewProps) {
  const t = useT();
  const act = useAdminAction();
  const [creating, setCreating] = useState(false);
  const initial = overview.groups.find(({ isDefault }) => isDefault)!;
  return (
    <AdminPage title={t("Limites")} hint={t("O que cada grupo de contas pode usar.")}>
      <div className="set-panel adm-keep">
        <Group title={t("Grupos")} action={<button type="button" className="btn primary" onClick={() => setCreating(true)}><IconPlus />{t("Novo grupo")}</button>}>
          <div className="set-card">
            {overview.groups.map((group) => (
              <SettingsLinkRow key={group.id} href={`${ADMIN_PATH}/limits/${group.id}`} icon={<IconSliders />}
                label={<>{groupName(group.name)}{group.isDefault && <span className="set-pill">{t("Contas novas")}</span>}</>}
                hint={limitsLine(group, overview.maxFileBytes)}
                trailing={<><span className="set-value">{accountsLabel(t, membersOf(overview, group).length)}</span><IconChevronRight className="set-chev" /></>} />
            ))}
          </div>
        </Group>
        <Group title={t("Contas novas")} footer={t("Nenhum grupo passa de {0} por arquivo, o máximo definido na configuração do servidor.", [formatBytes(overview.maxFileBytes)])}>
          <div className="set-card">
            <SettingsRow icon={<IconUser />} label={t("Grupo de quem entra agora")} labelFor="adm-default-group" hint={t("Trocar não muda as contas que já existem.")}
              control={<SelectMenu id="adm-default-group" label={t("Grupo de quem entra agora")} value={initial.id}
                options={overview.groups.map(({ id, name }) => ({ value: id, label: groupName(name) }))}
                onChange={async (id) => { await act(() => api.admin.editGroup(id, { isDefault: true })); }} />} />
          </div>
        </Group>
      </div>
      <NewGroupDialog open={creating} overview={overview} onClose={() => setCreating(false)} />
    </AdminPage>
  );
}

export function GroupPage({ overview, id }: OverviewProps & { id: string }) {
  const t = useT();
  const group = overview.groups.find((item) => item.id === id);
  const back = { href: `${ADMIN_PATH}/limits`, label: t("Limites") };
  if (!group) return <AdminPage title={t("Grupo não encontrado")} back={back}><p className="hint">{t("Ele pode ter sido excluído.")}</p></AdminPage>;
  return <EditGroup key={id} overview={overview} group={group} back={back} />;
}

function EditGroup({ overview, group, back }: OverviewProps & { group: LimitGroup; back: { href: string; label: string } }) {
  const t = useT();
  const app = useApp();
  const act = useAdminAction();
  const router = useRouter();
  const mobile = useIsMobile();
  const name = groupName(group.name);
  const [draft, setDraft] = useState<string>();
  const [reducing, setReducing] = useState<number>();
  const [reduced, setReduced] = useState(0);
  const members = membersOf(overview, group);
  const max = overview.maxFileBytes;
  const initial = overview.groups.find(({ isDefault }) => isDefault)!;

  const edit = (patch: Parameters<typeof api.admin.editGroup>[1]) => act(() => api.admin.editGroup(group.id, patch));
  const rename = async () => {
    const next = draft?.trim();
    if (next && next !== name && !await edit({ name: next })) return;
    setDraft(undefined);
  };
  const setStorage = async (value: string) => {
    const bytes = sizeOf(value);
    if (bytes !== null && (group.storageBytes === null || bytes < group.storageBytes) && accountsOver(overview.accounts, group, bytes).over.length) {
      setReduced(bytes);
      setReducing(bytes);
    } else await edit({ storageBytes: bytes });
  };
  const remove = async () => {
    if (await app.confirm({
      title: t("Excluir o grupo {0}?", [name]),
      body: members.length ? t("{0} passam para o grupo {1}, com os limites dele.", [accountsLabel(t, members.length), groupName(initial.name)]) : t("Nenhuma conta usa este grupo."),
      confirmLabel: t("Excluir grupo"), danger: true,
    }) && await act(() => api.admin.removeGroup(group.id), t("Grupo excluído"))) router.replace(`${ADMIN_PATH}/limits`);
  };
  const scope = group.isDefault
    ? members.length ? t("Vale para {0} e para quem entrar agora.", [accountsLabel(t, members.length)]) : t("Vale para quem entrar agora.")
    : members.length ? t("Vale para {0}.", [accountsLabel(t, members.length)]) : t("Nenhuma conta usa este grupo.");
  const usage = (account: (typeof members)[number]) => {
    const { attachments, storageBytes } = limitsOf(overview, account);
    const used = !attachments || storageBytes === null ? formatBytes(account.usage.bytes) : t("{0} de {1}", [formatBytes(account.usage.bytes), formatBytes(storageBytes)]);
    return [used, ...Object.keys(account.overrides).length ? [t("com exceção")] : [], ...account.enabled ? [] : [t("desativada")]].join(", ");
  };
  return (
    <AdminPage back={back} plainTitle={name} title={<>{name}{group.isDefault && <span className="set-pill">{t("Contas novas")}</span>}</>} hint={scope}>
      <div className="adm-stack set-panel adm-keep">
        {mobile && <p className="hint">{scope}</p>}
        <Group title={t("Nome")}>
          <div className="set-card">
            <SettingsRow icon={<IconText />} label={t("Nome do grupo")} labelFor="adm-group-name"
              control={<input id="adm-group-name" className="input adm-name" maxLength={60} autoComplete="off" value={draft ?? name}
                onChange={(event) => setDraft(event.target.value)} onBlur={() => void rename()}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                  if (event.key === "Escape") setDraft(undefined);
                }} />} />
          </div>
        </Group>
        <Group title={t("Anexos")}>
          <div className="set-card">
            <SettingsRow icon={<IconPaperclip />} label={t("Permitir anexos")} hint={t("Desligado, os anexos que já existem continuam abrindo.")}
              control={<Switch label={t("Permitir anexos")} checked={group.attachments} onChange={(attachments) => edit({ attachments })} />} />
            <SettingsRow icon={<IconArchive />} label={t("Espaço total")} labelFor="adm-group-storage" hint={t("Soma dos anexos de cada conta.")}
              control={<SelectMenu id="adm-group-storage" label={t("Espaço total")} value={String(group.storageBytes)} disabled={!group.attachments}
                options={storageOptions(t, group.storageBytes)} onChange={setStorage} />} />
            <SettingsRow icon={<IconFile />} label={t("Tamanho por arquivo")} labelFor="adm-group-file" hint={t("Até {0}, o máximo deste servidor.", [formatBytes(max)])}
              control={<SelectMenu id="adm-group-file" label={t("Tamanho por arquivo")} value={fileValue(group.fileBytes, max)} disabled={!group.attachments}
                options={fileOptions(max, group.fileBytes)} onChange={async (value) => { await edit({ fileBytes: sizeOf(value) }); }} />} />
          </div>
        </Group>
        <Group title={t("Conexões")} footer={t("Quem passa do limite só deixa de enviar anexos novos. Nada é apagado.")}>
          <div className="set-card">
            <SettingsRow icon={<IconLink />} label="MCP" hint={t("Assistentes como o Claude podem usar as tarefas da conta.")}
              control={<Switch label="MCP" checked={group.mcp} onChange={(mcp) => edit({ mcp })} />} />
            <SettingsRow icon={<IconShare />} label={t("Links públicos")} hint={t("A pessoa pode publicar um projeto por link.")}
              control={<Switch label={t("Links públicos")} checked={group.publicLinks} onChange={(publicLinks) => edit({ publicLinks })} />} />
          </div>
        </Group>
        {members.length > 0 && <Group title={t("Contas neste grupo")}>
          <div className="set-card">
            {members.map((account) => <SettingsLinkRow key={account.id} href={`${ADMIN_PATH}/accounts/${account.id}`} icon={<IconUser />} label={account.email} hint={usage(account)} />)}
          </div>
        </Group>}
        <Group title={t("Excluir")}>
          <div className="set-card">
            <SettingsRow icon={<IconTrash />} label={t("Excluir grupo")}
              hint={group.isDefault ? t("Escolha outro grupo para as contas novas antes de excluir este.") : t("As contas passam para o grupo {0}.", [groupName(initial.name)])}
              control={<button type="button" className="btn danger" disabled={group.isDefault} onClick={() => void remove()}>{t("Excluir…")}</button>} />
          </div>
        </Group>
      </div>
      <ReduceDialog open={reducing !== undefined} overview={overview} group={group} bytes={reduced} onClose={() => setReducing(undefined)}
        onConfirm={async () => { if (await edit({ storageBytes: reduced })) setReducing(undefined); }} />
    </AdminPage>
  );
}

function ReduceDialog({ open, overview, group, bytes, onClose, onConfirm }: OverviewProps & {
  open: boolean; group: LimitGroup; bytes: number; onClose: () => void; onConfirm: () => Promise<void>;
}) {
  const t = useT();
  const { over, exempt } = accountsOver(overview.accounts, group, bytes);
  const size = formatBytes(bytes);
  return (
    <Dialog open={open} onClose={onClose} title={t("Reduzir o espaço para {0}?", [size])} width={460} footer={<>
      <button type="button" className="btn ghost" onClick={onClose}>{t("Cancelar")}</button>
      <button type="button" className="btn primary" onClick={() => void onConfirm()}>{t("Reduzir para {0}", [size])}</button>
    </>}>
      <div className="dialog-b adm-dialog">
        <p>{over.length === 1 ? t("1 conta do grupo já usa mais que isso e deixa de enviar anexos novos:")
          : t("{0} contas do grupo já usam mais que isso e deixam de enviar anexos novos:", [over.length])}</p>
        <ul className="stor-list">{over.map(({ id, email, usage }) => <li key={id}><span className="stor-name">{email}</span><span className="stor-size">{formatBytes(usage.bytes)}</span></li>)}</ul>
        <p className="hint">{t("Os anexos que já existem continuam lá.")}{exempt.length > 0 && ` ${exempt.length === 1
          ? t("{0} tem uma exceção e não muda.", [exempt[0].email]) : t("{0} contas têm uma exceção e não mudam.", [exempt.length])}`}</p>
      </div>
    </Dialog>
  );
}

const newGroup = { name: "", attachments: true, storageBytes: 5 * 1024 ** 3 as number | null, fileBytes: null as number | null, mcp: true, publicLinks: true };

function NewGroupDialog({ open, overview, onClose }: OverviewProps & { open: boolean; onClose: () => void }) {
  const t = useT();
  const [input, setInput] = useState(newGroup);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) { setInput(newGroup); setError(undefined); }
  }
  const max = overview.maxFileBytes;
  const patch = (next: Partial<typeof newGroup>) => setInput((current) => ({ ...current, ...next }));
  const check = (key: "attachments" | "mcp" | "publicLinks", label: string) => (
    <label className="stor-daily"><input type="checkbox" checked={input[key]} onChange={(event) => patch({ [key]: event.target.checked })} /><span>{label}</span></label>
  );
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!input.name.trim()) return setError(t("Dê um nome ao grupo."));
    setBusy(true);
    try {
      await api.admin.createGroup({ ...input, name: input.name.trim() });
      onClose();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
      void invalidate(isAdminQuery);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title={t("Novo grupo")} width={520}>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <div className="dialog-b adm-dialog">
          <div className="field">
            <label htmlFor="adm-new-group">{t("Nome")}</label>
            <input id="adm-new-group" className="input" maxLength={60} autoComplete="off" placeholder={t("Ex.: Convidados")} value={input.name} aria-invalid={!!error}
              aria-describedby={error ? "adm-new-group-error" : undefined} onChange={(event) => { patch({ name: event.target.value }); setError(undefined); }} />
            {error && <span id="adm-new-group-error" className="field-error" role="alert">{error}</span>}
          </div>
          {input.attachments && <div className="adm-two">
            <SelectField label={t("Espaço total")} value={String(input.storageBytes)} options={storageOptions(t)} onChange={(value) => patch({ storageBytes: sizeOf(value) })} />
            <SelectField label={t("Tamanho por arquivo")} value={fileValue(input.fileBytes, max)} options={fileOptions(max)} onChange={(value) => patch({ fileBytes: sizeOf(value) })} />
          </div>}
          <div className="adm-checks">
            {check("attachments", t("Permitir anexos"))}{check("mcp", t("Permitir MCP"))}{check("publicLinks", t("Permitir links públicos"))}
          </div>
        </div>
        <div className="dialog-f">
          <button type="button" className="btn ghost" onClick={onClose}>{t("Cancelar")}</button>
          <button type="submit" className="btn primary" disabled={busy}>{busy ? t("Aguarde…") : t("Criar grupo")}</button>
        </div>
      </form>
    </Dialog>
  );
}
