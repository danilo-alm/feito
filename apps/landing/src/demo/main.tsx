// A demo da landing: o app do desktop, com os componentes de @feito/ui, sobre a ponte em memória do desktop.
// Sem rede e sem persistência. Recarregar o quadro ("Recomeçar") recria o espaço com as tarefas de exemplo.
import "./memory-storage";
import { useEffect, type ReactNode } from "react";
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
import { IconLink } from "@feito/ui/components/icons";
import { SettingsGroup, SettingsRow, SettingsScreen } from "@feito/ui/components/settings";
import { ArchivedPage, Browse, Completed, Focus, Inbox, Label, ProfilePage, ProjectView, Search, Today, Upcoming } from "@feito/ui/screens/deferred";
import type { Locale } from "@feito/core/types";
import { version } from "../../../desktop/src-tauri/tauri.conf.json";
import { previewBackup } from "../../../../scripts/preview-data/backup.mjs";
import Link from "./link";
import { router, useRoute } from "./navigation";
import "@feito/ui/globals.css";
import "@fontsource-variable/inter/wght.css";
import "@fontsource/inter-tight/latin-600.css";
import "@fontsource-variable/literata/opsz.css";
import "../fonts.css";

type Look = { theme: "light" | "dark"; face: "cozy" | "classic" };
type FromPage = { feito: "demo"; type: "look" } & Look;

const query = new URLSearchParams(location.search);
const locale: Locale = query.get("locale") === "pt-BR" ? "pt-BR" : "en";
const post = (message: Record<string, unknown>) => parent.postMessage({ feito: "demo", ...message }, location.origin);

/** Diz se algum elemento entre o alvo e a raiz ainda rola na direção da roda. */
function scrollsWithin(target: EventTarget | null, dx: number, dy: number) {
  for (let node = target instanceof Element ? target : null; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    const room = (overflow: string, delta: number, position: number, size: number, client: number) =>
      delta !== 0 && /auto|scroll/.test(overflow) && size > client && (delta > 0 ? position + client < size - 1 : position > 0);
    if (room(style.overflowY, dy, node.scrollTop, node.scrollHeight, node.clientHeight)) return true;
    if (room(style.overflowX, dx, node.scrollLeft, node.scrollWidth, node.clientWidth)) return true;
  }
  return false;
}

// Com o cursor na demo, a roda rola só o que está dentro dela: o que sobra não passa para a landing.
addEventListener("wheel", (event) => {
  if (!event.ctrlKey && !scrollsWithin(event.target, event.deltaX, event.deltaY)) event.preventDefault();
}, { passive: false });

// A primeira ação dentro da demo (toque, clique ou tecla) conta como uso, não só como abertura.
for (const type of ["pointerdown", "keydown"] as const) addEventListener(type, () => post({ type: "engaged" }), { once: true, capture: true });

// O último visual combinado com a página. Os Ajustes da demo também trocam tema e estilo: a página acompanha.
let shown: Look;

function applyLook(look: Look) {
  shown = look;
  setAppearance({ theme: look.theme });
  setAmbienceFace(look.face);
}

function onScreen(): Look {
  const root = document.documentElement;
  return { theme: root.classList.contains("dark") ? "dark" : "light", face: root.dataset.face === "classic" ? "classic" : "cozy" };
}

new MutationObserver(() => {
  const look = onScreen();
  if (look.theme === shown.theme && look.face === shown.face) return;
  shown = look;
  post({ type: "look", ...look });
}).observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-face"] });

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
}

const labels = new Map<string, Promise<{ id: string }>>();
const routes: Record<string, ReactNode> = {
  "/today": <Today />, "/inbox": <Inbox />, "/upcoming": <Upcoming />, "/completed": <Completed />,
  "/focus": <Focus />, "/search": <Search />, "/browse": <Browse />,
  "/profile": <ProfilePage />, "/archived": <ArchivedPage />, "/settings": <DemoSettings />,
};

/** Os Ajustes do desktop, sem o que depende do sistema: o MCP só existe no app instalado. */
function DemoSettings() {
  const t = useT();
  return (
    <SettingsScreen route={useRoute()} crumb={t("Preferências")} hint={t("Preferências deste app.")} version={version}
      mcp={
        <SettingsGroup id="mcp" title="MCP"
          footer={t("Assistentes como o Claude podem consultar, criar, editar e concluir suas tarefas. O que eles consultam é enviado ao serviço de IA que você usa.")}>
          <div className="set-card"><SettingsRow icon={<IconLink />} label={t("Disponível no app do Feito")} /></div>
        </SettingsGroup>
      } />
  );
}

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

function Demo() {
  const t = useT();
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

function Root() {
  const { pathname } = useRoute();
  useEffect(() => post({ type: "ready" }), []);
  return (
    <NavigationProvider pathname={pathname} router={router} Link={Link}>
      <AppProviders contextMenus><Demo /></AppProviders>
    </NavigationProvider>
  );
}

seed().then(() => {
  addEventListener("message", (event: MessageEvent<FromPage>) => {
    if (event.source !== parent || event.origin !== location.origin || event.data?.feito !== "demo") return;
    if (event.data.type !== "look") return;
    const { theme, face } = event.data;
    if (theme !== shown.theme || face !== shown.face) applyLook({ theme, face });
  });
  // Com o CSS do app carregado, o tema manda no fundo; o provisório do demo.html não pode prender a troca de tema.
  document.documentElement.style.removeProperty("background");
  document.documentElement.style.removeProperty("color-scheme");
  createRoot(document.getElementById("root")!).render(<Root />);
}, (error: unknown) => {
  console.error(error);
  post({ type: "error" });
});
