"use client";

import { ACCOUNT_ROUTES, RouteSkeleton } from "./skeletons";
import { useAgendaLayout, isWideAgenda } from "../components/agenda-preferences";
import { PageHeader } from "../components/chrome";
import { lazyScreen } from "../components/lazy-screen";
import { useIsPhone } from "../components/ui";

export const Today = lazyScreen(() => import("./today"), TodaySkeleton);
export const Inbox = lazyScreen(() => import("./inbox"), () => <DeferredRouteSkeleton path="/inbox" />);
export const Upcoming = lazyScreen(() => import("./upcoming"), UpcomingSkeleton);
export const Completed = lazyScreen(() => import("./completed"), () => <DeferredRouteSkeleton path="/completed" />);
export const Focus = lazyScreen(() => import("./focus"), () => <DeferredRouteSkeleton path="/focus" />);
export const Search = lazyScreen(() => import("./search"), () => <DeferredRouteSkeleton path="/search" />);
export const Browse = lazyScreen(() => import("./browse"), () => <DeferredRouteSkeleton path="/browse" />);
export const Label = lazyScreen(() => import("./label"), () => <DeferredRouteSkeleton path="/labels" />);
export const ProfilePage = lazyScreen(async () => ({ default: (await import("../components/account-pages")).ProfilePage }), () => <DeferredRouteSkeleton path="/profile" />);
export const ArchivedPage = lazyScreen(async () => ({ default: (await import("../components/account-pages")).ArchivedPage }), () => <DeferredRouteSkeleton path="/archived" />);
export const AdminScreen = lazyScreen(async () => ({ default: (await import("./admin")).AdminScreen }), () => <DeferredRouteSkeleton path="/admin" />);
export const ProjectView = lazyScreen(async () => ({ default: (await import("../components/project-view")).ProjectView }), () => <DeferredRouteSkeleton path="/projects" />);

function TodaySkeleton() {
  const [layout] = useAgendaLayout("todayLayout");
  const wide = isWideAgenda(layout, useIsPhone());
  return <DeferredRouteSkeleton path="/today" layout={wide || layout === "timeline" ? layout : "list"} />;
}

function UpcomingSkeleton() {
  const [layout] = useAgendaLayout("upcomingLayout");
  return <DeferredRouteSkeleton path="/upcoming" layout={isWideAgenda(layout, useIsPhone()) ? layout : "list"} />;
}

export function DeferredRouteSkeleton(props: Parameters<typeof RouteSkeleton>[0]) {
  const back = ["/labels", "/projects", "/focus", "/search", ...ACCOUNT_ROUTES].includes(props.path) ? "/browse" : undefined;
  return <RouteSkeleton {...props} header={<PageHeader back={back} />} />;
}
