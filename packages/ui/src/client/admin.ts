"use client";
import {
  effectiveLimits, type AdminAccount, type AdminEvent, type AdminOverview, type LimitChange, type LimitGroup, type LimitName, type LimitValue,
} from "@feito/core/admin";
import type { AccountLimits, TimeFormat } from "@feito/core/types";
import { api } from "./api";
import { formatBytes } from "./attachments";
import { dateInSentence, daysBetween, formatInstantTime } from "./dates";
import { intlLocale, translate as t } from "./locale";
import { useQuery } from "./store";

// Leituras e textos da administração (docs/02-backend-endpoints.md). Nada disto é guardado no aparelho.

export const ADMIN_PATH = "/admin";
export const isAdminPath = (pathname: string) => pathname === ADMIN_PATH || pathname.startsWith(`${ADMIN_PATH}/`);
export const isAdminQuery = (key: string) => key.startsWith("admin:");
export const useAdminOverview = (enabled = true) => useQuery(enabled ? "admin:overview" : null, api.admin.overview);
export const useAdminInstallation = (enabled = true) => useQuery(enabled ? "admin:installation" : null, api.admin.installation);

const MB = 1024 * 1024;
const GB = 1024 * MB;
export const STORAGE_SIZES = [500 * MB, 1 * GB, 2 * GB, 5 * GB, 10 * GB, 20 * GB, 50 * GB, 100 * GB, 200 * GB];
export const FILE_SIZES = [5, 10, 25, 50, 100, 200].map((size) => size * MB);

export const groupName = (name: string | null | undefined) => name ?? t("Padrão");
export const groupOf = ({ groups }: AdminOverview, account: { groupId: string }) => groups.find(({ id }) => id === account.groupId)!;
export const limitsOf = (overview: AdminOverview, account: AdminAccount) =>
  effectiveLimits(groupOf(overview, account), account.overrides, overview.maxFileBytes);

export const storageText = (bytes: number | null) => bytes === null ? t("sem limite de espaço") : formatBytes(bytes);

/** O que os limites permitem, do mais ao menos usado. */
function limitParts(limits: AccountLimits, maxFileBytes: number) {
  const parts = limits.attachments
    ? [storageText(limits.storageBytes), t("{0} por arquivo", [formatBytes(Math.min(limits.fileBytes ?? maxFileBytes, maxFileBytes))])]
    : [t("anexos desligados")];
  if (limits.mcp) parts.push("MCP");
  if (limits.publicLinks) parts.push(t("links públicos"));
  return parts;
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase(intlLocale()) + text.slice(1);
export const sentence = (parts: string[]) => `${capitalize(new Intl.ListFormat(intlLocale(), { type: "conjunction" }).format(parts))}.`;
export const limitsSentence = (limits: AccountLimits, maxFileBytes: number) => sentence(limitParts(limits, maxFileBytes));
export const limitsLine = (limits: AccountLimits, maxFileBytes: number) => capitalize(limitParts(limits, maxFileBytes).join(" · "));

/** As exceções de uma conta: “Espaço total de 10 GB, em vez dos 5 GB do grupo.” */
export function overridesText(group: LimitGroup, { overrides }: AdminAccount) {
  const { storageBytes } = overrides;
  if (storageBytes && group.storageBytes && Object.keys(overrides).length === 1) {
    return t("Espaço total de {0}, em vez dos {1} do grupo.", [formatBytes(storageBytes), formatBytes(group.storageBytes)]);
  }
  const parts: string[] = [];
  if (overrides.attachments !== undefined) parts.push(overrides.attachments ? t("anexos permitidos") : t("anexos desligados"));
  if (storageBytes !== undefined) parts.push(storageBytes === null ? t("sem limite de espaço") : t("espaço total de {0}", [formatBytes(storageBytes)]));
  if (overrides.fileBytes !== undefined) parts.push(overrides.fileBytes === null ? t("tamanho por arquivo do servidor") : t("{0} por arquivo", [formatBytes(overrides.fileBytes)]));
  if (overrides.mcp !== undefined) parts.push(overrides.mcp ? t("MCP permitido") : t("MCP bloqueado"));
  if (overrides.publicLinks !== undefined) parts.push(overrides.publicLinks ? t("links públicos permitidos") : t("links públicos bloqueados"));
  return parts.length ? sentence(parts) : undefined;
}

/** De 0 a 100, ou nada quando a conta não tem um limite de espaço. */
export function usedPercent(bytes: number, limit: number | null) {
  return limit === null ? undefined : Math.min(100, Math.floor(bytes / limit * 100));
}
export const NEAR_LIMIT = 90;

/** Contas do grupo que já passam do espaço que ele vai ter. As com exceção de espaço não mudam. */
export function accountsOver(accounts: AdminAccount[], group: LimitGroup, bytes: number) {
  const members = accounts.filter(({ groupId }) => groupId === group.id);
  return {
    over: members.filter(({ overrides, usage }) => overrides.storageBytes === undefined && usage.bytes > bytes),
    exempt: members.filter(({ overrides }) => overrides.storageBytes !== undefined),
  };
}

// ---------- Datas ----------

export type Clock = { reference: string; timezone: string; timeFormat: TimeFormat };

export const civilDate = (instant: string, timezone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instant));

