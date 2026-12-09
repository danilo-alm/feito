import { ListSkeleton } from "@feito/ui/components/skeleton";
import { DEFAULT_LOCALE, knownLocale, translateMessage, translate as t } from "@feito/ui/client/locale";
import { useT } from "@feito/ui/components/language";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { desktop } from "./data/native";
import type { DesktopStatus } from "./data/desktop";
import { IconChevronRight, IconGlobe, IconMonitor, IconPlus } from "@feito/ui/components/icons";
import { SettingsGroup, SettingsLinkRow } from "@feito/ui/components/settings";
import { ReadFallback, Dialog } from "@feito/ui/components/ui";
import { RecoveryKeyRow } from "./recovery-key";
import { LocalSpace, ServerSpace } from "./space-details";
import { AttachmentStorage, serverName, useAttachmentUsage, type Confirm } from "./space-storage";

function syncLabel(status: DesktopStatus) {
  const count = status.server?.pending ?? 0;
  if (status.server?.syncPaused) return t("Sincronização pausada");
  if (status.version?.compatibility.status === "incompatible") return t("Versão incompatível");
  if (status.sync === "login") return count ? t("Sessão encerrada · {0} na fila", [count]) : t("Sessão encerrada");
  if (status.sync === "offline") return count ? t("Sem conexão · {0} na fila", [count]) : t("Sem conexão com o servidor");
  if (status.sync === "syncing") return t("Sincronizando…");
  if (status.sync === "error") return t("Sincronização interrompida");
  return status.sync === "current" ? t("Sincronizado") : t("Somente neste computador");
}

