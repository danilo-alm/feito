"use client";

import { useT } from "@feito/ui/components/language";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AccountLinkInfo } from "@feito/core/admin";
import { api, ApiFailure, errorMessage } from "@feito/ui/client/api";
import { Logo } from "@feito/ui/components/icons";
import { Dialog } from "@feito/ui/components/ui";
import { BrowserLink as Link, browserRouter, safeNext, useBrowserRoute } from "@/browser/navigation";
import { openLocalSpace, persistBrowserData, useWorkspaceStatus, workspace } from "@/browser/client";
import { discardMessage } from "./sync-labels";

function AuthFrame({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <main id="conteudo" style={{ width: "100%", maxWidth: 400, display: "flex", flexDirection: "column", gap: 28 }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, textAlign: "center" }}>
          <span className="adm-logo"><Logo size={48} /></span>
          <h1 style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-0.015em" }}>{title}</h1>
          <p className="sub" style={{ fontSize: 14 }}>{subtitle}</p>
        </div>
        {children}
        {footer && <p className="hint" style={{ textAlign: "center", lineHeight: 1.5 }}>{footer}</p>}
      </main>
    </div>
  );
}

export function LoginForm() {
  const t = useT();
  const route = useBrowserRoute();
  const status = useWorkspaceStatus();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const openLocal = async () => {
    setBusy(true);
    setError(null);
    try {
      await openLocalSpace();
      browserRouter.replace(safeNext(route));
    } catch {
      setError(t("Não foi possível abrir o espaço neste navegador. Verifique o armazenamento e tente de novo."));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const session = await api.auth.login(email.trim(), password);
      persistBrowserData();
      browserRouter.replace(session.mustChangePassword ? "/change-password" : safeNext(route));
    } catch (failure) {
      setPassword("");
      if (failure instanceof ApiFailure && failure.code === "RATE_LIMITED") {
        setError(t("Muitas tentativas. Aguarde alguns minutos e tente de novo."));
      } else if (failure instanceof ApiFailure && failure.code === "INVALID_CREDENTIALS") {
        setError("E-mail ou senha incorretos.");
      } else {
        setError(errorMessage(failure));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame title={t("Entrar no Feito")} subtitle={t("Suas tarefas, nesta instalação.")}
      footer={t("Sem cadastro público. Quem administra esta instalação cria contas e ajuda a recuperar o acesso.")}>
      <form className="panel" style={{ display: "flex", flexDirection: "column", gap: 16, padding: 24 }} onSubmit={submit} noValidate>
        {error && <div className="banner error" role="alert">{error}</div>}
        <div className="field">
          <label htmlFor="email">{t("E-mail")}</label>
          <input id="email" className="input" type="email" autoComplete="username" required autoFocus
            value={email} onChange={(event) => setEmail(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="password">{t("Senha")}</label>
          <input id="password" className="input" type="password" autoComplete="current-password" required
            value={password} onChange={(event) => setPassword(event.target.value)} aria-describedby="password-hint" />
          <span id="password-hint" className="hint">{t("Senha com 5 a 128 caracteres.")}</span>
        </div>
        <button type="submit" className="btn primary lg" style={{ justifyContent: "center", width: "100%" }}
          disabled={busy || !email.trim() || !password}>
          {busy ? t("Entrando…") : t("Entrar")}
        </button>
      </form>
      <button type="button" className="btn" disabled={busy} style={{ justifyContent: "center" }}
        onClick={() => void openLocal()}>{t("Usar neste navegador, sem conta")}</button>
      {status.loaded && <Link href={safeNext(route)} className="text-btn" style={{ alignSelf: "center" }}>
        {status.space.kind === "account" ? t("Voltar à cópia neste navegador") : t("Voltar ao espaço sem conta")}
      </Link>}
    </AuthFrame>
  );
}

function useNewPassword() {
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const length = [...next].length;
  return { next, setNext, confirm, setConfirm, length, valid: length >= 5 && length <= 128 && confirm === next };
}

function NewPasswordFields({ password: { next, setNext, confirm, setConfirm, length } }: { password: ReturnType<typeof useNewPassword> }) {
  const t = useT();
  const tooShort = next.length > 0 && length < 5;
  const tooLong = length > 128;
  const mismatch = confirm.length > 0 && confirm !== next;
  return <>
    <div className="field">
      <label htmlFor="new">{t("Nova senha")}</label>
      <input id="new" className="input" type="password" autoComplete="new-password" aria-describedby="new-hint"
        aria-invalid={tooShort || tooLong} value={next} onChange={(event) => setNext(event.target.value)} />
      <span id="new-hint" className={tooShort || tooLong ? "field-error" : "hint"}>
        {tooLong ? t("Use no máximo 128 caracteres.") : t("Senha com 5 a 128 caracteres{0}.", [next ? ` · ${length}` : ""])}
      </span>
    </div>
    <div className="field">
      <label htmlFor="confirm">{t("Repita a nova senha")}</label>
      <input id="confirm" className="input" type="password" autoComplete="new-password" aria-invalid={mismatch}
        aria-describedby={mismatch ? "confirm-error" : undefined} value={confirm} onChange={(event) => setConfirm(event.target.value)} />
      {mismatch && <span id="confirm-error" className="field-error">{t("As senhas não conferem.")}</span>}
    </div>
  </>;
}

/** O que a pessoa abre ao receber um convite ou um link de senha de quem administra. */
export function AccountLinkForm({ token }: { token: string }) {
  const t = useT();
  const password = useNewPassword();
  const [info, setInfo] = useState<AccountLinkInfo>();
  const [failure, setFailure] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    setFailure(undefined);
    api.auth.readLink(token).then((link) => { if (active) setInfo(link); }, (reason: unknown) => { if (active) setFailure(reason); });
    return () => { active = false; };
  }, [token, attempt]);

  if (failure) {
    // Um endereço cortado ao copiar também não vale: o servidor recusa o formato.
    const gone = failure instanceof ApiFailure && ["LINK_EXPIRED", "VALIDATION_FAILED"].includes(failure.code);
    return <AuthFrame title={gone ? t("Este link não vale mais") : t("Não foi possível abrir o link")}
      subtitle={gone ? t("Ele já foi usado ou passou do prazo.") : errorMessage(failure)}>
      <div className="panel adm-form adm-unlock">
        {gone && <p>{t("Peça um novo a quem administra esta instalação.")}</p>}
        {gone ? <Link className="btn lg adm-wide" href="/sign-in">{t("Ir para a entrada")}</Link>
          : <button type="button" className="btn lg adm-wide" onClick={() => setAttempt(attempt + 1)}>{t("Tentar de novo")}</button>}
      </div>
    </AuthFrame>;
  }
  if (!info) return <main id="conteudo" className="empty" aria-busy="true" style={{ paddingTop: "min(20vh, 120px)" }}><p role="status">{t("Abrindo o link…")}</p></main>;

  const invite = info.kind === "invite";
  const open = invite && !info.email;
  const host = window.location.host;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !password.valid) return;
    if (open && (!email.trim() || !field.current!.checkValidity())) return setError(t("Confira o e-mail."));
    setBusy(true);
    setError(undefined);
    let account: string;
    try {
      account = (await api.auth.acceptLink({ token, password: password.next, ...open && { email: email.trim() } })).email;
    } catch (reason) {
      setBusy(false);
      if (reason instanceof ApiFailure && reason.code === "LINK_EXPIRED") setFailure(reason);
      else setError(errorMessage(reason));
      return;
    }
    // A senha já vale. Se a entrada falhar, a pessoa entra pela tela normal.
    try {
      await api.auth.login(account, password.next);
      persistBrowserData();
      browserRouter.replace("/today");
    } catch {
      browserRouter.replace("/sign-in?reauthenticate=1");
    }
  };
  return (
    <AuthFrame title={!invite ? t("Escolha uma nova senha") : open ? t("Crie sua conta") : t("Crie sua senha")}
      subtitle={!invite ? t("Para {0}.", [info.email!]) : open ? t("Você recebeu um convite para {0}.", [host]) : t("Sua conta em {0} é {1}.", [host, info.email!])}
      footer={!invite ? t("As outras sessões abertas e as chaves MCP serão encerradas.")
        : t("Convite de {0}, que administra esta instalação e pode ver o seu e-mail e o espaço que você usa.", [info.createdBy])}>
      <form className="panel adm-form adm-unlock" onSubmit={(event) => void submit(event)} noValidate>
        {error && <div className="banner error" role="alert">{error}</div>}
        {open ? <div className="field">
          <label htmlFor="link-email">{t("E-mail")}</label>
          <input ref={field} id="link-email" className="input" type="email" autoComplete="username" required autoFocus placeholder={t("pessoa@exemplo.org")}
            value={email} onChange={(event) => setEmail(event.target.value)} aria-describedby="link-email-hint" />
          <span id="link-email-hint" className="hint">{t("É com ele que você vai entrar.")}</span>
        </div> : <input type="email" autoComplete="username" value={info.email!} readOnly hidden />}
        <NewPasswordFields password={password} />
        <button type="submit" className="btn primary lg adm-wide" disabled={busy || !password.valid || (open && !email.trim())}>
          {busy ? t("Aguarde…") : invite ? t("Criar conta e entrar") : t("Salvar e entrar")}
        </button>
      </form>
    </AuthFrame>
  );
}

