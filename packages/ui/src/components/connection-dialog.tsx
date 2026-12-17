"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { LocalOffer } from "@feito/core/portability/bring";
import { bringLabel, countWord } from "../client/bring-labels";
import { serverAddress, serverHost } from "../client/server-address";
import { translateMessage } from "../client/locale";
import { IconCheck, IconMonitor, IconGlobe } from "./icons";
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

export type BringLocalDialogProps = {
  /** What `connect` offered right after a new account was connected; closed without it. */
  offer?: { offer: LocalOffer; origin: string; email: string };
  onClose: () => void;
  /** Brings the local space into the account. */
  bring: (offer: LocalOffer) => Promise<void>;
};

/**
 * The step after connecting a new account on a computer whose local space has tasks: bring them along, or keep
 * the two apart. It stands on its own so it survives the screens remounting when the open space changes.
 */
export function BringLocalDialog({ offer: offered, onClose, bring }: BringLocalDialogProps) {
  const t = useT();
  const offer = offered?.offer;
  const host = offered ? serverHost(offered.origin) : "";
  const email = offered?.email ?? "";
  // An empty account takes the local space by default; one with tasks keeps it apart unless asked.
  const [bringing, setBringing] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (offer) setBringing(offer.account.empty);
    setError(undefined);
  }, [offer]);
  const title = t("Conectar a um servidor");

  const decide = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !offer) return;
    if (!bringing) { onClose(); return; }
    setError(undefined);
    setBusy(true);
    try {
      await bring(offer);
      onClose();
    } catch (failure) {
      setError(failureText(failure, "Não foi possível levar as tarefas para a conta."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!offer} onClose={() => { if (!busy) onClose(); }} title={title} width={440}>
      {offer && (
        <form className="dialog-b connection-form" onSubmit={decide} aria-label={title}>
          <div className="connection-offer">
            <p className="connection-offer-title">{offer.account.empty
              ? t("Levar suas tarefas para {0}?", [host]) : t("A conta e este computador já têm tarefas")}</p>
            <p className="hint">{offer.account.empty
              ? t("Esta conta ainda está vazia. Tudo o que você fez no espaço local pode ir para ela e passar a sincronizar.")
              : t("Nada se perde. Escolha se o espaço local continua à parte ou se junta à conta.")}</p>
          </div>
          <div className="connection-compare">
            <SpaceCard icon={<IconMonitor />} name={t("Espaço local")} where={t("Neste computador")} counts={offer.local} />
            <SpaceCard icon={<IconGlobe />} name={host} where={offer.account.empty ? t("Conta nova") : email} counts={offer.account}
              empty={offer.account.empty} />
          </div>
          <fieldset className="choice-pick" disabled={busy}>
            <legend className="sr-only">{t("O que fazer com o espaço local")}</legend>
            {offer.account.empty ? <>
              <Choice checked={bringing} onPick={() => setBringing(true)} label={t("Levar minhas tarefas")}
                hint={t("Projetos, etiquetas, anexos e histórico vão para a conta. O espaço local sai da lista: nada fica duplicado.")} />
              <Choice checked={!bringing} onPick={() => setBringing(false)} label={t("Começar com a conta vazia")}
                hint={t("O espaço local continua aqui, separado.")} />
            </> : <>
              <Choice checked={!bringing} onPick={() => setBringing(false)} label={t("Manter separados")}
                hint={t("A conta abre como outro espaço. Troque entre os dois pelo menu do nome, quando quiser.")} />
              <Choice checked={bringing} onPick={() => setBringing(true)} label={t("Juntar na conta")}
                hint={t("As tarefas locais entram na conta, sem apagar nada do servidor. O espaço local sai da lista.")} />
            </>}
          </fieldset>
          {error && <p className="field-error" role="alert">{error}</p>}
          <div className="named-details-actions">
            <button type="submit" className="btn primary" disabled={busy} data-autofocus>
              {busy ? t("Levando…") : !bringing ? t("Abrir {0}", [host])
                : bringLabel(offer.account.empty, offer.local.tasks)}
            </button>
          </div>
          {offer.account.empty && bringing && <p className="hint">{t("Dá para desfazer: exporte um backup da conta e restaure no espaço local.")}</p>}
        </form>
      )}
    </Dialog>
  );
}

function SpaceCard({ icon, name, where, counts, empty }: {
  icon: ReactNode; name: string; where: string; counts: LocalOffer["local"]; empty?: boolean;
}) {
  const t = useT();
  return (
    <div className="connection-space">
      <span className="connection-space-name">{icon}<span>{name}</span></span>
      <span className="connection-space-where">{where}</span>
      <span className="connection-space-counts">
        <span><b>{counts.tasks}</b>{countWord("tasks", counts.tasks, empty)}</span>
        {!empty && <span><b>{counts.projects}</b>{countWord("projects", counts.projects)}</span>}
      </span>
    </div>
  );
}

function Choice({ checked, onPick, label, hint }: { checked: boolean; onPick: () => void; label: string; hint: string }) {
  return (
    <label>
      <input type="radio" name="connection-offer" checked={checked} onChange={onPick} />
      <span className="set-text"><span className="set-label">{label}</span><span>{hint}</span></span>
    </label>
  );
}
