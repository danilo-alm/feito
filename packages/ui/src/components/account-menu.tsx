"use client";
import { Fragment, useCallback, useState, type KeyboardEvent, type ReactNode } from "react";
import { usePathname, useRouter } from "../navigation";
import { greetingName } from "../client/greeting";
import { moveFocus } from "../client/focus-modality";
import { MENU_KEYS, type MenuKey } from "../client/menu-keys";
import { useAccountSession, useApp, useSyncIndicator, type SyncIndicator } from "./app";
import { AvatarImage, DEFAULT_AVATAR } from "./avatar";
import { IconArchive, IconChevronRight, IconChevronsUpDown, IconGear, IconKey, IconLogout, IconMail, IconMonitor, IconUser } from "./icons";
import { useT } from "./language";
import { Popover, useToast } from "./ui";

// Menu do nome: no topo, um cartão com o estado (sincronização e espaço em uso), cada um com o valor inteiro numa
// segunda linha; abaixo, Perfil, Projetos arquivados, Conta (web, quando não está no cartão), Ajustes e, com sessão, Sair.
// A barra lateral o abre para cima, preso ao botão; a aba Navegar do celular o abre como folha.

type Item = { id: string; label: string; icon: ReactNode; href?: string; count?: number; hint?: string; accelerator?: MenuKey; danger?: boolean; onSelect?: () => void };
type Entry = Item | "separator";

function useEntries(close: () => void): { status: Item[]; entries: Entry[] } {
  const t = useT();
  const app = useApp();
  const toast = useToast();
  const { account } = app;
  const signOut = account.signOut;
  const sync = useSyncIndicator();
  const admin = useAccountSession().data?.admin;
  const place: Item = { id: account.kind, href: account.href, label: account.label, icon: account.kind === "spaces" ? <IconMonitor /> : <IconMail />, hint: account.hint };
  const status: Item[] = [
    ...sync ? [{
      id: "sync", label: t("Alterações pendentes"), icon: <SyncDot sync={sync} />, hint: sync.label,
      onSelect: () => {
        close();
        sync.onOpen();
      },
    }] : [],
    ...place.hint ? [place] : [],
  ];
  const entries: Entry[] = [
    { id: "profile", href: "/profile", label: t("Perfil"), icon: <IconUser />, accelerator: MENU_KEYS.profile },
    { id: "archived", href: "/archived", label: t("Projetos arquivados"), icon: <IconArchive />, count: app.nav?.archivedCount || undefined, accelerator: MENU_KEYS.archive },
    ...place.hint ? [] : [place],
    { id: "settings", href: "/settings", label: t("Ajustes"), icon: <IconGear />, accelerator: MENU_KEYS.settings },
  ];
  if (admin) entries.push("separator", { id: "admin", href: "/admin", label: t("Administração"), icon: <IconKey /> });
  if (signOut) entries.push("separator", {
    id: "sign-out", label: t("Sair"), icon: <IconLogout />, danger: true,
    onSelect: () => {
      close();
      void signOut({ confirm: app.confirm }).catch(() => toast(t("Não foi possível sair. Tente de novo."), { bad: true }));
    },
  });
  return { status, entries };
}

/** A bolinha da sincronização, com a cor do estado (verde, amarelo, cinza ou vermelho). */
function SyncDot({ sync }: { sync: SyncIndicator }) {
  return <i className="sync-dot" data-sync={sync.state} aria-hidden="true" />;
}

/** Nome que aparece no botão: como a saudação chama a pessoa ou, sem nome, “Perfil”. */
function useShownName() {
  const t = useT();
  return greetingName(useApp().me.preferences) || t("Perfil");
}

