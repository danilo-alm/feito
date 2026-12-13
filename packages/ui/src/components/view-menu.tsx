"use client";

import { useT } from "./language";

import { useRef, useState } from "react";
import type { Layout, ProjectView, SortMode } from "@feito/core/types";
import { IconBoard, IconCalendar, IconCheck, IconChevronDown, IconClock, IconHelp, IconList, IconTable } from "./icons";
import { Dialog, Popover, SegmentedControl, useIsMobile, useIsPhone } from "./ui";

export const SORT_LABEL: Record<SortMode, string> = { manual: "Manual", date: "Data planejada", priority: "Prioridade" };
export const LAYOUT_LABEL: Record<Layout, string> = { list: "Lista", board: "Painel", calendar: "Calendário", table: "Tabela" };
const LAYOUT_HELP = "Lista, Painel e Tabela mostram as mesmas tarefas e seções. O Calendário distribui as tarefas pela data planejada.";
const LAYOUT_ICON: Record<Layout, typeof IconList> = { list: IconList, board: IconBoard, calendar: IconCalendar, table: IconTable };

/**
 * Onde o menu aparece: um projeto, a Entrada, uma agenda (Hoje e Em breve, agrupadas por dia e só com o layout)
 * ou a página pública de um projeto (só layout e concluídas, sem gravar).
 */
export type ViewScope = "project" | "inbox" | "agenda" | "shared";

/** Layouts que o seletor oferece: a Tabela não cabe no telefone. */
const pickableLayouts = (phone: boolean, hideBoard: boolean, hideCalendar: boolean) => (Object.keys(LAYOUT_LABEL) as Layout[])
  .filter((layout) => !(layout === "board" && hideBoard) && !(layout === "calendar" && hideCalendar) && !(layout === "table" && phone));

/** No celular não há Tabela: uma visão salva assim aparece como Lista, sem alterar o que está gravado. */
export const visibleLayout = (layout: Layout, phone: boolean): Layout => phone && layout === "table" ? "list" : layout;

/** Opções de layout lado a lado: no menu de visualização e na página pública do projeto. */
export function LayoutPicker({ value, onPick, label, timeline, hideBoard = false, hideCalendar = false }: {
  /** Nulo quando a Agenda está ligada. */
  value: Layout | null;
  onPick: (layout: Layout) => void;
  label: string;
  timeline?: { on: boolean; onPick: () => void };
  /** A Entrada não tem seções para virar colunas: o Painel nem aparece. */
  hideBoard?: boolean;
  hideCalendar?: boolean;
}) {
  const t = useT();
  const phone = useIsPhone();
  const layouts = pickableLayouts(phone, hideBoard, hideCalendar);
  const layoutIndex = value === null ? -1 : layouts.indexOf(value);
  const timelineCount = timeline ? 1 : 0;
  const activeIndex = timeline?.on ? 0 : layoutIndex < 0 ? -1 : layoutIndex + timelineCount;
  return (
    <SegmentedControl count={layouts.length + timelineCount} activeIndex={activeIndex} role="radiogroup" aria-label={label}>
      {timeline && <button type="button" className={`seg-o${timeline.on ? " on" : ""}`} role="radio" aria-checked={timeline.on}
        onClick={() => !timeline.on && timeline.onPick()}><IconClock />{t("Agenda")}</button>}
      {layouts.map((layout) => {
        const Icon = LAYOUT_ICON[layout];
        const on = value === layout;
        return (
          <button key={layout} type="button" className={`seg-o${on ? " on" : ""}`} role="radio" aria-checked={on}
            onClick={() => !on && onPick(layout)}><Icon />{t(LAYOUT_LABEL[layout])}</button>
        );
      })}
    </SegmentedControl>
  );
}

