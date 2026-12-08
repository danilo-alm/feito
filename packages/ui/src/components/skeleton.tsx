import type { ReactNode } from "react";
import { useT } from "./language";

export function Skeleton({ children, className = "" }: { children: ReactNode; className?: string }) {
  const t = useT();
  return (
    <div className={`skeleton ${className}`} aria-busy="true" role="status" aria-label={t("Carregando")}>
      <div className="sk-shapes" aria-hidden="true">{children}</div>
    </div>
  );
}

/** Decorative geometry. Use Skeleton to mark the region it stands in for. */
export function SkeletonBlock({ width, height = 12, round = false }: { width: number | string; height?: number; round?: boolean }) {
  return <span className={`sk-block${round ? " round" : ""}`} style={{ width, height }} />;
}

const ICON_SIZE = { task: 18, menu: 18, card: 18, detail: 32, attachment: 40, text: 0 } as const;

export function SkeletonRows({ rows = 4, kind = "task", heading = false }: {
  rows?: number; kind?: "task" | "menu" | "detail" | "text" | "card" | "attachment"; heading?: boolean;
}) {
  return (
    <div className={`sk-rows sk-${kind}-rows`}>
      {heading && <div className="sk-group-head"><SkeletonBlock width={126} height={14} /></div>}
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="sk-row">
          {kind !== "text" && <SkeletonBlock width={ICON_SIZE[kind]} height={ICON_SIZE[kind]} round={kind === "task" || kind === "card"} />}
          <div className="sk-row-copy">
            <SkeletonBlock width={`${[72, 54, 65, 46][index % 4]}%`} />
            {(kind === "detail" || kind === "attachment") && <SkeletonBlock width="38%" height={9} />}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ListSkeleton(props: Parameters<typeof SkeletonRows>[0]) {
  return <Skeleton><SkeletonRows {...props} /></Skeleton>;
}
