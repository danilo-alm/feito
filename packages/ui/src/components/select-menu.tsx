"use client";
import { useCallback, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { moveFocus } from "../client/focus-modality";
import { IconCheck, IconChevronDown } from "./icons";
import { Dialog, Popover, useIsMobile } from "./ui";

export type SelectOption<T extends string> = { value: T; label: ReactNode; lang?: string };

function OptionList<T extends string>({ label, value, options, onSelect, fill }: {
  label: string; value: T; options: readonly SelectOption<T>[]; onSelect: (value: T) => void; fill: boolean;
}) {
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]')];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
      : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  };
  // Com a largura do campo, a lista não impõe a largura mínima do menu: ela estouraria o popover.
  return <div className="menu" role="listbox" aria-label={label} onKeyDown={onKey} style={fill ? { minWidth: 0 } : undefined}>
    {options.map((option) => <button key={option.value} type="button" role="option"
      aria-selected={value === option.value} data-autofocus={value === option.value || undefined}
      className="mi" lang={option.lang} onClick={() => onSelect(option.value)}>
      <span style={{ flex: 1 }}>{option.label}</span>{value === option.value && <IconCheck />}
    </button>)}
  </div>;
}

/**
 * Campo de escolha com a lista do app no lugar do `<select>` do navegador: popover no desktop e folha no celular.
 * Com `fill`, o campo ocupa a largura toda e a lista abre logo abaixo dele, com a mesma largura.
 * Com `nested`, o campo está dentro de um popover: no celular a lista abre numa folha por cima dele, não num diálogo.
 */
export function SelectMenu<T extends string>({ id, label, closeLabel, value, options, onChange, onReselect, fill = false, disabled = false, nested = false }: {
  id: string; label: string; closeLabel?: string; value: T; options: readonly SelectOption<T>[];
  onChange: (value: T) => void | Promise<void>; onReselect?: () => void; fill?: boolean; disabled?: boolean; nested?: boolean;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const mobile = useIsMobile();
  const close = useCallback(() => setOpen(false), []);
  const busy = saving || disabled;
  const select = async (next: T) => {
    close();
    moveFocus(anchor.current);
    if (next === value) {
      onReselect?.();
      return;
    }
    setSaving(true);
    try { await onChange(next); } finally { setSaving(false); }
  };
  const current = options.find((option) => option.value === value);
  const choices = <OptionList label={label} value={value} options={options} onSelect={(next) => void select(next)} fill={fill && !mobile} />;
  return <>
    <button id={id} ref={anchor} type="button" className="select" aria-disabled={busy} aria-busy={saving}
      aria-haspopup={mobile ? "dialog" : "listbox"} aria-expanded={open}
      onClick={() => { if (!busy) setOpen((state) => !state); }}>
      <span lang={current?.lang}>{current?.label}</span><IconChevronDown />
    </button>
    {mobile && !nested ? <Dialog open={open} onClose={close} title={label} closeLabel={closeLabel}>{choices}</Dialog>
      : <Popover anchor={anchor.current} open={open} onClose={close} label={label} align={fill ? "start" : "end"} sheet={nested}
        width={fill && !mobile ? anchor.current?.offsetWidth : undefined}>
        {choices}
      </Popover>}
  </>;
}
