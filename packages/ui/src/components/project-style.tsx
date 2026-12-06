"use client";
import { Skeleton, SkeletonBlock } from "./skeleton";
import { useLocale, useT } from "./language";

import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type SVGProps } from "react";
import { projectStyle, tagColor } from "../client/colors";
import { PROJECT_ICON_PATHS } from "../client/project-icon-paths";
import type { ProjectStyle } from "@feito/core/types";
import type { ProjectColor, ProjectIcon } from "@feito/core/validation/project-style";
import { IconChevronDown, IconSearch } from "./icons";
import { Popover } from "./ui";

export const COLOR_OPTIONS: { value: ProjectColor; label: string }[] = [
  { value: "cereja", label: "Cereja" }, { value: "vermelho", label: "Vermelho" }, { value: "coral", label: "Coral" },
  { value: "salmao", label: "Salmão" }, { value: "laranja", label: "Laranja" }, { value: "terracota", label: "Terracota" },
  { value: "ambar", label: "Âmbar" }, { value: "amarelo", label: "Amarelo" }, { value: "oliva", label: "Verde oliva" },
  { value: "limao", label: "Verde limão" }, { value: "verde", label: "Verde" }, { value: "floresta", label: "Verde floresta" },
  { value: "menta", label: "Verde menta" }, { value: "turquesa", label: "Turquesa" }, { value: "petroleo", label: "Azul petróleo" },
  { value: "ceu", label: "Azul céu" }, { value: "azul", label: "Azul" }, { value: "marinho", label: "Azul marinho" },
  { value: "indigo", label: "Índigo" }, { value: "uva", label: "Uva" }, { value: "violeta", label: "Violeta" },
  { value: "lavanda", label: "Lavanda" }, { value: "magenta", label: "Magenta" }, { value: "rosa", label: "Rosa" },
  { value: "marrom", label: "Marrom" }, { value: "taupe", label: "Taupe" }, { value: "grafite", label: "Grafite" },
  { value: "cinza", label: "Cinza" },
];

export const colorValue = (color: ProjectColor) => `var(--proj-${color})`;

type IconNames = typeof import("../client/project-icon-names");
let loadedNames: IconNames | undefined;

/** Nomes e categorias dos ícones, carregados com o primeiro controle que abre o seletor. */
function useIconNames() {
  const [names, setNames] = useState(loadedNames);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (names) return;
    let active = true;
    setFailed(false);
    import("../client/project-icon-names").then((module) => {
      loadedNames = module;
      if (active) setNames(module);
    }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [names, attempt]);
  return { names, failed, retry: () => setAttempt((value) => value + 1) };
}

export function Glyph({ icon, ...rest }: SVGProps<SVGSVGElement> & { icon: ProjectIcon }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" {...rest}>
      <path d={PROJECT_ICON_PATHS[icon] ?? PROJECT_ICON_PATHS.hash} />
    </svg>
  );
}

/** Ícone e cor de um projeto pelo id (lidos da navegação carregada). */
export function ProjectGlyph({ id, className, style }: { id: string | null | undefined; className?: string; style?: React.CSSProperties }) {
  const { icon, color } = projectStyle(id);
  return <Glyph icon={icon} className={className} style={{ color, ...style }} />;
}

/** Setas percorrem a grade; Tab entra e sai dela por uma única opção. */
function moveInGrid(event: KeyboardEvent<HTMLDivElement>) {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const current = event.target as HTMLButtonElement;
  const options = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    options[options.indexOf(current) + step]?.focus();
    return;
  }
  // Os títulos quebram a grade e deixam linhas incompletas: o vizinho de cima ou de baixo vem da posição na tela.
  const ahead = options.filter((option) => (option.offsetTop - current.offsetTop) * step > 0);
  const row = (step > 0 ? ahead[0] : ahead.at(-1))?.offsetTop;
  const distance = (option: HTMLButtonElement) => Math.abs(option.offsetLeft - current.offsetLeft);
  ahead.filter((option) => option.offsetTop === row).sort((a, b) => distance(a) - distance(b))[0]?.focus();
}

