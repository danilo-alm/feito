"use client";
import { useT } from "@feito/ui/components/language";

import { Suspense, useEffect, useState, type ReactNode } from "react";
import { NavigationProvider } from "@feito/ui/navigation";
import { AppProviders, AppShell } from "@feito/ui/components/app";
import { MobileChrome, Sidebar } from "@feito/ui/components/chrome";
import { lazyScreen } from "@feito/ui/components/lazy-screen";
import { QuickAdd } from "@feito/ui/components/quick-add";
import { LastPage } from "@feito/ui/components/last-page";
import { markRestored, readRoute } from "@feito/ui/client/last-route";
import { PasswordNoticeDialog } from "@feito/ui/components/password-notice";
import { isAdminPath } from "@feito/ui/client/admin";
import { TaskDetailDialog } from "@feito/ui/components/task-detail";
import { RouteSkeleton, WorkspaceSkeleton } from "@feito/ui/screens/skeletons";
import { Skeleton, SkeletonBlock } from "@feito/ui/components/skeleton";
import { EmptyState, type EmptyArt } from "@feito/ui/components/empty-state";
import { AdminScreen, ArchivedPage, Browse, Completed, DeferredRouteSkeleton, Focus, Inbox, Label, ProfilePage, ProjectView, Search, Today, Upcoming } from "@feito/ui/screens/deferred";
import { openLocalSpace, startBrowserWorkspace, useWorkspaceStatus, workspace } from "@/browser/client";
import { BrowserLink, browserRouter, safeNext, useBrowserRoute } from "@/browser/navigation";
import { AccountLinkForm, ChangePasswordForm, LoginForm } from "./auth-forms";
import { LocalNotice } from "./local-notice";
import { UpdateNotice } from "./offline-status";
import { syncLabels } from "./sync-labels";
import { AccountQueue } from "./account-queue";
import { browserSignOut } from "./sign-out";
import { pendingLabel } from "@feito/ui/client/queue-labels";

const BrowserSettings = lazyScreen(async () => ({ default: (await import("./settings")).BrowserSettings }), () => <DeferredRouteSkeleton path="/settings" />);
const BrowserAccount = lazyScreen(async () => ({ default: (await import("./settings")).BrowserAccount }), () => <DeferredRouteSkeleton path="/account" />);

const routes: Record<string, ReactNode> = {
  "/today": <Today />,
  "/inbox": <Inbox />,
  "/upcoming": <Upcoming />,
  "/completed": <Completed />,
  "/focus": <Focus />,
  "/search": <Search />,
  "/browse": <Browse />,
  "/settings": <BrowserSettings />,
  "/profile": <ProfilePage />,
  "/archived": <ArchivedPage />,
  "/account": <BrowserAccount />,
};
const titles: Partial<Record<string, string>> = {
  "/today": "Hoje", "/inbox": "Entrada", "/upcoming": "Em breve", "/completed": "Concluídas", "/focus": "Foco", "/search": "Busca",
  "/browse": "Navegar", "/settings": "Ajustes", "/profile": "Perfil", "/archived": "Projetos arquivados", "/account": "Conta", "/sign-in": "Entrar", "/change-password": "Senha",
  "/invite": "Convite", "/reset-password": "Nova senha",
};

function LoadingWorkspace({ children, path, image }: { children?: ReactNode; path?: string; image?: EmptyArt }) {
  if (path === "/sign-in" || path === "/change-password" || path === "/invite" || path === "/reset-password") return (
    <main id="conteudo" className="sk-auth">
      <Skeleton>
        <SkeletonBlock width={148} height={31} />
        <div className="panel">
          {Array.from({ length: path === "/sign-in" ? 2 : 3 }, (_, index) => <div key={index}>
            <SkeletonBlock width={94} /><SkeletonBlock width="100%" height={40} />
          </div>)}
          <SkeletonBlock width="100%" height={44} />
        </div>
      </Skeleton>
    </main>
  );
  if (path) return <WorkspaceSkeleton screen={<RouteSkeleton path={path} />} />;
  if (image) return <main id="conteudo" style={{ paddingTop: "min(20vh, 120px)" }}>
    <EmptyState image={image}>{children}</EmptyState>
  </main>;
  return <main id="conteudo" className="empty" style={{ paddingTop: "min(20vh, 120px)" }}>
    {children}
  </main>;
}

