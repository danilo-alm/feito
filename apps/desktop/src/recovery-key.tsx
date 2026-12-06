import { Skeleton, SkeletonBlock } from "@feito/ui/components/skeleton";
import { useEffect, useRef, useState } from "react";
import { useT } from "@feito/ui/components/language";
import { IconLock } from "@feito/ui/components/icons";
import { SettingsGroup } from "@feito/ui/components/settings";
import { Dialog } from "@feito/ui/components/ui";
import type { RecoveryKey } from "./data/desktop";
import type { Confirm } from "./space-storage";

export const recoveryCodeLength = 28;

/** Maiúsculas em grupos de quatro, como o código aparece ao ser criado. */
export const formatRecoveryCode = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, "")
  .slice(0, recoveryCodeLength).replace(/(.{4})(?=.)/g, "$1 ");

/** Uma chave para tudo o que está guardado neste computador. Criar é opcional. */
export function RecoveryKeyRow({ recoveryKey, busy, perform, confirm }: {
  recoveryKey: RecoveryKey; busy: boolean; perform: (action: () => Promise<unknown>) => void; confirm: Confirm;
}) {
  const t = useT();
  const [exists, setExists] = useState<boolean>();
  const [readError, setReadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [code, setCode] = useState<string>();
  const [copied, setCopied] = useState(false);
  const copyButton = useRef<HTMLButtonElement>(null);
  // Sem saber se já existe uma chave, o botão fica indisponível para não trocá-la sem aviso.
  useEffect(() => {
    let active = true;
    setReadError(false);
    void recoveryKey.exists().then(
      (result) => { if (active) setExists(result); },
      () => { if (active) setReadError(true); },
    );
    return () => { active = false; };
  }, [recoveryKey, attempt]);

  const create = () => perform(async () => {
    if (exists && !await confirm({
      title: t("Criar outra chave de recuperação?"),
      body: t("O código que você guardou deixa de funcionar."),
      confirmLabel: t("Criar outra"),
    })) return;
    setCopied(false);
    setCode(await recoveryKey.create());
    setExists(true);
  });
  const copy = async () => {
    if (!code) return;
    // Sem permissão de área de transferência, o código continua selecionável.
    setCopied(await navigator.clipboard.writeText(formatRecoveryCode(code)).then(() => true, () => false));
  };

  return (
    <SettingsGroup id="chave-recuperacao" title={t("Segurança")}>
      <div className="set-card">
        <div className="set-row space-setting">
          <span className="set-icon" aria-hidden="true"><IconLock /></span>
          <span className="set-text">
            <span className="set-label">{t("Chave de recuperação")}</span>
            <span className="hint">{t("Abre seus dados se o cofre do sistema perder a chave.")}</span>
          </span>
          <span className="set-control">
            {exists === undefined ? (readError ? <>
              <span className="sr-only" role="alert">{t("Não foi possível abrir ou gravar os dados neste computador.")}</span>
              <button type="button" className="btn" onClick={() => setAttempt((value) => value + 1)}>{t("Tentar de novo")}</button>
            </> : <Skeleton><SkeletonBlock width={66} height={32} /></Skeleton>)
              : <button type="button" className="btn" disabled={busy} onClick={create}
              aria-label={exists ? t("Criar outra chave de recuperação") : t("Criar chave de recuperação")}>
              {exists ? t("Criar outra…") : t("Criar")}
            </button>}
          </span>
        </div>
      </div>
      {/* Só “Já guardei” fecha: o código não aparece de novo. */}
      <Dialog open={code !== undefined} onClose={() => undefined} hideHeader title={t("Guarde esta chave")} width={440} initialFocus={copyButton}
        footer={(
          <>
            <button ref={copyButton} type="button" className="btn" onClick={() => void copy()}>{copied ? t("Copiado") : t("Copiar")}</button>
            <button type="button" className="btn primary" onClick={() => setCode(undefined)}>{t("Já guardei")}</button>
          </>
        )}>
        <div className="dialog-h"><h2>{t("Guarde esta chave")}</h2></div>
        <div className="dialog-b recovery-new">
          <p>{t("Anote ou salve fora deste computador. Ela não aparece de novo.")}</p>
          <code className="recovery-code">{code && formatRecoveryCode(code)}</code>
        </div>
      </Dialog>
    </SettingsGroup>
  );
}
