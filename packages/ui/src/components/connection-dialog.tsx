"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { serverAddress, serverHost } from "../client/server-address";
import { translateMessage } from "../client/locale";
import { IconCheck, IconGlobe } from "./icons";
import { useT } from "./language";
import { Dialog } from "./ui";

/** What the first step found at the address. `elsewhere` is a server this app can only open, not sign in to. */
export type ServerFound = { origin: string; version?: string; elsewhere?: boolean };

export type ConnectionDialogProps = {
  open: boolean;
  onClose: () => void;
  /** The connection being changed. Without it, the dialog connects a new server. */
  editing?: { origin: string; email: string };
  /** Checks that a Feito answers at the origin, before anything asks for the password. */
  probe: (origin: string) => Promise<ServerFound>;
  /** Signs in. The dialog closes when this settles without an error. */
  connect: (origin: string, email: string, password: string) => Promise<void>;
  /** Leaves for a server found `elsewhere`. */
  openElsewhere?: (origin: string) => void;
};

const failureText = (failure: unknown, fallback: string) =>
  translateMessage(failure instanceof Error ? failure.message : typeof failure === "string" ? failure : fallback);

/**
 * Connecting in two steps, so each field stays on screen while it is typed: first the address, checked
 * before anything else; then the account, at the server that was found.
 */
export function ConnectionDialog({ open, onClose, editing, probe, connect, openElsewhere }: ConnectionDialogProps) {
  const t = useT();
  const [address, setAddress] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [found, setFound] = useState<ServerFound>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const addressField = useRef<HTMLInputElement>(null);
  const emailField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);

  const editingOrigin = editing?.origin;
  const editingEmail = editing?.email;
  useEffect(() => {
    if (!open) return;
    setAddress(editingOrigin ? serverHost(editingOrigin) : "");
    setEmail(editingEmail ?? "");
    setPassword("");
    setFound(undefined);
    setError(undefined);
  }, [open, editingOrigin, editingEmail]);

  // Each step starts at its first empty field; the dialog itself places the focus when it opens.
  const focusSoon = (field: { current: HTMLInputElement | null }) => requestAnimationFrame(() => field.current?.focus());

  const close = () => { if (!busy) onClose(); };
  const host = found ? serverHost(found.origin) : "";
  const moved = editing && found && found.origin !== editing.origin;

  const check = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(undefined);
    let origin: string;
    try { origin = serverAddress(address); } catch (failure) { setError(failureText(failure, "")); return; }
    setBusy(true);
    try {
      const server = await probe(origin);
      setFound(server);
      if (!server.elsewhere) focusSoon(email.trim() ? passwordField : emailField);
    } catch (failure) {
      setError(failureText(failure, "Não encontramos um Feito neste endereço. Confira o endereço e a conexão."));
    } finally {
      setBusy(false);
    }
  };

  const signIn = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !found) return;
    if (found.elsewhere) { openElsewhere?.(found.origin); return; }
    const secret = password;
    setPassword("");
    setError(undefined);
    setBusy(true);
    try {
      await connect(found.origin, email.trim(), secret);
      onClose();
    } catch (failure) {
      setError(failureText(failure, "Não foi possível concluir a ação."));
    } finally {
      setBusy(false);
    }
  };

  const back = () => { setFound(undefined); setPassword(""); setError(undefined); focusSoon(addressField); };
  const title = editing ? t("Editar conexão") : t("Conectar a um servidor");

  return (
    <Dialog open={open} onClose={close} title={title} width={440}>
      {!found ? (
        <form className="dialog-b connection-form" onSubmit={check} aria-label={title}>
          <p className="connection-step">{t("Passo {0} de 2", [1])}</p>
          <label className="ps-field">
            <span className="lbl">{editing ? t("Para onde o servidor foi?") : t("Onde está o seu Feito?")}</span>
            <input ref={addressField} className="inline-input" type="text" inputMode="url" autoCapitalize="none" autoCorrect="off"
              spellCheck={false} autoComplete="url" placeholder="feito.exemplo.com" value={address} disabled={busy} required data-autofocus
              onChange={(event) => { setAddress(event.target.value); setError(undefined); }} />
          </label>
          {error && <p className="field-error" role="alert">{error}</p>}
          <div className="named-details-actions">
            <button type="submit" className="btn primary" disabled={busy || !address.trim()}>{busy ? t("Procurando…") : t("Continuar")}</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={close}>{t("Cancelar")}</button>
          </div>
        </form>
      ) : (
        <form className="dialog-b connection-form" onSubmit={signIn} aria-label={title}>
          <p className="connection-step">{t("Passo {0} de 2", [2])}</p>
          <p className={`connection-found${found.elsewhere ? " elsewhere" : ""}`} role="status">
            {found.elsewhere ? <IconGlobe /> : <IconCheck />}
            <span>{found.elsewhere ? host
              : found.version ? t("Feito {0} encontrado neste endereço", [found.version]) : t("Feito encontrado neste endereço")}</span>
          </p>
          {found.elsewhere ? (
            <p className="hint">{t("{0} é outro servidor. O Feito abre esse endereço para você entrar lá. A cópia e a fila desta conta continuam neste navegador.", [host])}</p>
          ) : <>
            {moved && <p className="hint">{t("Entre com a mesma conta. A cópia e a fila deste aparelho passam a sincronizar com o novo endereço.")}</p>}
            <fieldset disabled={busy} className="connection-fields">
              <label className="ps-field"><span className="lbl">{t("E-mail")}</span>
                <input ref={emailField} className="inline-input" type="email" required autoComplete="username" value={email}
                  onChange={(event) => { setEmail(event.target.value); setError(undefined); }} /></label>
              <label className="ps-field"><span className="lbl">{t("Senha")}</span>
                <input ref={passwordField} className="inline-input" type="password" required autoComplete="current-password" value={password}
                  onChange={(event) => { setPassword(event.target.value); setError(undefined); }} /></label>
            </fieldset>
          </>}
          {error && <p className="field-error" role="alert">{error}</p>}
          <div className="named-details-actions">
            <button type="submit" className="btn primary" disabled={busy}>
              {busy ? t("Conectando…") : found.elsewhere ? t("Abrir {0}", [host]) : t("Entrar em {0}", [host])}
            </button>
            <button type="button" className="btn ghost" disabled={busy} onClick={back}>{t("Trocar endereço")}</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
