"use client";
import { useCallback, useState, type KeyboardEvent, type ReactNode } from "react";
import { usePathname, useRouter } from "../navigation";
import { greetingName } from "../client/greeting";
import { moveFocus } from "../client/focus-modality";
import { MENU_KEYS, type MenuKey } from "../client/menu-keys";
import { useApp, useSyncIndicator, type SyncIndicator } from "./app";
import { AvatarImage, DEFAULT_AVATAR } from "./avatar";
import { IconArchive, IconChevronsUpDown, IconGear, IconLogout, IconMail, IconMonitor, IconUser } from "./icons";
import { useT } from "./language";
import { Popover, useToast } from "./ui";

// Menu do nome: Perfil, Projetos arquivados, Conta (web) ou Espaços de trabalho (desktop), Ajustes e, com sessão, Sair.
// A barra lateral o abre para cima, preso ao botão; a aba Navegar do celular o abre como folha.

type Entry = { id: string; label: string; icon: ReactNode; href?: string; count?: number; hint?: string; accelerator?: MenuKey; danger?: boolean; onSelect?: () => void } | "separator";

function useEntries(close: () => void): Entry[] {
  const t = useT();
  const app = useApp();
  const toast = useToast();
  const { account } = app;
  const signOut = account.signOut;
  const sync = useSyncIndicator();
  const entries: Entry[] = [
    ...sync ? [{
      id: "sync", label: t("Alterações pendentes"), icon: <SyncDot sync={sync} />, hint: sync.label,
      onSelect: () => {
        close();
        sync.onOpen();
      },
    }, "separator" as const] : [],
    { id: "profile", href: "/profile", label: t("Perfil"), icon: <IconUser />, accelerator: MENU_KEYS.profile },
    { id: "archived", href: "/archived", label: t("Projetos arquivados"), icon: <IconArchive />, count: app.nav?.archivedCount || undefined, accelerator: MENU_KEYS.archive },
    { id: account.kind, href: account.href, label: account.label, icon: account.kind === "spaces" ? <IconMonitor /> : <IconMail />, hint: account.hint },
    "separator",
    { id: "settings", href: "/settings", label: t("Ajustes"), icon: <IconGear />, accelerator: MENU_KEYS.settings },
  ];
  if (signOut) entries.push("separator", {
    id: "sign-out", label: t("Sair"), icon: <IconLogout />, danger: true,
    onSelect: () => {
      close();
      void signOut({ confirm: app.confirm }).catch(() => toast(t("Não foi possível sair. Tente de novo."), { bad: true }));
    },
  });
  return entries;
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
  const entries = useEntries(onClose);
  // As setas já andam pelos itens no Popover; Home e End vão para as pontas.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    items.at(event.key === "Home" ? 0 : -1)?.focus();
  };
  let first = true;
  return (
    <div className={`menu account-menu${large ? " large" : ""}`} onKeyDown={onKeyDown}>
      {entries.map((entry, index) => {
        if (entry === "separator") return <div key={`s${index}`} className="msep" role="separator" />;
        const current = !!entry.href && (pathname === entry.href || pathname.startsWith(`${entry.href}/`));
        const autofocus = first;
        first = false;
        return (
          <button key={entry.id} type="button" role="menuitem" data-autofocus={autofocus || undefined}
            data-accelerator={entry.accelerator} aria-keyshortcuts={entry.accelerator}
            aria-current={current ? "page" : undefined}
            className={`mi${entry.danger ? " danger" : ""}${current ? " cur" : ""}`}
            onClick={() => {
              if (entry.onSelect) return entry.onSelect();
              onClose();
              router.push(entry.href!);
            }}>
            {entry.icon}
            <span className="mi-label">{entry.label}</span>
            {entry.count ? <span className="mi-x">{entry.count}</span> : entry.hint ? <span className="mi-x" title={entry.hint}>{entry.hint}</span> : null}
            {!large && entry.accelerator && <span className="mkey" aria-hidden="true">{entry.accelerator}</span>}
          </button>
        );
      })}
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