export function PickerGrid<T extends string | null>({ label, options, selected, onSelect, children, className, autoFocus, showTooltips = true }: {
  label: string; options: { value: T; label: string; heading?: string }[]; selected: T; onSelect: (value: T) => void;
  children: (value: T) => ReactNode; className: string; autoFocus?: boolean; showTooltips?: boolean;
}) {
  const [focused, setFocused] = useState<T>();
  const has = (value: T | undefined) => options.some((option) => option.value === value);
  const tabStop = has(focused) ? focused : has(selected) ? selected : options[0]?.value;
  return (
    <div className={className} role="group" aria-label={label} onKeyDown={moveInGrid}>
      {options.map((option) => (
        <Fragment key={option.value ?? "auto"}>
          {option.heading && <div className="ps-group-title">{option.heading}</div>}
          <button type="button" aria-pressed={option.value === selected} aria-label={option.label}
            data-tooltip={showTooltips ? option.label : undefined} className="ps-choice" tabIndex={option.value === tabStop ? 0 : -1}
            data-autofocus={(autoFocus && option.value === tabStop) || undefined}
            onFocus={() => setFocused(() => option.value)} onClick={() => onSelect(option.value)}>
            {children(option.value)}
          </button>
        </Fragment>
      ))}
    </div>
  );
}

const colorOptions = (t: ReturnType<typeof useT>): { value: ProjectColor | null; label: string }[] =>
  [{ value: null, label: t("Automática") }, ...COLOR_OPTIONS.map(({ value, label }) => ({ value, label: t(label) }))];

/** Busca e grade de ícones por categoria, comuns ao título da página e ao formulário. */
function IconPicker({ icon, onSelect }: { icon: ProjectIcon; onSelect: (icon: ProjectIcon) => void }) {
  const t = useT();
  const locale = useLocale();
  const { names, failed, retry } = useIconNames();
  const [query, setQuery] = useState("");
  // No toque, focar a busca abriria o teclado por cima das opções.
  const [touch] = useState(() => window.matchMedia("(pointer: coarse)").matches);
  const options = useMemo(() => names?.searchProjectIcons(query).flatMap((group) => group.icons.map((entry, index) => (
    { value: entry.value, label: entry.names[locale], heading: index ? undefined : t(group.label) }
  ))), [names, query, locale, t]);
  const body = useRef<HTMLDivElement>(null);
  // Abre com o ícone atual à vista; depois disso a rolagem é de quem usa.
  useLayoutEffect(() => {
    const grid = body.current?.querySelector<HTMLElement>(".ps-icons");
    const current = grid?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (grid && current) grid.scrollTop = current.offsetTop - (grid.clientHeight - current.offsetHeight) / 2;
  }, [names]);
  return (
    <div ref={body} className="ps-icon-picker">
      <label className="ps-search">
        <IconSearch />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label={t("Buscar ícones")}
          placeholder={t("Buscar ícones")} autoComplete="off" data-autofocus={!touch || undefined}
          onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
      </label>
      {options?.length ? (
        <PickerGrid className="ps-icons" label={t("Ícone")} options={options} selected={icon} autoFocus={touch} onSelect={onSelect}>
          {(value) => <Glyph icon={value} />}
        </PickerGrid>
      ) : options ? <p className="ps-empty" role="status">{t("Nenhum ícone encontrado")}</p>
        : failed ? (
          <div className="ps-empty" role="alert">
            <p>{t("Não foi possível carregar os ícones.")}</p>
            <button type="button" className="btn" onClick={retry}>{t("Tentar de novo")}</button>
          </div>
        ) : <Skeleton><div className="ps-icons sk-icons">
          {Array.from({ length: 42 }, (_, index) => <SkeletonBlock key={index} width={20} height={20} />)}
        </div></Skeleton>}
    </div>
  );
}

