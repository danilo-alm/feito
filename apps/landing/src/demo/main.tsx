// A demo da landing: o app do desktop, com os componentes de @feito/ui, sobre a ponte em memória do desktop.
// Sem rede e sem persistência. Recarregar o quadro ("Recomeçar") recria o espaço com as tarefas de exemplo.
import "./memory-storage";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { createDesktop } from "@feito/desktop/data/desktop";
import { memoryDesktopBridge } from "@feito/desktop/data/memory-bridge";
import { memoryCopies } from "@feito/desktop/data/attachment-copies";
import { configureApi } from "@feito/ui/client/api";
import { setAppearance } from "@feito/ui/client/appearance";
import { setAmbience, setAmbienceFace } from "@feito/ui/client/ambience";
import { configureDrafts } from "@feito/ui/client/task-drafts";
import { configureNotifications } from "@feito/ui/client/notifications";
import { clearCache, invalidate } from "@feito/ui/client/store";
import { markDeviceOnboarded } from "@feito/ui/client/onboarding";
import { useT } from "@feito/ui/components/language";
import { AppProviders, AppShell } from "@feito/ui/components/app";
import { MobileChrome, Sidebar } from "@feito/ui/components/chrome";
import { QuickAdd } from "@feito/ui/components/quick-add";
import { TaskDetailDialog } from "@feito/ui/components/task-detail";
import { NavigationProvider } from "@feito/ui/navigation";
import { Browse, Completed, Focus, Inbox, Label, ProjectView, Search, Today, Upcoming } from "@feito/ui/screens/deferred";
import type { Locale, Navigation } from "@feito/core/types";
import { previewBackup } from "../../../../scripts/preview-data/backup.mjs";
import Link from "./link";
import { currentRoute, router, subscribeRoute, useRoute } from "./navigation";
import "@feito/ui/globals.css";
import "@fontsource-variable/inter/wght.css";
import "@fontsource/inter-tight/latin-600.css";
import "@fontsource-variable/fraunces/opsz.css";
import "../fonts.css";

type Look = { theme: "light" | "dark"; face: "cozy" | "classic" };
type FromPage = { feito: "demo" } & ({ type: "look" } & Look | { type: "go"; to: string });

const query = new URLSearchParams(location.search);
const locale: Locale = query.get("locale") === "pt-BR" ? "pt-BR" : "en";
const post = (message: Record<string, unknown>) => parent.postMessage({ feito: "demo", ...message }, location.origin);

function applyLook({ theme, face }: Look) {
  setAppearance({ theme });
  setAmbienceFace(face);
}

// O que a página escolheu, antes da primeira pintura do app. Sem acessórios de estação e sem sons.
localStorage.setItem("feito:locale", locale);
markDeviceOnboarded();
for (const face of ["cozy", "classic"] as const) setAmbience({ seasonalAccessories: false, sounds: false }, face);
applyLook({ theme: query.get("theme") === "dark" ? "dark" : "light", face: query.get("face") === "classic" ? "classic" : "cozy" });

const mem = memoryDesktopBridge(async () => { throw new Error("A demo não conecta a servidores."); }, { copies: memoryCopies() });
mem.bridge.files = mem.files();
const desktop = createDesktop(mem.bridge, () => { void invalidate(); }, clearCache, () => locale);

configureApi({ fetch: desktop.fetch, localAttachments: true });
configureDrafts(desktop.drafts);
configureNotifications({ notify: async () => false, allowed: async () => false, requestPermission: async () => undefined });