/** "18 de dez.", com o ano quando difere do atual ou quando pedido. */
export function dayText(instant: string, { reference, timezone }: Clock, withYear = false) {
  const year = withYear || civilDate(instant, timezone).slice(0, 4) !== reference.slice(0, 4);
  return new Intl.DateTimeFormat(intlLocale(), { timeZone: timezone, day: "numeric", month: "short", ...(year && { year: "numeric" }) }).format(new Date(instant));
}
export const timeText = (instant: string, { timezone, timeFormat }: Clock) => formatInstantTime(instant, timezone, timeFormat);

/** "Hoje, 14:20", "Ontem, 22:05" ou "12 de dez., 09:41". */
export function whenText(instant: string, clock: Clock) {
  const days = daysBetween(clock.reference, civilDate(instant, clock.timezone));
  return `${days === 0 ? t("Hoje") : days === -1 ? t("Ontem") : dayText(instant, clock)}, ${timeText(instant, clock)}`;
}
export function whenInSentence(instant: string, clock: Clock) {
  const days = daysBetween(clock.reference, civilDate(instant, clock.timezone));
  return days === 0 || days === -1 ? dateInSentence(whenText(instant, clock)) : whenText(instant, clock);
}

/** O servidor registra o acesso de cinco em cinco minutos. */
const NOW_MS = 10 * 60_000;
export const isNow = (instant: string) => Date.now() - Date.parse(instant) < NOW_MS;
export function lastSeenText(instant: string | null, clock: Clock) {
  if (!instant) return t("Nunca entrou");
  if (isNow(instant)) return t("Agora");
  const days = daysBetween(clock.reference, civilDate(instant, clock.timezone));
  return days === 0 || days === -1 ? whenText(instant, clock) : dayText(instant, clock);
}

// ---------- Histórico ----------

const size = (value: LimitValue) => typeof value === "number" ? formatBytes(value) : t("sem limite");

const allowed: Record<Exclude<LimitName, "storageBytes" | "fileBytes">, [yes: string, no: string, follows: string]> = {
  attachments: ["Anexos permitidos", "Anexos desligados", "Anexos voltaram a seguir o grupo"],
  mcp: ["MCP permitido", "MCP bloqueado", "MCP voltou a seguir o grupo"],
  publicLinks: ["Links públicos permitidos", "Links públicos bloqueados", "Links públicos voltaram a seguir o grupo"],
};

function limitText({ limit, from, to, follows }: LimitChange) {
  if (limit === "storageBytes") return follows ? t("Espaço total voltou a seguir o grupo") : t("Espaço total passou de {0} para {1}", [size(from), size(to)]);
  if (limit === "fileBytes") {
    if (follows) return t("Tamanho por arquivo voltou a seguir o grupo");
    return to === null ? t("Tamanho por arquivo sem limite próprio") : t("Tamanho por arquivo limitado a {0}", [size(to)]);
  }
  const [yes, no, back] = allowed[limit];
  return t(follows ? back : to ? yes : no);
}