function LabelPage({ id }: { id: string }) {
  const [params] = useState(() => Promise.resolve({ id }));
  return <Suspense fallback={<DeferredRouteSkeleton path="/labels" />}>
    <Label params={params} />
  </Suspense>;
}

function BrowserContent() {
  const t = useT();
  const route = useBrowserRoute();
  const status = useWorkspaceStatus();
  const [queueOpen, setQueueOpen] = useState(false);
  const { pathname } = route;
  useEffect(startBrowserWorkspace, []);
  const login = pathname === "/sign-in";
  const password = pathname === "/change-password";
  // Convite ou link de senha: vale com qualquer conta aberta neste navegador, ou com nenhuma.
  const link = pathname === "/invite" || pathname === "/reset-password";
  const home = pathname === "/" || pathname === "/browser";
  // Entrada direta no espaço sem conta (o link "Usar no navegador" da landing). Quem já tem um espaço aberto segue para ele.
  const local = pathname === "/local";
  const [localError, setLocalError] = useState(false);
  // Cada conta deste navegador, e o espaço sem conta, lembra a própria página.
  const spaceScope = status.space.kind === "account" ? `account:${status.space.user.id}` : "local";
  const replayLogin = route.searchParams.get("reauthenticate") === "1";

  let destination: string | undefined;
  if (!link && status.ready && !status.discovering && !status.storageError) {
    if (status.provisional && !password) destination = "/change-password";
    else if (status.space.kind === "none" && !login && !local) {
      destination = password || home ? "/sign-in" : `/sign-in?next=${encodeURIComponent(pathname + route.search + route.hash)}`;
    } else if (status.space.kind === "account" && login && !replayLogin && status.sync !== "login") {
      destination = safeNext(route);
    } else if (status.space.kind !== "none" && (home || local)) destination = readRoute(spaceScope) ?? "/today";
    else if (status.space.kind === "local" && password) destination = "/account";
  }

  const openingLocal = local && status.ready && !status.discovering && !status.storageError && !status.provisional && status.space.kind === "none";
  useEffect(() => {
    if (!openingLocal || localError) return;
    openLocalSpace().catch(() => setLocalError(true));
  }, [openingLocal, localError]);

  useEffect(() => {
    if (!destination) return;
    // A página lembrada ainda será conferida contra a navegação da conta, que só carrega depois deste redirecionamento.
    if (home && destination !== "/today") markRestored(spaceScope, destination);
    browserRouter.replace(destination);
  }, [destination]);

  useEffect(() => {
    const title = isAdminPath(pathname) ? "Administração" : titles[pathname];
    document.title = title ? `${t(title)} · Feito` : "Feito";
  }, [pathname, t]);

  let page: ReactNode;
  if (status.storageError && !status.ready) {
    page = <LoadingWorkspace>
      <p role="alert">{status.error && t(status.error)}</p>
      <button type="button" className="btn" onClick={() => void workspace.reconnect()}>{t("Tentar de novo")}</button>
    </LoadingWorkspace>;
  } else if (openingLocal && localError) {
    page = <LoadingWorkspace>
      <p role="alert">{t("Não foi possível abrir o espaço neste navegador. Verifique o armazenamento e tente de novo.")}</p>
      <button type="button" className="btn" onClick={() => setLocalError(false)}>{t("Tentar de novo")}</button>
      <BrowserLink className="btn ghost" href="/sign-in">{t("Entrar no Feito")}</BrowserLink>
    </LoadingWorkspace>;
  } else if (!status.ready || status.discovering || destination || openingLocal) {
    page = <LoadingWorkspace path={pathname} />;
  } else if (link) {
    page = <AccountLinkForm key={route.hash} token={route.hash.slice(1)} />;
  } else if (login) {
    page = <LoginForm />;
  } else if (password) {
    page = <ChangePasswordForm />;
  } else if (!status.loaded) {
    page = status.sync === "syncing" || status.space.kind === "local" ? <LoadingWorkspace path={pathname} /> : <LoadingWorkspace image={status.sync === "offline" ? "connection" : undefined}>
      <p role="alert">{status.error ? t(status.error) : t("Não foi possível abrir a cópia neste navegador.")}</p>
      {status.sync === "login"
        ? <BrowserLink className="btn" href="/sign-in?reauthenticate=1">{t("Entrar novamente")}</BrowserLink>
        : <button type="button" className="btn" onClick={() => void workspace.sync({ force: true })}>{t("Tentar de novo")}</button>}
      <BrowserLink className="btn ghost" href="/sign-in?reauthenticate=1">{t("Escolher outro espaço")}</BrowserLink>
    </LoadingWorkspace>;
  } else {
    const id = /^\/(projects|labels)\/([0-9a-f-]+)$/i.exec(pathname);
    const linked = route.searchParams.get("task");
    let screen = isAdminPath(pathname) ? <AdminScreen /> : routes[pathname] ?? routes["/today"];
    const sharing = status.space.kind === "local" ? { unavailable: t("Entre em uma conta para compartilhar este projeto.") }
      : status.sync === "offline" ? { unavailable: t("Reconecte-se para compartilhar este projeto.") }
      : status.sync === "login" ? { unavailable: t("Entre novamente para compartilhar este projeto.") }
      : undefined;
    if (id?.[1] === "projects") screen = <ProjectView key={id[2]} projectId={id[2]} sharing={sharing} />;
    if (id?.[1] === "labels") screen = <LabelPage key={id[2]} id={id[2]} />;
    page = <AppShell manageAuthentication={false}
      account={{
        href: "/account", label: t("Conta"), kind: "account",
        server: status.space.kind === "account" && status.sync !== "login"
          ? { origin: location.origin, here: "browser", changePassword: () => browserRouter.push("/change-password") } : undefined,
        hint: status.space.kind === "local" ? t("Espaço sem conta") : undefined,
        signOut: status.space.kind === "account" ? browserSignOut(status.epoch) : undefined,
        sync: status.space.kind === "account" ? {
          state: status.sync, onOpen: () => setQueueOpen(true),
          label: t(syncLabels[status.sync]) + (status.pending ? ` · ${pendingLabel(status.pending)}` : ""),
        } : undefined,
      }}
      renderChrome={(nav) => <Sidebar nav={nav} />}
      renderOverlays={(state, close) => (
        <>
          <MobileChrome />
          <QuickAdd defaults={state.quickAdd} onClose={() => close("quickAdd")} />
          <LastPage scope={spaceScope} />
          <TaskDetailDialog selection={state.task ?? (linked ? { id: linked, order: [] } : null)}
            onClose={() => {
              if (linked) {
                const destination = new URL(route);
                destination.searchParams.delete("task");
                browserRouter.replace(destination.href);
              }
              close("task");
            }} />
          {status.space.kind === "local" && <LocalNotice />}
          <PasswordNoticeDialog />
          {status.space.kind === "account" && <AccountQueue open={queueOpen} onClose={() => setQueueOpen(false)} />}
        </>
      )}
    >{screen}</AppShell>;
  }

  return <NavigationProvider pathname={pathname} router={browserRouter} Link={BrowserLink}>
    <AppProviders key={status.epoch} contextMenus>{page}</AppProviders>
    <UpdateNotice />
  </NavigationProvider>;
}

export function BrowserApp() {
  return <BrowserContent />;
}