/** Restaura as tarefas de exemplo para hoje, no fuso de quem visita, pelo mesmo fluxo de "Restaurar backup". */
async function seed() {
  await desktop.initialize();
  const now = Date.now();
  const today = new Intl.DateTimeFormat("en-CA").format(now);
  const backup = new Blob([JSON.stringify(previewBackup(locale, {
    today, now, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, offsetMinutes: -new Date(now).getTimezoneOffset(),
  }))], { type: "application/json" });
  const operationId = crypto.randomUUID();
  const upload = (path: string, headers: Record<string, string>) => desktop.fetch(`/api/v1/import${path}`, {
    method: "POST", body: backup, headers: { "X-Operation-Id": operationId, ...headers },
  });
  const preview = await (await upload("/preview", {})).json() as { previewToken: string };
  const confirm = await upload("/confirm", { "X-Preview-Token": preview.previewToken, "X-Restore-Mode": "replace", "X-Restore-Preferences": "backup" });
  if (!confirm.ok) throw new Error(`A restauração respondeu ${confirm.status}.`);
  const navigation = await (await desktop.fetch("/api/v1/navigation", { method: "GET" })).json() as Navigation;
  const project = (name: string) => navigation.projects.find((item) => item.name === name)?.id;
  const english = locale === "en";
  return {
    inbox: "/inbox", today: "/today",
    list: `/projects/${project(english ? "Lisbon trip" : "Viagem a Lisboa")}`,
    board: `/projects/${project(english ? "New home" : "Casa nova")}`,
  } as Record<string, string>;
}

const labels = new Map<string, Promise<{ id: string }>>();
const routes: Record<string, ReactNode> = {
  "/today": <Today />, "/inbox": <Inbox />, "/upcoming": <Upcoming />, "/completed": <Completed />,
  "/focus": <Focus />, "/search": <Search />, "/browse": <Browse />,
};

function Screen() {
  const t = useT();
  const route = useRoute();
  const id = /^\/(projects|labels)\/([0-9a-f-]+)$/i.exec(route.pathname);
  let page = routes[route.pathname];
  if (id?.[1] === "projects") page = <ProjectView key={id[2]} projectId={id[2]} sharing={{ unavailable: t("Conecte-se a um servidor para compartilhar este projeto.") }} />;
  if (id?.[1] === "labels") {
    if (!labels.has(id[2])) labels.set(id[2], Promise.resolve({ id: id[2] }));
    page = <Label key={id[2]} params={labels.get(id[2])!} />;
  }
  return page ?? routes["/today"];
}

function Demo({ paths }: { paths: Record<string, string> }) {
  const t = useT();
  const href = useSyncExternalStore(subscribeRoute, currentRoute);
  useEffect(() => {
    const tab = Object.entries(paths).find(([, path]) => href.split("?")[0] === path)?.[0] ?? null;
    post({ type: "route", tab });
  }, [href, paths]);
  return (
    <AppShell browserTools={false} manageAuthentication={false}
      account={{ href: "/today", label: t("Espaços de trabalho"), kind: "spaces", hint: t("Espaço local") }}
      renderChrome={(nav) => <Sidebar nav={nav} />}
      renderOverlays={(state, close) => (
        <>
          <MobileChrome />
          <QuickAdd defaults={state.quickAdd} onClose={() => close("quickAdd")} />
          <TaskDetailDialog selection={state.task ?? null} onClose={() => close("task")} />
        </>
      )}
    >
      <Screen />
    </AppShell>
  );
}

function Root({ paths }: { paths: Record<string, string> }) {
  const { pathname } = useRoute();
  useEffect(() => post({ type: "ready" }), []);
  return (
    <NavigationProvider pathname={pathname} router={router} Link={Link}>
      <AppProviders contextMenus><Demo paths={paths} /></AppProviders>
    </NavigationProvider>
  );
}

seed().then((paths) => {
  addEventListener("message", (event: MessageEvent<FromPage>) => {
    if (event.source !== parent || event.origin !== location.origin || event.data?.feito !== "demo") return;
    if (event.data.type === "look") applyLook(event.data);
    if (event.data.type === "go" && paths[event.data.to]) router.push(paths[event.data.to]);
  });
  createRoot(document.getElementById("root")!).render(<Root paths={paths} />);
}, (error: unknown) => {
  console.error(error);
  post({ type: "error" });
});