/** Uma ação na lista de uma conta, que já se sabe qual é. */
export function accountEventText({ action, details }: AdminEvent): string {
  switch (action) {
    case "admin.granted": return t("Passou a administrar");
    case "admin.revoked": return t("Deixou de administrar");
    case "account.created": return t("Conta criada");
    case "account.joined": return t("Convite aceito e conta criada");
    case "account.disabled": return t("Conta desativada");
    case "account.enabled": return t("Conta reativada");
    case "account.deleted": return t("Conta excluída");
    case "account.signed_out": return t("Sessões e chaves MCP encerradas");
    case "account.password_set": return t("Senha provisória definida");
    case "account.group": return t("Grupo mudou de {0} para {1}", [groupName(details.from), groupName(details.to)]);
    case "account.limits": return limitText(details.change!);
    case "invite.created": return t("Convite criado");
    case "invite.renewed": return t("Novo link de convite criado");
    case "invite.cancelled": return t("Convite cancelado");
    case "invite.expired": return t("Convite venceu");
    case "password_link.created": return t("Link de senha criado");
    case "password_link.used": return t("Link de senha usado");
    case "password_link.expired": return t("Link de senha venceu");
    default: return historyText({ action, details, target: null });
  }
}

/** Uma ação no histórico da instalação, com a conta ou o grupo no texto. */
export function historyText({ action, details, target }: Pick<AdminEvent, "action" | "details" | "target">): string {
  const who = target ?? "";
  switch (action) {
    case "admin.opened": return t("Administração aberta");
    case "admin.granted": return t("{0} passou a administrar", [who]);
    case "admin.revoked": return t("{0} deixou de administrar", [who]);
    case "account.created": return t("Conta de {0} criada", [who]);
    case "account.joined": return t("{0} aceitou o convite", [who]);
    case "account.disabled": return t("Conta de {0} desativada", [who]);
    case "account.enabled": return t("Conta de {0} reativada", [who]);
    case "account.deleted": return t("Conta de {0} excluída", [who]);
    case "account.signed_out": return t("Sessões de {0} encerradas", [who]);
    case "account.password_set": return t("Senha provisória definida para {0}", [who]);
    case "account.group": return t("Grupo de {0}: de {1} para {2}", [who, groupName(details.from), groupName(details.to)]);
    case "account.limits": {
      const change = details.change!;
      return change.limit === "storageBytes" && !change.follows
        ? t("Espaço de {0}: de {1} para {2}", [who, size(change.from), size(change.to)]) : `${who}: ${limitText(change)}`;
    }
    case "group.created": return t("Grupo {0} criado", [groupName(details.group)]);
    case "group.renamed": return t("Grupo {0} agora se chama {1}", [groupName(details.from), groupName(details.to)]);
    case "group.limits": return t("Grupo {0}: {1}", [groupName(details.group), limitText(details.change!)]);
    case "group.default": return t("Contas novas entram no grupo {0}", [groupName(details.group)]);
    case "group.deleted": return t("Grupo {0} excluído", [groupName(details.group)]);
    case "invite.created": return target ? t("Convite criado para {0}", [who]) : t("Convite sem e-mail criado");
    case "invite.renewed": return target ? t("Novo link de convite para {0}", [who]) : t("Novo link para um convite sem e-mail");
    case "invite.cancelled": return target ? t("Convite de {0} cancelado", [who]) : t("Convite sem e-mail cancelado");
    case "invite.expired": return target ? t("Convite de {0} venceu", [who]) : t("Convite sem e-mail venceu");
    case "password_link.created": return t("Link de senha criado para {0}", [who]);
    case "password_link.used": return t("Link de senha usado por {0}", [who]);
    case "password_link.expired": return t("Link de senha de {0} venceu", [who]);
  }
}

export function actorText({ actorKind, actor }: AdminEvent) {
  return actorKind === "account" ? actor ?? t("Conta excluída") : actorKind === "terminal" ? t("Terminal do servidor") : t("Automático");
}

// ---------- Instalação ----------

/** O serviço de backup roda uma vez por dia. */
const BACKUP_LATE_MS = 48 * 60 * 60_000;
export const backupLate = (backupAt: string | null) => backupAt !== null && Date.now() - Date.parse(backupAt) > BACKUP_LATE_MS;
export const installationProblems = (data: { storage: boolean; backupAt: string | null }) => Number(!data.storage) + Number(backupLate(data.backupAt));