export function ViewMenu({ view, scope, onChange, timeline, hideCalendar = false }: {
  view: ProjectView;
  scope: ViewScope;
  onChange: (patch: Partial<ProjectView>) => void;
  /** Hoje: a Agenda aparece como primeira opção de layout. */
  timeline?: { on: boolean; onPick: () => void };
  hideCalendar?: boolean;
}) {
  const t = useT();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const sortRef = useRef<HTMLButtonElement>(null);
  const mobile = useIsMobile();
  const phone = useIsPhone();
  const isInbox = scope === "inbox";
  const agenda = scope === "agenda";
  const shared = scope === "shared";
  const layout = visibleLayout(view.layout, phone);
  const timelineOn = !!timeline?.on;
  const label = t("Mostrar: {0}", [timelineOn ? t("Agenda") : t(LAYOUT_LABEL[layout])]);
  const LayoutIcon = timelineOn ? IconClock : LAYOUT_ICON[layout];
  // Todos os nomes que o botão pode mostrar: a faixa do desktop esconde o nome pelo mais largo deles,
  // para que trocar de layout não decida sozinho se o nome cabe.
  const choices = [...(timeline ? [t("Agenda")] : []), ...pickableLayouts(phone, isInbox, hideCalendar).map((option) => t(LAYOUT_LABEL[option]))];
  const close = () => { setOpen(false); setSortOpen(false); };
  const closeSort = () => setSortOpen(false);

  const body = (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: mobile ? "8px 16px 24px" : "16px 18px 14px" }}>
      {!mobile && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h2 style={{ fontSize: 16, fontWeight: 700 }}>{t("Visualização")}</h2>
          <span className="icon-btn" style={{ width: 30, height: 30 }} role="img" tabIndex={0}
            aria-label={t("Sobre os layouts")} aria-description={t(LAYOUT_HELP)} data-tooltip={t(LAYOUT_HELP)}>
            <IconHelp />
          </span>
        </div>
      )}
      <div className="lbl" style={{ color: "var(--text-2)", fontSize: 12 }}>Layout</div>
      <LayoutPicker value={timelineOn ? null : layout} onPick={(next) => onChange({ layout: next })}
        label={agenda ? t("Layout") : t("Layout do projeto")} timeline={timeline} hideBoard={isInbox} hideCalendar={hideCalendar} />
      {!agenda && <div className="row">
        <span id="show-completed-label">{t("Mostrar concluídas")}</span>
        <button type="button" className={`switch${view.showCompleted ? " on" : ""}`} role="switch" aria-checked={view.showCompleted}
          aria-labelledby="show-completed-label" onClick={() => onChange({ showCompleted: !view.showCompleted })} />
      </div>}
      {!shared && <>
      <div className="msep" style={{ margin: mobile ? "0 -16px" : "0 -18px" }} />
      {!agenda && <div className="grp-h">{t("Ordenar")}</div>}
      <div className="row">
        <span>{t("Agrupar")}</span>
        <span className="select" aria-disabled="true" style={{ color: "var(--text-2)" }}>{layout === "calendar" || agenda ? t("Por dia") : isInbox ? t("Nenhum") : t("Seções do projeto")}</span>
      </div>
      {!agenda && <div className="row">
        <span id="sort-label">{t("Ordenar")}</span>
        <button ref={sortRef} type="button" className="select" aria-haspopup="listbox" aria-expanded={sortOpen}
          aria-labelledby="sort-label sort-value" onClick={() => setSortOpen((value) => !value)}>
          <span id="sort-value">{t(SORT_LABEL[view.sortMode])}</span>
          <IconChevronDown />
        </button>
      </div>}
      <Popover anchor={sortRef.current} open={sortOpen} onClose={closeSort} label={t("Ordenar tarefas")} role="listbox" width={200} align="end">
        <div className="ps-list" role="presentation">
          {(Object.keys(SORT_LABEL) as SortMode[]).map((mode) => {
            const selected = view.sortMode === mode;
            return (
              <button key={mode} type="button" role="option" aria-selected={selected}
                className={`mi ps-option${selected ? " on" : ""}`} data-autofocus={selected || undefined}
                onClick={() => { onChange({ sortMode: mode }); closeSort(); }}>
                <span className="ps-check">{selected && <IconCheck />}</span>
                <span>{t(SORT_LABEL[mode])}</span>
              </button>
            );
          })}
        </div>
      </Popover>
      <div className="hint" style={{ display: "flex", alignItems: "center", gap: 6 }}>
        {t("Filtros por data, prioridade e etiqueta ficam na busca")}{" "}<span className="kbd">/</span>
      </div>
      </>}
    </div>
  );

  return (
    <>
      <button ref={setAnchor} type="button" className={`icon-btn tool-btn view-btn${open ? " on" : ""}`}
        data-tooltip={label} aria-label={label} aria-haspopup="dialog" aria-expanded={open}
        onClick={() => open ? close() : setOpen(true)}>
        <LayoutIcon />
        <span className="tool-label" data-choices={choices.join("\n")}>{timelineOn ? t("Agenda") : t(LAYOUT_LABEL[layout])}</span>
        <IconChevronDown className="view-chev" />
      </button>
      {mobile
        ? <Dialog open={open} onClose={close} title={t("Visualização")}>{body}</Dialog>
        : <Popover anchor={anchor} open={open} onClose={close} label={t("Visualização")} align="end" width={380}>{body}</Popover>}
    </>
  );
}
