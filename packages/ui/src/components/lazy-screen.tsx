"use client";

import { Component, Suspense, lazy, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode, type RefObject } from "react";
import { useT } from "./language";
import { revealReadContent, skeletonVisibleAt } from "./motion";
import { ListSkeleton } from "./skeleton";

class ScreenBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function DeferredFallback({ visibleAt, children }: { visibleAt: RefObject<number | undefined>; children: ReactNode }) {
  useLayoutEffect(() => {
    visibleAt.current = skeletonVisibleAt();
  }, [visibleAt]);
  return children;
}

function DeferredReveal({ start, end, visibleAt }: {
  start: RefObject<HTMLTemplateElement | null>;
  end: RefObject<HTMLTemplateElement | null>;
  visibleAt: RefObject<number | undefined>;
}) {
  useLayoutEffect(() => {
    const deadline = visibleAt.current;
    visibleAt.current = undefined;
    if (deadline === undefined || performance.now() < deadline || !end.current) return;
    // As âncoras não criam uma caixa entre a tela e seu contêiner flex/grid.
    const targets: HTMLElement[] = [];
    for (let node = start.current?.nextElementSibling; node && node !== end.current; node = node.nextElementSibling) {
      if (!(node instanceof HTMLElement) || node.matches(".topbar, .m-top, .titlebar")) continue;
      // Se a tela ainda espera dados, o fade pertence à leitura que vai preencher o skeleton.
      if (!node.matches(".skeleton") && !node.querySelector(".skeleton")) targets.push(node);
    }
    return revealReadContent(targets);
  }, [start, end, visibleAt]);
  return null;
}

function DeferredBody({ fallback, children }: { fallback: ReactNode; children: ReactNode }) {
  const start = useRef<HTMLTemplateElement>(null);
  const end = useRef<HTMLTemplateElement>(null);
  const visibleAt = useRef<number>(undefined);
  return <>
    <template ref={start} />
    <Suspense fallback={<DeferredFallback visibleAt={visibleAt}>{fallback}</DeferredFallback>}>
      {children}
      <DeferredReveal start={start} end={end} visibleAt={visibleAt} />
    </Suspense>
    <template ref={end} />
  </>;
}

/** Adia apenas a tela, mantendo navegação, diálogos e rascunhos fora da suspensão. */
export function lazyScreen<Props extends object>(load: () => Promise<{ default: ComponentType<Props> }>, Fallback?: ComponentType<Props>) {
  const InitialScreen = lazy(load);

  return function DeferredScreen(props: Props) {
    const t = useT();
    const [{ Screen, attempt }, setScreen] = useState(() => ({ Screen: InitialScreen, attempt: 0 }));
    return (
      <ScreenBoundary key={attempt} fallback={<div className="empty">
        <strong role="alert">{t("Não foi possível carregar o Feito.")}</strong>
        <button type="button" className="btn" onClick={() => setScreen(({ attempt }) => ({ Screen: lazy(load), attempt: attempt + 1 }))}>
          {t("Tentar de novo")}
        </button>
      </div>}>
        <DeferredBody fallback={Fallback ? <Fallback {...props} /> : <ListSkeleton />}>
          <Screen {...props} />
        </DeferredBody>
      </ScreenBoundary>
    );
  };
}
