"use client";
import { useEffect } from "react";
import { defaultRoute, forgetRoute, isRememberable, rememberRoute, routeExists, takeRestored } from "../client/last-route";
import { usePathname, useRouter } from "../navigation";
import { useApp } from "./app";

/**
 * Guarda a página em que a pessoa está para reabri-la na próxima visita e confere a página reaberta: se o projeto ou a
 * etiqueta não existe mais, esquece o endereço e volta para a página padrão. Vai dentro do AppShell e não desenha nada.
 */
export function LastPage({ scope }: { scope: string }) {
  const { nav } = useApp();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!nav) return;
    const restored = takeRestored(scope);
    if (!restored || routeExists(restored, nav)) return;
    forgetRoute(scope);
    if (pathname === restored) router.replace(defaultRoute);
  }, [nav]);

  useEffect(() => {
    if (isRememberable(pathname)) rememberRoute(scope, pathname);
  }, [scope, pathname]);

  return null;
}