function StylePickerBody({ projectId, color, icon, onChange }: {
  projectId: string; color: ProjectColor | null; icon: ProjectIcon; onChange: (style: Partial<ProjectStyle>) => void;
}) {
  const t = useT();
  const tint = color ? colorValue(color) : tagColor(projectId);
  return (
    <div className="ps-picker" style={{ "--ps-tint": tint } as CSSProperties} onContextMenu={(event) => event.stopPropagation()}>
      <IconPicker icon={icon} onSelect={(value) => onChange({ icon: value })} />
      <div className="ps-picker-title" aria-hidden="true">{t("Cor")}</div>
      <PickerGrid<ProjectColor | null> className="ps-colors" label={t("Cor")} selected={color} onSelect={(value) => onChange({ color: value })}
        options={colorOptions(t)}>
        {(value) => <span className={`ps-swatch${value ? "" : " auto"}`} style={value ? { background: colorValue(value) } : undefined} />}
      </PickerGrid>
    </div>
  );
}

/** Ícone do projeto no título da página: abre a escolha de ícone e cor, e cada escolha é salva na hora. */
export function ProjectStyleButton({ projectId, color, icon, onChange }: {
  projectId: string; color: ProjectColor | null; icon: ProjectIcon; onChange: (style: Partial<ProjectStyle>) => void;
}) {
  const t = useT();
  useIconNames(); // Adianta os nomes, para o seletor já abrir completo.
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const change = (style: Partial<ProjectStyle>) => {
    if ((style.icon !== undefined && style.icon !== icon) || (style.color !== undefined && style.color !== color)) onChange(style);
  };
  return (
    <>
      <button ref={setAnchor} type="button" className="project-style-btn" aria-label={t("Mudar ícone e cor do projeto")}
        aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Glyph icon={icon} style={{ color: color ? colorValue(color) : tagColor(projectId) }} />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} label={t("Ícone e cor do projeto")} width={308}>
        <StylePickerBody projectId={projectId} color={color} icon={icon} onChange={change} />
      </Popover>
    </>
  );
}

/** Campos Ícone e Cor do formulário de projeto: o ícone abre uma grade; as cores ficam à vista, em grade navegável pelas setas. */
export function ProjectStyleFields({ projectId, color, icon, disabled, onColor, onIcon }: {
  projectId?: string; color: ProjectColor | null; icon: ProjectIcon; disabled?: boolean;
  onColor: (color: ProjectColor | null) => void; onIcon: (icon: ProjectIcon) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const { names } = useIconNames();
  const id = useId();
  const [open, setOpen] = useState(false);
  const iconRef = useRef<HTMLButtonElement>(null);
  const auto = projectId ? tagColor(projectId) : "var(--text-3)";
  const current = color ? colorValue(color) : auto;
  const colorName = t(color ? COLOR_OPTIONS.find((option) => option.value === color)?.label ?? "" : "Automática");
  const close = () => setOpen(false);

  return (
    <div className="ps-fields">
      <div className="ps-field">
        <span className="lbl" id={`${id}-icon`}>{t("Ícone")}</span>
        <button ref={iconRef} type="button" className="inline-input ps-select ps-icon-btn" disabled={disabled}
          aria-haspopup="dialog" aria-expanded={open} aria-labelledby={`${id}-icon ${id}-icon-value`}
          onClick={() => setOpen(!open)}>
          <Glyph icon={icon} style={{ color: current }} />
          <span id={`${id}-icon-value`} className="ps-value">{names?.projectIconName(icon, locale)}</span>
          <IconChevronDown className="sm" />
        </button>
      </div>

      <div className="ps-field ps-color-field">
        <span className="lbl" id={`${id}-color`}>{t("Cor")}<span className="ps-color-name">{colorName}</span></span>
        <PickerGrid<ProjectColor | null> className="ps-colors ps-colors-inline" label={t("Cor")} selected={color}
          onSelect={(value) => !disabled && onColor(value)}
          options={colorOptions(t)}>
          {(value) => <span className={`ps-swatch${value ? "" : " auto"}`} style={value ? { background: colorValue(value) } : undefined} />}
        </PickerGrid>
      </div>

      <Popover anchor={iconRef.current} open={open} onClose={close} label={t("Ícone do projeto")} width={308} align="end">
        <div className="ps-picker" style={{ "--ps-tint": current } as CSSProperties}>
          <IconPicker icon={icon} onSelect={(value) => { onIcon(value); close(); }} />
        </div>
      </Popover>
    </div>
  );
}
