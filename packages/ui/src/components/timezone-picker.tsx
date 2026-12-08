"use client";
import { getLocale, translate as t } from "../client/locale";
import { moveFocus } from "../client/focus-modality";
import { useT } from "./language";

import { describeZone, deviceTimezone, listZones, searchTerms, zoneKey, type Zone } from "@feito/core/domain/timezones";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { IconCheck, IconChevronDown, IconMonitor, IconSearch } from "./icons";
import { Dialog, Popover, useIsMobile } from "./ui";

const describe = (id: string) => describeZone(id, new Date(), getLocale(), (region) => t(region));

export const zoneCity = (id: string) => describe(id).city;

/** Continente e cidade, como no identificador do fuso: "América / Maceió". */
const zonePath = ({ region, city }: Zone) => [...(region ? region.split(" · ") : []), city].join(" / ");
export const zoneLabel = (id: string) => {
  const zone = describe(id);
  return `${zonePath(zone)} · ${zone.offsetLabel}`;
};

let cache: Zone[] | null = null;
let cacheLocale = getLocale();
function allZones(extra: string) {
  if (!cache || cacheLocale !== getLocale() || !cache.some((zone) => zoneKey(zone.id) === zoneKey(extra))) {
    cacheLocale = getLocale();
    cache = listZones(cacheLocale, (region) => t(region), extra);
  }
  return cache;
}

/** Com `fill`, o campo ocupa a largura toda e a lista abre logo abaixo dele, com a mesma largura. */
export function TimezonePicker({ id, value, onChange, fill = false }: { id?: string; value: string; onChange: (zone: string) => void; fill?: boolean }) {
  const t = useT();
  const mobile = useIsMobile();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const current = useMemo(() => describe(value), [value, t]);

  const pick = (zone: string) => {
    setOpen(false);
    moveFocus(anchor);
    if (zoneKey(zone) !== zoneKey(value)) onChange(zone);
  };

  const panel = open && <ZoneSearch value={value} onPick={pick} mobile={mobile} />;

  return (
    <>
      <button ref={setAnchor} id={id} type="button" className="select tz-trigger" aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen((state) => !state)} onPointerDown={(event) => event.stopPropagation()}>
        <span className="tz-trigger-text">
          <span className="tz-city">{zonePath(current)}</span>
          <span className="tz-offset">{current.offsetLabel}</span>
        </span>
        <IconChevronDown />
      </button>
      {mobile ? (
        <Dialog open={open} onClose={close} title={t("Fuso horário")}>{panel}</Dialog>
      ) : (
        <Popover anchor={anchor} open={open} onClose={close} label={t("Escolher fuso horário")} align={fill ? "start" : "end"} width={fill ? anchor?.offsetWidth : 380}>
          {panel}
        </Popover>
      )}
    </>
  );
}

function ZoneSearch({ value, onPick, mobile }: { value: string; onPick: (zone: string) => void; mobile: boolean }) {
  const t = useT();
  const listId = useId();
  const zones = useMemo(() => allZones(value), [value, t]);
  const device = useMemo(() => deviceTimezone() ?? "", []);
  const deviceInfo = zones.find((zone) => zoneKey(zone.id) === zoneKey(device));
  const selected = (zone: Zone) => zoneKey(zone.id) === zoneKey(value);
  const [query, setQuery] = useState("");
  const tokens = useMemo(() => searchTerms(query), [query]);
  const visible = useMemo(
    () => (tokens.length ? zones.filter((zone) => tokens.every((token) => zone.haystack.includes(token))) : zones),
    [zones, tokens],
  );
  const [active, setActive] = useState(() => Math.max(0, zones.findIndex(selected)));
  const listRef = useRef<HTMLDivElement>(null);
  const scrollMode = useRef<ScrollLogicalPosition>("center");

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    node?.scrollIntoView({ block: scrollMode.current });
    scrollMode.current = "nearest";
  }, [active, visible]);

  const onQuery = (text: string) => {
    setQuery(text);
    setActive(0);
  };

  const onKey = (event: React.KeyboardEvent) => {
    const last = visible.length - 1;
    const move: Record<string, number> = {
      ArrowDown: Math.min(last, active + 1), ArrowUp: Math.max(0, active - 1),
      PageDown: Math.min(last, active + 8), PageUp: Math.max(0, active - 8),
    };
    if (event.key in move) {
      event.preventDefault();
      setActive(move[event.key]);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (visible[active]) onPick(visible[active].id);
    }
  };

  const optionId = (index: number) => `${listId}-o${index}`;

  return (
    <div className={`tz-panel${mobile ? " mobile" : ""}`}>
      <div className="tz-search">
        <IconSearch />
        <input data-autofocus className="tz-input" placeholder={t("Buscar cidade, país ou UTC−3")} value={query}
          role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list" aria-label={t("Buscar fuso horário")}
          aria-activedescendant={visible[active] ? optionId(active) : undefined}
          autoComplete="off" spellCheck={false}
          onChange={(event) => onQuery(event.target.value)} onKeyDown={onKey} />
      </div>
      {deviceInfo && !selected(deviceInfo) && !tokens.length && (
        <button type="button" className="mi tz-device" onClick={() => onPick(device)}>
          <IconMonitor />
          <span className="tz-label">
            <span>{t("Usar o deste dispositivo")}</span>
            <span className="tz-meta">{deviceInfo.city} · {deviceInfo.offsetLabel}</span>
          </span>
        </button>
      )}
      <div ref={listRef} id={listId} className="tz-list" role="listbox" aria-label={t("Fusos horários")}>
        {visible.map((zone, index) => (
          <div key={zone.id} id={optionId(index)} data-index={index} role="option" aria-selected={selected(zone)}
            className={`mi tz-option${index === active ? " hl" : ""}`}
            onPointerMove={() => { if (index !== active) { scrollMode.current = "nearest"; setActive(index); } }}
            onClick={() => onPick(zone.id)}>
            <span className="tz-check">{selected(zone) && <IconCheck />}</span>
            <span className="tz-label">
              <span className="tz-city">{zone.city}</span>
              <span className="tz-meta">{[zone.region, zone.name].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="tz-offset">{zone.offsetLabel}</span>
          </div>
        ))}
        {!visible.length && <p className="hint tz-empty">{t("Nenhum fuso encontrado para “")}{query.trim()}”.</p>}
      </div>
    </div>
  );
}
