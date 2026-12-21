"use client";
import { useEffect, useId, useState } from "react";
import type { AdminAction, AdminEvent, AdminEventFilter, AdminHistory } from "@feito/core/admin";
import { api, errorMessage } from "../../client/api";
import { actorText, civilDate, historyText, timeText } from "../../client/admin";
import { dayMonthLong, daysBetween } from "../../client/dates";
import { appendQueryData, useQuery } from "../../client/store";
import { IconBan, IconKey, IconLock, IconMail, IconMonitor, IconSearch, IconSliders, IconTrash, IconUser } from "../../components/icons";
import { useT } from "../../components/language";
import { SelectMenu } from "../../components/select-menu";
import { ReadFallback, useToast } from "../../components/ui";
import { AdminPage, Group, useClock } from "./parts";

export function eventIcon(action: AdminAction) {
  if (action.startsWith("admin.")) return <IconLock />;
  if (action.endsWith(".expired") || action === "invite.cancelled" || action === "account.disabled") return <IconBan />;
  if (action.startsWith("invite.") || action === "account.joined") return <IconMail />;
  if (action.startsWith("password_link.") || action === "account.password_set") return <IconKey />;
  if (action === "account.signed_out") return <IconMonitor />;
  if (action.endsWith(".deleted")) return <IconTrash />;
  if (action.startsWith("group.") || action === "account.limits" || action === "account.group") return <IconSliders />;
  return <IconUser />;
}

const SEARCH_DELAY_MS = 300;

export function HistoryPage() {
  const t = useT();
  const toast = useToast();
  const clock = useClock();
  const [text, setText] = useState("");
  const [account, setAccount] = useState("");
  const [filter, setFilter] = useState<AdminEventFilter | "all">("all");
  const [more, setMore] = useState(false);
  const filterId = useId();
  useEffect(() => {
    const timer = window.setTimeout(() => setAccount(text.trim().toLowerCase()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [text]);
  const search = { ...account && { account }, ...filter !== "all" && { filter } };
  const key = `admin:history:${filter}:${account}`;
  const read = useQuery<AdminHistory>(key, () => api.admin.history(search));

  const days: { date: string; events: AdminEvent[] }[] = [];
  for (const event of read.data?.events ?? []) {
    const date = civilDate(event.at, clock.timezone);
    if (days.at(-1)?.date === date) days.at(-1)!.events.push(event);
    else days.push({ date, events: [event] });
  }
  const heading = (date: string) => {
    const diff = daysBetween(clock.reference, date);
    if (diff === 0) return t("Hoje");
    if (diff === -1) return t("Ontem");
    return date.slice(0, 4) === clock.reference.slice(0, 4) ? dayMonthLong(date) : `${dayMonthLong(date)} · ${date.slice(0, 4)}`;
  };
  const loadMore = async () => {
    setMore(true);
    try {
      await appendQueryData<AdminHistory>(key, async (current) => {
        const next = await api.admin.history({ ...search, cursor: current.next! });
        return { events: [...current.events, ...next.events], next: next.next };
      });
    } catch (error) {
      toast(errorMessage(error), { bad: true });
    } finally {
      setMore(false);
    }
  };
  const footer = t("O histórico guarda quem fez, em qual conta e quando. Não registra nada das tarefas.");
  return (
    <AdminPage title={t("Histórico")} hint={t("O que foi feito na administração.")}>
      <div className="set-panel adm-keep">
        <div className="adm-bar">
          <label className="search-field adm-search">
            <IconSearch />
            <input type="search" placeholder={t("Buscar por conta")} aria-label={t("Buscar por conta")} autoComplete="off" maxLength={254}
              value={text} onChange={(event) => setText(event.target.value)} />
          </label>
          <label htmlFor={filterId} className="sr-only">{t("Mostrar")}</label>
          <SelectMenu id={filterId} label={t("Mostrar")} value={filter} onChange={setFilter} options={[
            { value: "all", label: t("Todas as ações") }, { value: "accounts", label: t("Contas") }, { value: "links", label: t("Convites e links") },
            { value: "limits", label: t("Limites") }, { value: "admin", label: t("Administração") },
          ]} />
        </div>
        {!read.data ? <ReadFallback error={read.error} loading={read.loading} onRetry={() => void read.reload()} /> : <>
          {days.map(({ date, events }) => (
            <Group key={date} title={heading(date)}>
              <div className="set-card">
                {events.map((event) => (
                  <div key={event.id} className="set-row adm-event">
                    <span className="set-icon" aria-hidden="true">{eventIcon(event.action)}</span>
                    <span className="set-text"><span className="set-label">{historyText(event)}</span><span className="hint">{actorText(event)}</span></span>
                    <span className="adm-time">{timeText(event.at, clock)}</span>
                  </div>
                ))}
              </div>
            </Group>
          ))}
          {!days.length && <div className="set-card"><div className="set-row"><span className="hint" role="status">{t("Nada encontrado.")}</span></div></div>}
          {read.data.next && <button type="button" className="btn adm-more" disabled={more} onClick={() => void loadMore()}>{more ? t("Carregando…") : t("Mostrar mais")}</button>}
          <p className="set-foot">{footer}</p>
        </>}
      </div>
    </AdminPage>
  );
}