/** Lista de espaços, com um botão por linha. O resto de cada espaço fica na página dele. */
export function SpaceManager({ status, confirm }: { status: DesktopStatus; confirm?: Confirm }) {
  const t = useT();
  const [origin, setOrigin] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingOrigin, setEditingOrigin] = useState<string>();
  const [error, setError] = useState<string>();
  // `local` ou o endereço do servidor aberto em detalhes.
  const [details, setDetails] = useState<string>();
  const returnTo = useRef<string | undefined>(undefined);
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const { usage, error: usageError, loading: usageLoading, reload } = useAttachmentUsage(status);
  useEffect(() => {
    if (details) returnTo.current = details;
    else if (returnTo.current) rows.current.get(returnTo.current)?.focus();
  }, [details]);

  const perform = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : typeof failure === "string" ? failure : t("Não foi possível concluir a ação."));
    } finally {
      setBusy(false);
      void reload();
    }
  };
  const run = (action: () => Promise<unknown>) => { void perform(action); };

  const openForm = (server?: DesktopStatus["server"]) => {
    setEditingOrigin(server?.origin);
    setOrigin(server?.origin ?? "");
    setEmail(server?.email ?? "");
    setPassword("");
    setError(undefined);
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingOrigin(undefined);
    setPassword("");
    setError(undefined);
  };

  const connect = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const submittedPassword = password;
    setPassword("");
    void perform(async () => {
      if (editingOrigin) await desktop.updateConnection(editingOrigin, origin, email, submittedPassword);
      else await desktop.connect(origin, email, submittedPassword);
      closeForm();
    });
  };

  // O idioma do aparelho só abre o espaço: o primeiro acesso pergunta o idioma logo em seguida.
  const createLocal = () => void perform(() => desktop.createLocal(knownLocale() ?? DEFAULT_LOCALE));

  const deleteLocal = () => void perform(async () => {
    if (await confirm?.({
      title: t("Excluir o espaço local?"),
      body: t("Todas as tarefas, projetos, etiquetas e anexos deste espaço serão excluídos permanentemente deste computador."),
      confirmLabel: t("Excluir espaço local"),
      danger: true,
    })) {
      await desktop.deleteLocal();
      setDetails(undefined);
    }
  });

  const discardRejected = (id: string) => void perform(async () => {
    if (await confirm?.({
      title: t("Descartar a alteração rejeitada?"),
      body: t("O Feito vai restaurar o valor do servidor e continuar com as próximas alterações da fila."),
      confirmLabel: t("Descartar alteração"),
      danger: true,
    })) await desktop.discardRejected(id);
  });

  const isActive = (origin: string) => status.active === "server" && status.server?.origin === origin;
  const queued = (server: DesktopStatus["servers"][number]) => server.pending + (usage?.servers.get(server.origin)?.pending ?? 0);
  const summary = (server: DesktopStatus["servers"][number]) => {
    const active = isActive(server.origin);
    if (active && status.blocked) return t("O servidor recusou uma mudança");
    const label = active ? syncLabel(status) : server.syncPaused ? t("Sincronização pausada") : "";
    const count = queued(server);
    // Estes estados já trazem a fila no próprio texto.
    const counted = active && !server.syncPaused && server.pending > 0 && (status.sync === "offline" || status.sync === "login");
    return [label, count > 0 && !counted && t("{0} na fila", [count])].filter(Boolean).join(" · ");
  };
  const issue = (server: DesktopStatus["servers"][number]) => {
    const version = status.version?.compatibility.status === "compatible" ? undefined : status.version;
    if (!isActive(server.origin) || !(status.blocked || (status.error && status.sync !== "login") || server.notice || version)) return undefined;
    return (
      <div className="set-status space-issue">
        <div>
          {status.error && status.sync !== "login" && <span>{translateMessage(status.error)}</span>}
          {version?.compatibility.status === "server-behind" && <span role="status">
            {t("O servidor usa uma versão anterior à deste app. Alguns recursos podem não funcionar até você atualizar o Feito no servidor.")}</span>}
          {version && !(version.compatibility.status === "incompatible" && version.server && status.error) && <span>{t("Servidor {0} · este app {1}", [version.server ?? t("versão desconhecida"), version.app])}</span>}
          {server.notice && <span role="status">{translateMessage(server.notice)}</span>}
          {status.blocked && <span>{t("As próximas mudanças esperam por ela. Descartar restaura o valor do servidor.")}</span>}
        </div>
        {status.blocked && <button className="btn ghost danger" type="button" disabled={busy}
          onClick={() => discardRejected(status.blocked!)}>{t("Descartar…")}</button>}
      </div>
    );
  };
  const tone = (active: boolean) => `set-icon${active ? " tone-brand" : ""}`;
  const rowRef = (id: string) => (node: HTMLButtonElement | null) => {
    if (node) rows.current.set(id, node);
    else rows.current.delete(id);
  };

  const form = (
    <Dialog open={showForm} onClose={() => { if (!busy) closeForm(); }} title={editingOrigin ? t("Editar conexão") : t("Conectar a um servidor")} width={440}>
      <form className="dialog-b connection-form" onSubmit={connect} aria-label={editingOrigin ? t("Editar conexão") : t("Conectar a um servidor")}>
        <fieldset disabled={busy} className="connection-fields">
          <label className="ps-field">
            <span className="lbl">{t("Endereço HTTPS do Feito")}</span>
            <input className="inline-input" type="url" value={origin} placeholder={t("https://feito.exemplo.com")} autoComplete="url"
              required data-autofocus onChange={(event) => setOrigin(event.target.value)} />
          </label>
          <div className="connection-fields">
            <label className="ps-field">
              <span className="lbl">{t("E-mail")}</span>
              <input className="inline-input" type="email" value={email} autoComplete="username" required onChange={(event) => setEmail(event.target.value)} />
            </label>
            <label className="ps-field">
              <span className="lbl">{t("Senha")}</span>
              <input className="inline-input" type="password" value={password} autoComplete="current-password" required onChange={(event) => setPassword(event.target.value)} />
            </label>
          </div>
        </fieldset>
        <div className="named-details-actions">
          <button className="btn primary" type="submit" disabled={busy}>{busy ? t("Conectando…") : editingOrigin ? t("Salvar conexão") : t("Conectar")}</button>
          <button className="btn ghost" type="button" disabled={busy} onClick={closeForm}>{t("Cancelar")}</button>
        </div>
        {error && <p className="field-error" role="alert">{translateMessage(error)}</p>}
      </form>
    </Dialog>
  );
  const failure = error && !showForm && <p className="field-error" role="alert">{translateMessage(error)}</p>;

  const server = status.servers.find(({ origin }) => origin === details);
  if (server) return (
    <>
      <ServerSpace server={server} status={status} summary={summary(server) || t("Conectado")} issue={issue(server)} usage={usage} busy={busy} perform={run} confirm={confirm}
        onBack={() => setDetails(undefined)} onEdit={() => openForm(server)} />
      {form}
      {failure}
    </>
  );
  if (details === "local" && status.hasLocal) return (
    <>
      <LocalSpace active={status.active === "local"} usage={usage} busy={busy} onBack={() => setDetails(undefined)}
        onOpen={() => run(() => desktop.switchSpace("local"))} onDelete={deleteLocal} />
      {failure}
    </>
  );

  return (
    <>
      <SettingsGroup id="espacos" title={t("Espaços de trabalho")}>
        <div className="set-card">
          <div className="set-row space-row">
            {status.hasLocal ? (
              <button ref={rowRef("local")} type="button" className="space-open" onClick={() => setDetails("local")}>
                <span className={tone(status.active === "local")} aria-hidden="true"><IconMonitor /></span>
                <span className="set-text"><span className="set-label">{t("Espaço local")}</span><span className="hint">{t("Só neste computador")}</span></span>
              </button>
            ) : (
              <span className="space-open">
                <span className={tone(false)} aria-hidden="true"><IconMonitor /></span>
                <span className="set-text"><span className="set-label">{t("Espaço local")}</span><span className="hint">{t("Nenhum espaço local criado.")}</span></span>
              </span>
            )}
            {!status.hasLocal ? <button className="btn" type="button" disabled={busy} onClick={() => createLocal()}>{t("Criar")}</button>
              : status.active === "local" ? <span className="set-pill">{t("Em uso")}</span>
                : <button className="btn" type="button" disabled={busy} aria-label={t("Abrir {0}", [t("Espaço local")])}
                  onClick={() => run(() => desktop.switchSpace("local"))}>{t("Abrir")}</button>}
            {status.hasLocal && <IconChevronRight className="set-chev" />}
          </div>
          {status.servers.map((item) => {
            const active = isActive(item.origin);
            const login = active && status.sync === "login";
            const text = summary(item);
            return (
              <div key={item.origin} className="set-row space-row">
                <button ref={rowRef(item.origin)} type="button" className="space-open" onClick={() => setDetails(item.origin)}>
                  <span className={tone(active)} aria-hidden="true"><IconGlobe /></span>
                  <span className="set-text">
                    <span className="set-label">{serverName(item.origin)}</span>
                    <span className={`hint${active && status.blocked ? " bad" : login ? " warn" : ""}`} role="status">
                      {login || (active && status.blocked) ? text : [item.email, text].filter(Boolean).join(" · ")}</span>
                  </span>
                </button>
                {login ? <button className="btn primary" type="button" disabled={busy} aria-label={t("Entrar em {0}", [serverName(item.origin)])}
                  onClick={() => openForm(item)}>{t("Entrar")}</button>
                  : active ? <span className="set-pill">{t("Em uso")}</span>
                    : <button className="btn" type="button" disabled={busy} aria-label={t("Abrir {0}", [serverName(item.origin)])}
                      onClick={() => run(() => desktop.openServer(item.origin))}>{t("Abrir")}</button>}
                <IconChevronRight className="set-chev" />
                {issue(item)}
              </div>
            );
          })}
          <SettingsLinkRow onClick={() => { if (!busy) openForm(); }} tone="brand" icon={<IconPlus />}
            label={status.servers.length ? t("Conectar outro servidor") : t("Conectar a um servidor")}
            trailing={<span />} />
        </div>
        {failure}
      </SettingsGroup>
      {confirm && (status.hasLocal || status.servers.length > 0) && (usage
        ? <AttachmentStorage status={status} usage={usage} busy={busy} perform={run} confirm={confirm} />
        : (usageLoading || !!usageError) && <SettingsGroup id="anexos-computador" title={t("Anexos neste computador")}>
          <div className="set-card"><ReadFallback error={usageError} loading={usageLoading} onRetry={reload}
            skeleton={<ListSkeleton kind="detail" rows={2} />} /></div>
        </SettingsGroup>)}
      {confirm && desktop.recoveryKey && <RecoveryKeyRow recoveryKey={desktop.recoveryKey} busy={busy} perform={run} confirm={confirm} />}
      {form}
    </>
  );
}
