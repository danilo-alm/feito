import { useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useT } from "@feito/ui/components/language";
import { Dialog } from "@feito/ui/components/ui";
import { recoveryFailure, type OpenFailure } from "./data/desktop";
import { desktop } from "./data/native";
import { formatRecoveryCode, recoveryCodeLength } from "./recovery-key";

/** `hasCode`: existe uma chave de recuperação para estes dados. */
export type StorageFailure = { reason: OpenFailure; hasCode: boolean };

const typedLength = (text: string) => text.replace(/ /g, "").length;

function RecoveryForm({ reason, onOpened, onLost }: { reason: OpenFailure; onOpened: () => void; onLost: () => void }) {
  const t = useT();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const caret = useRef<number | undefined>(undefined);
  const typed = typedLength(code);

  // Agrupar reescreve o campo; o cursor volta ao caractere em que a pessoa estava.
  useLayoutEffect(() => {
    if (caret.current !== undefined) input.current?.setSelectionRange(caret.current, caret.current);
    caret.current = undefined;
  });

  const change = (event: ChangeEvent<HTMLInputElement>) => {
    const { value, selectionStart } = event.target;
    const next = formatRecoveryCode(value);
    caret.current = selectionStart === null || selectionStart === value.length
      ? next.length : formatRecoveryCode(value.slice(0, selectionStart)).length;
    setCode(next);
    setError(undefined);
  };

  const reject = (message: string) => {
    setError(message);
    input.current?.focus();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!typed) return reject(t("Digite o código para abrir."));
    if (typed < recoveryCodeLength) return reject(t("O código tem {0} caracteres. Faltam {1}.", [recoveryCodeLength, recoveryCodeLength - typed]));
    setBusy(true);
    try {
      await desktop.recoveryKey?.open(code.replace(/ /g, ""));
      onOpened();
    } catch (failure) {
      setBusy(false);
      reject({
        "wrong-code": t("Este código não abre estes dados. Confira e corrija."),
        damaged: t("O código está certo, mas os arquivos dos seus dados estão danificados."),
        "vault-unavailable": t("O cofre do sistema não aceitou a chave. Libere o acesso e abra de novo."),
        "newer-version": t("Os dados deste computador foram gravados por uma versão mais nova. Instale a versão mais recente e abra o Feito de novo."),
        "key-missing": t("O cofre do sistema não aceitou a chave. Libere o acesso e abra de novo."),
        unreadable: t("O código está certo, mas os arquivos dos seus dados estão danificados."),
        storage: t("O Feito não conseguiu ler seus dados. Veja se há espaço livre no disco e se você tem permissão para usar a pasta de dados."),
      }[recoveryFailure(failure)]);
    }
  };

  return (
    <form className="recovery-form" onSubmit={(event) => void submit(event)} noValidate>
      <div className="desktop-error-message">
        <h1 className="title">{t("Digite sua chave de recuperação")}</h1>
        <p>{reason === "unreadable"
          ? t("A chave que está no cofre do sistema não abre seus dados. Eles continuam neste computador e abrem com o código que você guardou.")
          : t("O cofre do sistema perdeu a chave dos seus dados. Eles continuam neste computador e abrem com o código que você guardou.")}</p>
      </div>
      <div className="ps-field">
        <label className="lbl" htmlFor="recovery-code">{t("Chave de recuperação")}</label>
        <input ref={input} id="recovery-code" className="inline-input recovery-input" type="text" value={code} autoFocus readOnly={busy}
          autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
          placeholder={t("{0} letras e números", [recoveryCodeLength])} aria-invalid={!!error} aria-describedby="recovery-note" onChange={change} />
        <span id="recovery-note" className="recovery-note">
          {error ? <span className="field-error" role="alert">{error}</span> : typed > 0 && t("{0} de {1}", [typed, recoveryCodeLength])}
        </span>
      </div>
      <div className="desktop-inline recovery-actions">
        <button type="submit" className="btn primary" aria-disabled={busy}>{busy ? t("Abrindo…") : t("Abrir meus dados")}</button>
        <button type="button" className="text-btn recovery-lost" disabled={busy} onClick={onLost}>{t("Perdi o código")}</button>
      </div>
    </form>
  );
}

