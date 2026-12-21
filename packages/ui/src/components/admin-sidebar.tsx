"use client";
import type { ReactNode } from "react";
import { ADMIN_PATH, installationProblems, useAdminInstallation, useAdminOverview } from "../client/admin";
import { Link, usePathname } from "../navigation";
import { AccountMenuButton } from "./account-menu";
import { useApp } from "./app";
import { IconChevronLeft, IconClock, IconMonitor, IconSliders, IconUser } from "./icons";
import { useT } from "./language";
import { SidebarName, useSidebarResize } from "./sidebar-resize";

/** Endereço do servidor sem o protocolo, como as pessoas o reconhecem. */
export const serverHost = (origin: string | undefined) => origin ? new URL(origin).host : "";

/** O menu da administração só aparece depois da senha: até lá, a tela inteira é a da confirmação. */
export function AdminSidebar() {
  const { account } = useApp();
  const opened = !!useAdminOverview(!!account.server).data;
  return opened ? <OpenedSidebar /> : null;
}

function OpenedSidebar() {
  const t = useT();
  const { account } = useApp();
  const pathname = usePathname();
  const overview = useAdminOverview();
  const installation = useAdminInstallation().data;
  const { sidebar, handle } = useSidebarResize();
  const item = (path: string, icon: ReactNode, label: string, end?: ReactNode) => {
    const href = `${ADMIN_PATH}/${path}`;
    const active = pathname === href || pathname.startsWith(`${href}/`) || (path === "accounts" && pathname === ADMIN_PATH);
    return (
      <Link href={href} className={`nav${active ? " on" : ""}`} aria-current={active ? "page" : undefined} draggable={false}>
        {icon}<SidebarName>{label}</SidebarName>{end}
      </Link>
    );
  };
  return (
    <><nav ref={sidebar} className="side" aria-label={t("Administração")}>
      <Link href="/today" className="nav adm-back" draggable={false}><IconChevronLeft /><SidebarName>{t("Voltar às tarefas")}</SidebarName></Link>
      <div className="adm-side-h">
        <span className="adm-side-t">{t("Administração")}</span>
        <span className="adm-side-s">{serverHost(account.server?.origin)}</span>
      </div>
      {item("accounts", <IconUser />, t("Contas"), <span className="count">{overview.data?.accounts.length}</span>)}
      {item("limits", <IconSliders />, t("Limites"))}
      {item("history", <IconClock />, t("Histórico"))}
      {item("installation", <IconMonitor />, t("Instalação"),
        installation && installationProblems(installation) > 0 && <i className="adm-dot" role="img" aria-label={t("Precisa de atenção")} />)}
      <div className="side-scroll" />
      <div className="side-foot"><AccountMenuButton /></div>
    </nav>{handle}</>
  );
}