export function ChangePasswordForm() {
  const t = useT();
  const status = useWorkspaceStatus();
  const provisional = status.provisional;
  const [current, setCurrent] = useState("");
  const password = useNewPassword();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [pending, setPending] = useState(0);
  const cancel = useRef<HTMLButtonElement>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !password.valid || !current) return;
    setBusy(true);
    setError(null);
    try {
      await api.auth.changePassword(current, password.next);
      browserRouter.replace("/today");
    } catch (failure) {
      if (failure instanceof ApiFailure && failure.code === "INVALID_CREDENTIALS") setError(t("A senha atual não confere."));
      else setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const logout = async (confirmed = false) => {
    try {
      const { pending } = await workspace.logout(confirmed, status.epoch);
      if (pending) setPending(pending);
      else browserRouter.replace("/sign-in");
    } catch {
      setError(t("Não foi possível apagar os dados da conta neste navegador. Tente de novo."));
    }
  };

  return (
    <AuthFrame
      title={provisional ? t("Defina sua senha") : t("Trocar senha")}
      subtitle={provisional ? t("Você entrou com uma senha provisória. Escolha uma nova para continuar.") : t("As outras sessões abertas serão encerradas.")}
      footer={provisional ? <button type="button" className="text-btn" onClick={() => void logout()}>{t("Sair")}</button> : <Link href="/account" className="text-btn">{t("Voltar à conta")}</Link>}
    >
      <form className="panel" style={{ display: "flex", flexDirection: "column", gap: 16, padding: 24 }} onSubmit={submit} noValidate>
        {error && <div className="banner error" role="alert">{error}</div>}
        <div className="field">
          <label htmlFor="current">{provisional ? t("Senha provisória") : t("Senha atual")}</label>
          <input id="current" className="input" type="password" autoComplete="current-password" autoFocus
            value={current} onChange={(event) => setCurrent(event.target.value)} />
        </div>
        <NewPasswordFields password={password} />
        <button type="submit" className="btn primary lg" style={{ justifyContent: "center", width: "100%" }}
          disabled={busy || !current || !password.valid}>
          {busy ? t("Salvando…") : t("Salvar nova senha")}
        </button>
      </form>
      <Dialog open={pending > 0} onClose={() => setPending(0)} title={t("Sair e descartar alterações?")} initialFocus={cancel}
        footer={<>
          <button ref={cancel} type="button" className="btn ghost" onClick={() => setPending(0)}>{t("Cancelar")}</button>
          <button type="button" className="btn danger" onClick={() => void logout(true)}>{t("Sair e descartar")}</button>
        </>}>
        <div className="dialog-b">{discardMessage(pending)}</div>
      </Dialog>
    </AuthFrame>
  );
}
