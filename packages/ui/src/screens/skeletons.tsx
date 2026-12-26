import type { ReactNode } from "react";
import type { Layout } from "@feito/core/types";
import { ListSkeleton, Skeleton, SkeletonBlock, SkeletonRows } from "../components/skeleton";

export function ScheduleSkeleton({ layout, days = 1 }: { layout: Layout | "timeline"; days?: number }) {
  if (layout === "board") return (
    <Skeleton className="board sk-board">
      {Array.from({ length: days === 1 ? 2 : days }, (_, index) => (
        <div className="column" key={index}>
          <div className="col-h"><SkeletonBlock width={110} height={14} /></div>
          <div className="col-body"><SkeletonRows kind="card" rows={3 - index % 2} /></div>
        </div>
      ))}
    </Skeleton>
  );
  if (layout === "calendar") return (
    <Skeleton className="sk-calendar">
      {Array.from({ length: 14 }, (_, index) => (
        <div key={index}><SkeletonBlock width={20} />{index % 3 === 0 && <SkeletonBlock width="76%" height={22} />}</div>
      ))}
    </Skeleton>
  );
  if (layout === "table") return (
    <Skeleton className="sk-table">
      {Array.from({ length: 5 }, (_, index) => (
        <div className="sk-table-row" key={index}>
          <SkeletonBlock width="70%" /><SkeletonBlock width="50%" /><SkeletonBlock width="55%" /><SkeletonBlock width="40%" />
        </div>
      ))}
    </Skeleton>
  );
  if (layout === "timeline") return (
    <Skeleton className="sk-timeline">
      <div className="tl-wrap">
        <div className="sk-timeline-grid">
          <SkeletonRows kind="text" rows={5} heading />
        </div>
        <SkeletonRows rows={3} heading />
      </div>
    </Skeleton>
  );
  return <Skeleton>
    <SkeletonRows heading rows={4} />
    {days > 1 && <SkeletonRows heading rows={2} />}
  </Skeleton>;
}

export function HistorySkeleton({ rows = 3, bars = 7 }: { rows?: number; bars?: number }) {
  return (
    <Skeleton>
      <div className="sk-history">
        {Array.from({ length: bars }, (_, index) => <SkeletonBlock key={index} width="100%" height={28 + index % 4 * 11} />)}
      </div>
      {rows > 0 && <SkeletonRows kind="detail" rows={rows} />}
    </Skeleton>
  );
}

export function FocusSkeleton() {
  return <Skeleton><div className="focus-now sk-focus-now">
    <SkeletonBlock width={172} height={172} round />
    <SkeletonRows rows={3} heading />
  </div></Skeleton>;
}

export function ScreenSkeleton({ children, header = true, heading = true, wide = false }: {
  children: ReactNode; header?: ReactNode; heading?: boolean; wide?: boolean;
}) {
  return <>
    {header === true ? <><div className="topbar" aria-hidden="true" /><div className="m-top" aria-hidden="true" /></> : header}
    <div className={wide ? "project-content" : "content"}>
      <div className={wide ? "project-head sk-wide-head" : "col"}>
        {heading && <div className="page-h"><Skeleton><SkeletonBlock width="min(44vw, 216px)" height={31} /></Skeleton></div>}
        {!wide && children}
      </div>
      {wide && children}
    </div>
  </>;
}

export function SettingsSkeleton({ header }: { header?: ReactNode }) {
  return <ScreenSkeleton header={header}><div className="sk-settings">
    {[3, 4, 2].map((rows) => <div key={rows} className="set-group">
      <Skeleton>
        <div className="sk-group-head"><SkeletonBlock width={112} /></div>
        <div className="panel">
          {Array.from({ length: rows }, (_, index) => <div className="set-row" key={index}>
            <SkeletonBlock width="42%" /><SkeletonBlock width={52} height={22} />
          </div>)}
        </div>
      </Skeleton>
    </div>)}
  </div></ScreenSkeleton>;
}

export function WorkspaceSkeleton({ screen }: { screen?: ReactNode }) {
  return <div className="app">
    <aside className="side sk-sidebar" aria-hidden="true">
      <Skeleton><SkeletonBlock width="90%" height={42} /><SkeletonRows kind="menu" rows={6} /><SkeletonRows kind="menu" heading rows={3} /></Skeleton>
    </aside>
    <main className="main" id="conteudo">
      {screen ?? <ScreenSkeleton><ScheduleSkeleton layout="timeline" /></ScreenSkeleton>}
    </main>
    <div className="tabbar sk-tabs" aria-hidden="true">
      <Skeleton>{Array.from({ length: 4 }, (_, index) => <div key={index}>
        <SkeletonBlock width={20} height={20} /><SkeletonBlock width={32} height={8} />
      </div>)}</Skeleton>
    </div>
  </div>;
}

export function SearchPanelSkeleton() {
  return <div className="search-panel">
    <Skeleton>
      <div className="search-panel-head"><SkeletonBlock width="88%" height={40} /><SkeletonBlock width={32} height={32} /></div>
      <div className="search-panel-body"><SkeletonRows kind="menu" rows={5} heading /></div>
      <div className="search-panel-footer"><SkeletonBlock width={110} /></div>
    </Skeleton>
  </div>;
}

function BrowseSkeleton({ header }: { header?: ReactNode }) {
  return <ScreenSkeleton header={header}><ListSkeleton kind="menu" heading rows={7} /></ScreenSkeleton>;
}

/** Ajustes e as páginas do menu do nome: todas voltam para a aba Navegar e carregam com o mesmo esqueleto. */
export const ACCOUNT_ROUTES = ["/settings", "/profile", "/archived", "/account", "/spaces", "/admin"];

export function RouteSkeleton({ path, layout, header }: { path: string; layout?: Layout | "timeline"; header?: ReactNode }) {
  if (ACCOUNT_ROUTES.includes(path) || path.startsWith("/admin/")) return <SettingsSkeleton header={header} />;
  if (path === "/browse") return <BrowseSkeleton header={header} />;
  if (path === "/focus") return <ScreenSkeleton header={header}><FocusSkeleton /><HistorySkeleton /></ScreenSkeleton>;
  if (path === "/completed") return <ScreenSkeleton header={header}><HistorySkeleton /></ScreenSkeleton>;
  if (path === "/search") return <ScreenSkeleton header={header} heading={false}>
    <Skeleton className="sk-search-screen">
      <SkeletonBlock width="100%" height={42} />
      <div>{[80, 76, 90, 62].map((width) => <SkeletonBlock key={width} width={width} height={34} />)}</div>
    </Skeleton>
  </ScreenSkeleton>;
  const view = layout ?? (path === "/today" ? "timeline" : "list");
  const wide = view === "board" || view === "table" || view === "calendar";
  return <ScreenSkeleton wide={wide} header={header}><ScheduleSkeleton layout={view} days={path === "/upcoming" ? 7 : 1} /></ScreenSkeleton>;
}