/** Tela de quando os dados locais não abrem. Cada motivo tem a própria saída. */
export function StorageError({ failure: { reason, hasCode }, onOpen, onStartOver }: {
  failure: StorageFailure;
  onOpen: () => void;
  onStartOver: () => void;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const [opened, setOpened] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);

  if (opened) return (
    <main id="conteudo" className="desktop-space-start storage-error">
      <div className="desktop-error-message" role="status">
        <h1 className="title">{t("Seus dados abriram")}</h1>
        <p>{t("A chave voltou para o cofre. Da próxima vez, o Feito abre direto.")}</p>
      </div>
      <div className="desktop-inline">
        <button type="button" className="btn primary" autoFocus onClick={onOpen}>{t("Continuar")}</button>
      </div>
    </main>
  );

  const [title, explanation, action] = {
    "key-missing": [
      t("O cofre perdeu a chave dos seus dados"),
      t("Sem ela, as tarefas guardadas neste computador não abrem. O que já foi sincronizado continua nos servidores."),
    ],
    unreadable: [
      t("A chave do cofre não abre seus dados"),
      t("O cofre do sistema tem outra chave, ou os arquivos estão danificados. O que já foi sincronizado continua nos servidores."),
    ],
    "vault-unavailable": [
      t("Libere o cofre para abrir o Feito"),
      t("A chave dos seus dados fica no cofre de senhas do sistema, que está bloqueado ou recusou o acesso. Seus dados estão guardados."),
      t("Permitir acesso ao cofre"),
    ],
    "newer-version": [
      t("Atualize o Feito para abrir estes dados"),
      t("Os dados deste computador foram gravados por uma versão mais nova. Instale a versão mais recente e abra o Feito de novo."),
    ],
    storage: [
      t("O Feito não conseguiu ler seus dados"),
      t("Veja se há espaço livre no disco e se você tem permissão para usar a pasta de dados do Feito. Depois, abra por aqui."),
      t("Abrir meus dados"),
    ],
  }[reason];
  const canStartOver = reason === "key-missing" || reason === "unreadable";

  return (
    <main id="conteudo" className="desktop-space-start storage-error">
      {hasCode ? <RecoveryForm reason={reason} onOpened={() => setOpened(true)} onLost={() => setConfirming(true)} /> : (
        <>
          <div role="alert" className="desktop-error-message">
            <h1 className="title">{title}</h1>
            <p>{explanation}</p>
          </div>
          {canStartOver && <p className="recovery-tip">{reason === "unreadable"
            ? t("Tem um backup do cofre ou da pasta de dados do Feito? Restaure-o e abra o Feito de novo.")
            : t("Tem um backup do cofre do sistema? Restaure-o e abra o Feito de novo.")}</p>}
          <div className="desktop-inline">
            {action && <button type="button" className="btn primary" onClick={onOpen}>{action}</button>}
            {canStartOver && <button type="button" className="btn" onClick={() => setConfirming(true)}>{t("Abrir o Feito vazio…")}</button>}
          </div>
        </>
      )}
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t("Abrir o Feito vazio?")}
        width={440}
        initialFocus={cancel}
        footer={(
          <>
            <button ref={cancel} type="button" className="btn ghost" onClick={() => setConfirming(false)}>{t("Cancelar")}</button>
            <button type="button" className="btn danger" onClick={onStartOver}>{t("Abrir vazio")}</button>
          </>
        )}
      >
        <div className="dialog-b desktop-error-details">
          <p>{t("As tarefas que só existem neste computador deixam de aparecer. As dos servidores voltam quando você entrar de novo.")}</p>
          <p>{hasCode
            ? t("Nada é apagado. Se você achar o código, os arquivos antigos estarão na pasta “recovery”.")
            : t("Nada é apagado. Os arquivos antigos ficam na pasta “recovery”, dentro da pasta de dados do Feito.")}</p>
        </div>
      </Dialog>
    </main>
  );
}
