"use client";
import type { ReactNode } from "react";
import { PageHeader } from "./chrome";
import { ProfileSettings } from "./ambience-settings";
import { useT } from "./language";
import { ArchivedProjects } from "./settings";

// Páginas que o menu do nome abre: Perfil, Projetos arquivados e Conta ou Espaços de trabalho.
// Têm o mesmo cabeçalho dos Ajustes e voltam para a aba Navegar no celular.

export function AccountPage({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <>
      <PageHeader crumb={title} mobileTitle={title} back="/browse" />
      <div className="content">
        <div className="settings">
          <div className="page-h">
            <h1 className="title">{title}</h1>
            <p className="hint">{hint}</p>
          </div>
          {children}
        </div>
      </div>
    </>
  );
}

export function ProfilePage() {
  const t = useT();
  return <AccountPage title={t("Perfil")} hint={t("Como o Feito te chama e o rosto que aparece no canto.")}><ProfileSettings /></AccountPage>;
}

export function ArchivedPage() {
  const t = useT();
  return <AccountPage title={t("Projetos arquivados")} hint={t("Somem da barra lateral e das listas. As tarefas ficam guardadas.")}>
    <ArchivedProjects />
  </AccountPage>;
}
