import { SkipToContent, useT } from "@feito/ui/components/language";
import { Suspense, useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { NavigationProvider } from "@feito/ui/navigation";
import { configureApi } from "@feito/ui/client/api";
import { configureNotifications } from "@feito/ui/client/notifications";
import { configureDrafts } from "@feito/ui/client/task-drafts";
import { cacheScope } from "@feito/ui/client/store";
import { isPermissionGranted, onAction, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { applyAppearance } from "@feito/ui/client/appearance";
import { AppProviders, AppShell, useApp, type SyncIndicator } from "@feito/ui/components/app";
import { MobileChrome, Sidebar } from "@feito/ui/components/chrome";
import { QuickAdd } from "@feito/ui/components/quick-add";
import { LastPage } from "@feito/ui/components/last-page";
import { markRestored, readRoute } from "@feito/ui/client/last-route";
import { RouteSkeleton, WorkspaceSkeleton } from "@feito/ui/screens/skeletons";
import { PasswordNoticeDialog } from "@feito/ui/components/password-notice";
import { isAdminPath } from "@feito/ui/client/admin";
import { TaskDetailDialog } from "@feito/ui/components/task-detail";
import { AdminScreen, ArchivedPage, Browse, Completed, DeferredRouteSkeleton, Focus, Inbox, Label, ProfilePage, ProjectView, Search, Today, Upcoming } from "@feito/ui/screens/deferred";
import { lazyScreen } from "@feito/ui/components/lazy-screen";
import { openFailure, type DesktopStatus, type OpenFailure } from "./data/desktop";
import { desktop, dragFile, openFeitoPage, openPasswordPage, openPublicProject, saveDownload, saveOpenBackup, watchServer } from "./data/native";
import { usePathname, useRoute, useRouter } from "./platform/navigation";
import { historySwipeEntrance, listenForHistorySwipe } from "./platform/history-swipe";
import Link from "./platform/link";
import { restoreMcp } from "./mcp/native";
import { pendingLabel } from "@feito/ui/client/queue-labels";
import { openSpaceLabel, openSpaceState, SpaceQueue } from "./space-queue";
import { SpaceManager } from "./spaces";
import { serverName } from "./space-storage";
import { StorageError, type StorageFailure } from "./storage-error";
import { detectTitlebar, Titlebar } from "./titlebar";
import { FocusTray, focusTrayPlatform } from "./focus-tray";
import { AppUpdateNotice, AppUpdateWatcher } from "./app-update";
import { BringLocalHost } from "./bring-local";
import "@feito/ui/globals.css";
import "@fontsource-variable/inter/wght.css";
import "@fontsource/inter-tight/latin-600.css";
import "@fontsource-variable/literata/opsz.css";
import "./desktop.css";

const DesktopSettings = lazyScreen(async () => ({ default: (await import("./settings")).DesktopSettings }), () => <DeferredRouteSkeleton path="/settings" />);
const DesktopSpaces = lazyScreen(async () => ({ default: (await import("./settings")).DesktopSpaces }), () => <DeferredRouteSkeleton path="/spaces" />);

const labels = new Map<string, Promise<{ id: string }>>();
const routes: Record<string, ReactNode> = {
  "/today": <Today />,
  "/inbox": <Inbox />,
  "/upcoming": <Upcoming />,
  "/completed": <Completed />,
  "/focus": <Focus />,
  "/search": <Search />,
  "/browse": <Browse />,
  "/settings": <DesktopSettings />,
  "/profile": <ProfilePage />,
  "/archived": <ArchivedPage />,
  "/spaces": <DesktopSpaces />,
};

/** Só a abertura do app reabre a última página; um endereço já presente (recarga da janela) vale mais. */
let opening = !location.hash.startsWith("#/");

/** Cada espaço de trabalho lembra a própria página. */
const spaceScope = (status: DesktopStatus) => status.active === "server" ? `server:${status.server?.origin ?? ""}` : "local";

function OpenSpaceQueue({ status, open, onClose }: { status: DesktopStatus; open: boolean; onClose: () => void }) {
  const { confirm } = useApp();
  if (!status.server) return null;
  return <SpaceQueue origin={status.server.origin} status={status} confirm={confirm} open={open} onClose={onClose} />;
}

/** Estado da bolinha de sincronização no menu do nome (e no topo, no celular). */
function openSpaceSync(status: DesktopStatus, onOpen: () => void): SyncIndicator | undefined {
  if (!status.server) return undefined;
  const label = openSpaceLabel(status);
  const { pending } = status.server;
  return { state: openSpaceState(status), label: pending ? `${label} · ${pendingLabel(pending)}` : label, onOpen };
}

function WorkspaceScreen({ status }: { status: DesktopStatus }) {
  const t = useT();
  const route = useRoute();
  const router = useRouter();
  const scope = spaceScope(status);
  const remoteOrigin = status.active === "server" && status.sync !== "login" ? status.server?.origin : undefined;
  const [storageError, setStorageError] = useState<StorageFailure>();
  const [queueOpen, setQueueOpen] = useState(false);
  const openStorage = (open: () => Promise<void>) => {
    setStorageError(undefined);
    void open().then(() => desktop.sync(), async (error: unknown) => {
      const reason = openFailure(error);
      const lostKey = reason === "key-missing" || reason === "unreadable";
      const hasCode = lostKey && await desktop.recoveryKey?.exists().catch(() => false) === true;
      setStorageError({ reason, hasCode });
    });
  };
  const initializeWorkspace = () => openStorage(desktop.initialize);
  const id = /^\/(projects|labels)\/([0-9a-f-]+)$/i.exec(route.pathname);
  const linked = route.searchParams.get("task");
  let page = isAdminPath(route.pathname) ? <AdminScreen openExternal={openFeitoPage} /> : routes[route.pathname];
  if (id?.[1] === "projects") page = <ProjectView key={id[2]} projectId={id[2]} sharing={remoteOrigin
    ? { origin: remoteOrigin, openPublicPage: (token) => openPublicProject(remoteOrigin, token) }
    : { unavailable: status.active === "server"
      ? t("Entre novamente no servidor para compartilhar este projeto.")
      : t("Conecte-se a um servidor para compartilhar este projeto.") }} />;
  if (id?.[1] === "labels") {
    let params = labels.get(id[2]);
    if (!params) {
      params = Promise.resolve({ id: id[2] });
      labels.set(id[2], params);
    }
    page = <Suspense fallback={<DeferredRouteSkeleton path="/labels" />}><Label key={id[2]} params={params} /></Suspense>;
  }

  const open = status.ready && status.active !== "none";
  useEffect(() => open ? listenForHistorySwipe() : undefined, [open]);
  // Antes da primeira pintura, para a página padrão não piscar na abertura.
  useLayoutEffect(() => {
    if (!open || !opening) return;
    opening = false;
    const last = readRoute(scope);
    if (!last || last === route.pathname) return;
    markRestored(scope, last);
    router.replace(last);
  }, [open, scope]);

  useEffect(() => {
    const onReconnect = () => { void desktop.sync().catch(() => undefined); };
    initializeWorkspace();
    window.addEventListener("online", onReconnect);
    window.addEventListener("focus", onReconnect);
    return () => {
      window.removeEventListener("online", onReconnect);
      window.removeEventListener("focus", onReconnect);
    };
  }, []);

  useEffect(() => {
    if (!remoteOrigin || status.server?.syncPaused) return;
    const watch = watchServer(remoteOrigin);
    const refresh = window.setInterval(() => {
      if (!watch.connected() || desktop.getStatus().sync !== "current") {
        void desktop.sync().catch(() => undefined);
      }
    }, 30_000);
    return () => {
      window.clearInterval(refresh);
      watch.close();
    };
  }, [remoteOrigin, status.server?.syncPaused]);

  if (!status.ready) {
    return storageError
      ? <StorageError failure={storageError} onOpen={initializeWorkspace} onStartOver={() => openStorage(desktop.startOver)} />
      : <WorkspaceSkeleton screen={<RouteSkeleton path={route.pathname} />} />;
  }
  if (status.active === "none") return (
    <main id="conteudo" className="desktop-space-start">
      <h1 className="title">Feito</h1>
      <SpaceManager status={status} />
    </main>
  );

  return (
    <AppShell key={status.active === "server" ? status.server?.origin : "local"} browserTools={false} pageEntrance={historySwipeEntrance}
      account={{
        href: "/spaces", label: t("Espaços de trabalho"), kind: "spaces",
        server: remoteOrigin ? { origin: remoteOrigin, here: "computer", changePassword: () => void openPasswordPage(remoteOrigin).catch(() => undefined) } : undefined,
        hint: status.active === "server" && status.server ? serverName(status.server.origin) : t("Espaço local"),
        sync: status.active === "server" ? openSpaceSync(status, () => setQueueOpen(true)) : undefined,
      }}
      renderChrome={(nav) => <Sidebar nav={nav} />}
      renderOverlays={(state, close) => (
        <>
          <MobileChrome />
          <QuickAdd defaults={state.quickAdd} onClose={() => close("quickAdd")} />
          <LastPage scope={scope} />
          <TaskDetailDialog selection={state.task ?? (linked ? { id: linked, order: [] } : null)} onClose={() => {
            if (linked) {
              const destination = new URL(route);
              destination.searchParams.delete("task");
              router.replace(destination.pathname + destination.search + destination.hash);
            }
            close("task");
          }} />
          <PasswordNoticeDialog />
          {status.active === "server" && (
            <OpenSpaceQueue status={status} open={queueOpen} onClose={() => setQueueOpen(false)} />
          )}
        </>
      )}
    >
      {page ?? routes["/today"]}
    </AppShell>
  );
}

applyAppearance();
const titlebar = detectTitlebar();
if (titlebar) {
  document.documentElement.classList.add("desktop-overlay");
  document.documentElement.dataset.titlebar = titlebar;
}
configureApi({ fetch: desktop.fetch, saveFile: saveDownload, dragFile, saveBackup: saveOpenBackup, localAttachments: true });
configureDrafts(desktop.drafts);
restoreMcp();
// O WebView não entrega a API Notification da web: os avisos do foco e o resumo do dia passam pelo sistema.
// O plugin só informa o clique (`tap`) de notificações mostradas com um ouvinte ativo, então ele nasce aqui.
const notificationClicks = new Map<number, () => void>();
let nextNotificationId = 1;
void onAction(({ actionId, notification }) => {
  const onClick = notification && notificationClicks.get(notification.id);
  if (actionId !== "tap" || !onClick) return;
  notificationClicks.delete(notification.id);
  const window = getCurrentWindow();
  void window.unminimize().then(() => window.setFocus()).catch(() => undefined);
  onClick();
}).catch(() => undefined);
configureNotifications({
  notify: async ({ title, body, onClick }) => {
    if (!await isPermissionGranted()) return false;
    const id = nextNotificationId++;
    if (onClick) notificationClicks.set(id, onClick);
    sendNotification({ id, title, body });
    return true;
  },
  allowed: isPermissionGranted,
  requestPermission: async () => {
    if (!await isPermissionGranted()) await requestPermission();
  },
});
document.addEventListener("contextmenu", (event) => event.preventDefault(), { capture: true });

function DesktopApp() {
  const pathname = usePathname();
  const router = useRouter();
  const status = useSyncExternalStore(desktop.subscribe, desktop.getStatus);
  const workspace = <AppProviders contextMenus>
    {focusTrayPlatform && <FocusTray key={cacheScope()} platform={focusTrayPlatform} workspaceReady={status.ready && status.active !== "none"} />}
    <WorkspaceScreen status={status} />
    <BringLocalHost />
  </AppProviders>;
  return (
    <NavigationProvider pathname={pathname} router={router} Link={Link}>
      <SkipToContent />
      {titlebar ? (
        <Titlebar platform={titlebar}>{workspace}</Titlebar>
      ) : workspace}
      <AppUpdateWatcher />
      <AppUpdateNotice />
    </NavigationProvider>
  );
}

createRoot(document.getElementById("root")!).render(<DesktopApp />);
