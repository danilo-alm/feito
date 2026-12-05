"use client";

import type { ReactNode } from "react";
import { IconChevronDown } from "./icons";
import { useT } from "./language";

export function SectionCollapseButton({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const t = useT();
  return (
    <button type="button" className="icon-btn section-collapse" aria-label={t(collapsed ? "Expandir seção" : "Recolher seção")}
      aria-expanded={!collapsed} onClick={onToggle}>
      <IconChevronDown aria-hidden="true" />
    </button>
  );
}

export function SectionContents({ collapsed, children }: { collapsed: boolean; children: ReactNode }) {
  return (
    <div className="section-contents" data-collapsed={collapsed || undefined} inert={collapsed} aria-hidden={collapsed || undefined}>
      <div className="section-contents-inner">{children}</div>
    </div>
  );
}
