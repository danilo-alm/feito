"use client";

import { useRef } from "react";
import { setLocalNoticeSeen, useLocalNoticeSeen } from "@feito/ui/client/device-preferences";
import { IconDownload, IconMonitor, IconPaperclip } from "@feito/ui/components/icons";
import { useT } from "@feito/ui/components/language";
import { Dialog } from "@feito/ui/components/ui";

/** Limites do espaço sem conta, mostrados uma única vez neste navegador. */
export function LocalNotice() {
  const t = useT();
  const seen = useLocalNoticeSeen();
  const confirm = useRef<HTMLButtonElement>(null);
  const close = () => setLocalNoticeSeen(true);
  const limits = [
    { icon: <IconMonitor />, title: t("Sem sincronização"), text: t("O que você criar aqui não aparece em outros aparelhos nem em outros navegadores.") },
    { icon: <IconPaperclip />, title: t("Sem anexos nem compartilhamento"), text: t("Enviar fotos, arquivos e áudios ou compartilhar um projeto exige uma conta.") },
    { icon: <IconDownload />, title: t("Sem cópia no servidor"), text: t("Se você limpar os dados do site, perde as tarefas. Para ter uma cópia, exporte um backup em Conta → Dados deste espaço.") },
  ];
  // O caminho fica em destaque no meio da frase, na posição que cada idioma pedir.
  const [before, after] = t("Se precisar desses recursos, entre em uma conta em {0}. A conta abre em um espaço separado, e as tarefas daqui não são copiadas para ela.", ["\n"]).split("\n");
  return (
    <Dialog open={!seen} onClose={close} title={t("Suas tarefas ficam só neste navegador")} width={460} initialFocus={confirm}
      footer={<button ref={confirm} type="button" className="btn primary" onClick={close}>{t("Entendi")}</button>}>
      <div className="dialog-b local-notice">
        <p>{t("Você está usando o Feito sem conta. Neste modo, há alguns limites:")}</p>
        <ul>
          {limits.map(({ icon, title, text }) => (
            <li key={title}>
              <span className="set-icon">{icon}</span>
              <div><strong>{title}</strong><p>{text}</p></div>
            </li>
          ))}
        </ul>
        <p className="local-notice-account">{before}<strong>{t("Menu da conta → Conta")}</strong>{after}</p>
      </div>
    </Dialog>
  );
}