function AccountEntries({ onClose, large = false }: { onClose: () => void; large?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const { status, entries } = useEntries(onClose);
  // As setas já andam pelos itens no Popover; Home e End vão para as pontas.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    items.at(event.key === "Home" ? 0 : -1)?.focus();
  };
  let first = true;
  const render = (entry: Item, stat = false) => {
    const current = !!entry.href && (pathname === entry.href || pathname.startsWith(`${entry.href}/`));
    const autofocus = first;
    first = false;
    // As letras de atalho continuam funcionando, mas não aparecem neste menu.
    return (
      <button key={entry.id} type="button" role="menuitem" data-autofocus={autofocus || undefined}
        data-accelerator={entry.accelerator} aria-keyshortcuts={entry.accelerator}
        aria-current={current ? "page" : undefined}
        className={`mi${stat ? " account-stat" : ""}${entry.danger ? " danger" : ""}${current ? " cur" : ""}`}
        onClick={() => {
          if (entry.onSelect) return entry.onSelect();
          onClose();
          router.push(entry.href!);
        }}>
        {entry.icon}
        {stat
          ? <span className="mi-text"><span className="mi-cap">{entry.label}</span><span className="mi-value">{entry.hint}</span></span>
          : <span className="mi-label">{entry.label}</span>}
        {stat ? <IconChevronRight className="mi-go" /> : entry.count ? <span className="mi-x">{entry.count}</span> : null}
      </button>
    );
  };
  return (
    <div className={`menu account-menu${large ? " large" : ""}`} onKeyDown={onKeyDown}>
      {status.length > 0 && <>
        <div className="account-status">
          {status.map((entry, index) => <Fragment key={entry.id}>
            {index > 0 && <div className="account-status-sep" aria-hidden="true" />}
            {render(entry, true)}
          </Fragment>)}
        </div>
        <div className="msep" role="separator" />
      </>}
      {entries.map((entry, index) => entry === "separator"
        ? <div key={`s${index}`} className="msep" role="separator" />
        : render(entry))}
    </div>
  );
}

const ACCOUNT_PATHS = ["/profile", "/archived", "/account", "/spaces", "/settings"];

/** Rodapé da barra lateral: só o avatar e o nome. */
export function AccountMenuButton() {
  const t = useT();
  const app = useApp();
  const pathname = usePathname();
  const name = useShownName();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => {
    setOpen(false);
    moveFocus(anchor);
  }, [anchor]);
  const active = ACCOUNT_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  // Em telas largas, a bolinha abaixo do nome é o indicador de sincronização; sem servidor, só o texto.
  const sync = useSyncIndicator();
  const sub = app.account.hint ?? sync?.label;
  return (
    <>
      <button ref={setAnchor} type="button" className={`account-btn${open ? " open" : active ? " on" : ""}`}
        aria-haspopup="menu" aria-expanded={open} aria-label={sync ? `${t("Menu de {0}", [name])}. ${sync.label}` : t("Menu de {0}", [name])}
        onClick={() => setOpen((current) => !current)}>
        <span className="account-av"><AvatarImage avatar={app.me.preferences.avatar ?? DEFAULT_AVATAR} size={34} /></span>
        <span className="account-txt">
          <span className="account-name">{name}</span>
          {sub && <span className="account-sub">{sync && <SyncDot sync={sync} />}<span title={sub}>{sub}</span></span>}
        </span>
        <IconChevronsUpDown className="account-chev" />
        {sync && <span className="sync-status-label" aria-hidden="true">{sync.label}</span>}
      </button>
      <Popover anchor={anchor} open={open} onClose={close} label={name} role="menu" width={Math.max(anchor?.offsetWidth ?? 0, 280)}>
        <AccountEntries onClose={close} />
      </Popover>
    </>
  );
}

/** Topo da aba Navegar no celular: o mesmo menu, numa folha que sobe da base. */
export function AccountCard() {
  const t = useT();
  const app = useApp();
  const name = useShownName();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => {
    setOpen(false);
    moveFocus(anchor);
  }, [anchor]);
  const hint = app.account.hint;
  return (
    <>
      <button ref={setAnchor} type="button" className="account-card" aria-haspopup="menu" aria-expanded={open}
        aria-label={t("Menu de {0}", [name])} onClick={() => setOpen(true)}>
        <span className="account-av"><AvatarImage avatar={app.me.preferences.avatar ?? DEFAULT_AVATAR} size={44} /></span>
        <span className="account-txt">
          <span className="account-name">{name}</span>
          {hint && <span className="account-sub"><span title={hint}>{hint}</span></span>}
        </span>
        <IconChevronsUpDown className="account-chev" />
      </button>
      <Popover anchor={anchor} open={open} onClose={close} label={name} role="menu" sheet>
        <AccountEntries onClose={close} large />
      </Popover>
    </>
  );
}
