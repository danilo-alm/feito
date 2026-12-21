"use client";
import { useRef, useState } from "react";
import type { Session } from "@feito/core/types";
import { civilDate, dayText, timeText } from "../client/admin";
import { api } from "../client/api";
import { daysBetween } from "../client/dates";
import { setQueryData } from "../client/store";
import { useAccountSession, useApp } from "./app";
import { useT } from "./language";
import { Dialog } from "./ui";

/** Alguém trocou a senha por um link da administração: a pessoa fica sabendo no primeiro acesso depois disso. */
export function PasswordNoticeDialog() {
  const t = useT();
  const app = useApp();
  const notice = useAccountSession().data?.passwordNotice;
  const [closed, setClosed] = useState(false);
  const [shown, setShown] = useState(notice);
  const mine = useRef<HTMLButtonElement>(null);
  if (notice && notice !== shown) setShown(notice);
  if (!shown) return null;
  const days = daysBetween(app.reference, civilDate(shown.at, app.timezone));
  const day = days === 0 ? t("Hoje") : days === -1 ? t("Ontem") : dayText(shown.at, app);
  const dismiss = async () => {
    setClosed(true);
    if (await app.run(async () => { await api.auth.dismissPasswordNotice(); return true; })) {
      setQueryData<Session>("session", (session) => session && { ...session, passwordNotice: undefined });
    }
  };
  return (
    <Dialog open={!!notice && !closed} onClose={() => setClosed(true)} title={t("Sua senha mudou")} width={440} initialFocus={mine} footer={<>
      <button type="button" className="btn ghost" onClick={() => { setClosed(true); app.account.server?.changePassword(); }}>{t("Trocar senha")}</button>
      <button ref={mine} type="button" className="btn primary" onClick={() => void dismiss()}>{t("Fui eu")}</button>
    </>}>
      <div className="dialog-b adm-dialog">
        <p>{t("{0}, às {1}, alguém escolheu uma nova senha para esta conta usando um link criado por {2}.", [day, timeText(shown.at, app), shown.by])}</p>
        <p className="hint">{t("Se foi você, está tudo certo. Se não foi, troque a senha agora e fale com quem administra esta instalação.")}</p>
      </div>
    </Dialog>
  );
}
