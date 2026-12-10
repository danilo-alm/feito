"use client";
import { ListSkeleton } from "./skeleton";
import { defaultLocale } from "@feito/core/domain/preferences";
import { useT } from "./language";
import { languages, loadLocale } from "../client/locale";

import { LanguagePicker } from "./language-picker";
import { SelectMenu } from "./select-menu";
import { Link, useRouter } from "../navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { api } from "../client/api";
import { cacheScope, setQueryData, useQuery } from "../client/store";
import { setDailySummaryEnabled, setDailySummaryHour, setShowScrollbars, setSpellcheckDisabled, useDailySummaryEnabled, useDailySummaryHour, useShowScrollbars, useSpellcheck } from "../client/device-preferences";
import { notificationsAllowed, requestNotifications } from "../client/notifications";
import { formatTime } from "../client/dates";
import { projectShortcutKeys, projectShortcutLabel, setProjectShortcutKey, type ProjectShortcutKey } from "../client/project-shortcuts";
import { ACCENTS, isHexAccent, type Accent, type DarkTheme, type HexAccent, type LightTheme, type Me, type PresetAccent, type ProjectSummary, type Preferences } from "@feito/core/types";
import { CONTENT_WIDTH, contentWidth, setAppearance, useAppearance } from "../client/appearance";
import { computedRgbToHex } from "../client/accent-colors";
import { chosenAccent, chosenDark, chosenLight, darkThemes, isFeitoTheme, isLightTheme, lightThemes, systemColorScheme, themeName, type ThemeName } from "../client/themes";
import { refreshProjects, useApp } from "./app";
import { PageHeader } from "./chrome";
import { useTitlebar } from "./titlebar";
import { AccentColorEditor } from "./accent-color-editor";
import { ContentWidthPreview, resetContentWidth } from "./content-width";
import {
  IconCheck, IconChevronDown, IconColumnWidth, IconChevronLeft, IconChevronRight, IconClock, IconCoffee, IconEdit, IconGlobe, IconHash, IconKeyboard, IconLink, IconList, IconLock, IconMonitor, IconMoon, IconPlus, IconSliders, IconSofa, IconSun, IconToday,
} from "./icons";
import { LicensesButton } from "./licenses";
import { AmbienceSettings, TextSettings } from "./ambience-settings";
import { useAmbience } from "../client/ambience";
import { moveFocus } from "../client/focus-modality";
import { PickerGrid } from "./project-style";
import { TimezonePicker } from "./timezone-picker";
import { Dialog, Popover, ReadFallback, useIsMobile, useToast } from "./ui";

// Ajustes em grupos de linhas: ícone, nome e explicação à esquerda, controle à direita.
// O web e o desktop montam a página com os mesmos grupos; o desktop acrescenta os espaços de trabalho.

type SettingsSection = { id: string; label: string; content: ReactNode; anchors?: readonly string[]; icon: ReactNode; hint?: ReactNode; value?: ReactNode };
const TAB_KEY = "feito:settings-tab";

/**
 * Ajustes do web e do desktop. Em telas largas, as seções são abas e a última aberta volta na próxima visita.
 * No celular, a página é uma lista de seções e cada uma abre em tela própria, pela âncora da rota.
 */
export function SettingsScreen({ route, crumb, hint, version, mcp, general, openSupportPage }: {
  route: URL; crumb: string; hint: string; version: string;
  mcp: ReactNode;
  /** Grupos próprios da plataforma no fim de Geral (no desktop, a barra do sistema e as atualizações). */
  general?: ReactNode;
  openSupportPage?: () => Promise<void>;
}) {
  const t = useT();
  const mobile = useIsMobile();
  const titlebar = useTitlebar();
  const page = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const preferences: SettingsSection[] = [
    { id: "geral", label: t("Geral"), icon: <IconSliders />, value: <CurrentLanguage />, content: <GeneralSettings extra={general} />,
      anchors: ["idioma", "data-e-hora", "dispositivo", "barra-do-sistema", "atualizacoes"] },
    { id: "aparencia", label: t("Aparência"), icon: <IconSun />, value: <CurrentThemeName />, content: <AppearanceSettings />, anchors: ["tema", "texto", "layout"] },
    { id: "ambiente", label: t("Ambiente"), icon: <IconSofa />, value: <CurrentFaceName />, content: <AmbienceSettings />, anchors: ["estilo", "papel-de-parede", "mascote", "sons"] },
  ];
  const connections: SettingsSection[] = [
    { id: "mcp", label: "MCP", icon: <IconLink />, hint: t("Assistentes como o Claude"), content: mcp },
  ];
  const sections = [...preferences, ...connections];
  const anchor = route.hash.slice(1);
  const linked = sections.find((section) => section.id === anchor || section.anchors?.includes(anchor));
  const opened = mobile ? linked : undefined;
  const base = route.pathname + route.search;

  const shown = useRef({ mobile, id: opened?.id });
  useEffect(() => {
    const before = shown.current;
    shown.current = { mobile, id: opened?.id };
    if (linked && (!mobile || anchor !== linked.id)) document.getElementById(anchor)?.scrollIntoView();
    else if (mobile && (opened || before.id)) title.current?.scrollIntoView();
    // Ao trocar de tela, o foco vai para o título da seção e volta para a linha de onde ela foi aberta.
    if (!mobile || !before.mobile || before.id === opened?.id) return;
    if (opened) title.current?.focus({ preventScroll: true });
    else page.current?.querySelector<HTMLElement>(`[data-section="${before.id}"] a`)?.focus();
  }, [anchor, linked?.id, opened?.id, mobile]);

  const row = (section: SettingsSection) => (
    <li key={section.id} data-section={section.id}>
      <SettingsLinkRow href={`${base}#${section.id}`} icon={section.icon} label={section.label} hint={section.hint}
        trailing={<>{section.value && <span className="set-value">{section.value}</span>}<IconChevronRight className="set-chev" /></>} />
    </li>
  );
  const group = (name: string, items: SettingsSection[]) => (
    <section className="set-group" aria-label={name}>
      <h2>{name}</h2>
      <ul className="set-card set-list">{items.map(row)}</ul>
    </section>
  );
  return (
    <>
      <PageHeader crumb={crumb} mobileTitle={opened?.label ?? t("Ajustes")} back={opened ? base : "/browse"}
        backLabel={opened && t("Ajustes")} />
      <div className="content">
        <div ref={page} className="settings">
          <div className="page-h">
            {opened && titlebar && <Link className="btn ghost set-back" href={base}><IconChevronLeft />{t("Ajustes")}</Link>}
            <h1 ref={title} className="title" tabIndex={-1}>{opened?.label ?? t("Ajustes")}</h1>
            {!mobile && <p className="hint">{hint}</p>}
          </div>
          {opened ? <div key={opened.id} className="set-panel">{opened.content}</div>
            : mobile ? (
              <>
                {group(t("Preferências"), preferences)}
                {group(t("Conexões"), connections)}
                <ul className="set-card set-list">
                  <li>
                    <SupportLink className="set-row set-link" openSupportPage={openSupportPage}>
                      <RowText icon={<IconCoffee />} tone="brand" label={t("Apoie o Feito")} />
                      <span className="set-ext" aria-hidden="true">↗</span>
                    </SupportLink>
                  </li>
                </ul>
                <SettingsVersion version={version} />
              </>
            ) : <SettingsTabs tabs={sections} linked={linked} base={base} />}
        </div>
      </div>
      {!mobile && (
        <footer className="set-bar">
          <div className="set-bar-in">
            <SettingsVersion version={version} />
            <SupportLink className="set-support" openSupportPage={openSupportPage}>
              <IconCoffee />{t("Apoie o Feito")}<span aria-hidden="true">↗</span>
            </SupportLink>
          </div>
        </footer>
      )}
    </>
  );
}

/** Uma seção por vez; setas trocam de aba. */
function SettingsTabs({ tabs, linked, base }: { tabs: SettingsSection[]; linked?: SettingsSection; base: string }) {
  const t = useT();
  const router = useRouter();
  const [current, setCurrent] = useState(() => {
    try {
      const saved = localStorage.getItem(TAB_KEY);
      if (saved && tabs.some((tab) => tab.id === saved)) return saved;
    } catch {
      // Sem armazenamento, abre na primeira aba.
    }
    return tabs[0].id;
  });
  const list = useRef<HTMLDivElement>(null);
  const active = linked ?? tabs.find((tab) => tab.id === current) ?? tabs[0];
  const pick = (id: string) => {
    setCurrent(id);
    try { localStorage.setItem(TAB_KEY, id); } catch { /* Só lembra durante a visita. */ }
    if (linked) router.replace(base);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, Home: -Infinity, End: Infinity }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const index = tabs.indexOf(active);
    const next = Number.isFinite(step) ? (index + step + tabs.length) % tabs.length : step < 0 ? 0 : tabs.length - 1;
    pick(tabs[next].id);
    list.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  };
  return (
    <>
      <div ref={list} className="set-tabs" role="tablist" aria-label={t("Seções dos ajustes")} onKeyDown={onKeyDown}>
        {tabs.map((tab) => (
          <button key={tab.id} type="button" role="tab" id={`set-tab-${tab.id}`} aria-selected={tab.id === active.id}
            aria-controls={`set-panel-${tab.id}`} tabIndex={tab.id === active.id ? 0 : -1}
            className={`set-tab${tab.id === active.id ? " on" : ""}`} onClick={() => pick(tab.id)}>{tab.label}</button>
        ))}
      </div>
      <div className="set-panel" role="tabpanel" id={`set-panel-${active.id}`} aria-labelledby={`set-tab-${active.id}`}>
        {active.content}
      </div>
    </>
  );
}

/** Versão e licenças: no rodapé fixo em telas largas e no fim da lista no celular. */
function SettingsVersion({ version }: { version: string }) {
  const t = useT();
  return <p className="set-foot">Feito · {t("Versão")} {version} · <LicensesButton /></p>;
}

/** No desktop, o Tauri abre a página no navegador do sistema; no web, ela abre numa aba nova. */
function SupportLink({ className, openSupportPage, children }: {
  className: string; openSupportPage?: () => Promise<void>; children: ReactNode;
}) {
  const t = useT();
  const toast = useToast();
  return openSupportPage ? (
    <button type="button" className={className} onClick={() => {
      void openSupportPage().catch(() => toast(t("Não foi possível abrir a página de apoio no navegador."), { bad: true }));
    }}>{children}</button>
  ) : (
    <a className={className} href="https://buymeacoffee.com/daniloalm" target="_blank" rel="noopener noreferrer">{children}</a>
  );
}

export function SettingsGroup({ id, title, children, footer }: { id: string; title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <section id={id} className="set-group" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>{title}</h2>
      {children}
      {footer && <p className="set-foot">{footer}</p>}
    </section>
  );
}

type Tone = "brand" | "danger";
type RowContent = { icon: ReactNode; label: ReactNode; hint?: ReactNode; tone?: Tone; labelFor?: string };

function RowText({ icon, label, hint, tone, labelFor }: RowContent) {
  const labelClass = `set-label${tone ? ` tone-${tone}` : ""}`;
  return (
    <>
      <span className={`set-icon${tone ? ` tone-${tone}` : ""}`} aria-hidden="true">{icon}</span>
      <span className="set-text">
        {labelFor ? <label htmlFor={labelFor} className={labelClass}>{label}</label> : <span className={labelClass}>{label}</span>}
        {hint && <span className="hint">{hint}</span>}
      </span>
    </>
  );
}

/** Linha com controle à direita. `extra` ocupa a largura toda abaixo (prévias, formulários, avisos). */
export function SettingsRow({ control, extra, ...content }: RowContent & { control?: ReactNode; extra?: ReactNode }) {
  return (
    <div className="set-row">
      <RowText {...content} />
      {control && <div className="set-control">{control}</div>}
      {extra && <div className="set-extra">{extra}</div>}
    </div>
  );
}

/** Linha inteira clicável: leva a outra tela ou abre um diálogo. */
export function SettingsLinkRow({ href, onClick, trailing, ...content }: RowContent & {
  href?: string; onClick?: () => void; trailing?: ReactNode;
}) {
  const inner = <><RowText {...content} />{trailing ?? <IconChevronRight className="set-chev" />}</>;
  return href
    ? <Link className="set-row set-link" href={href}>{inner}</Link>
    : <button type="button" className="set-row set-link" onClick={onClick}>{inner}</button>;
}


export function useSavePreferences() {
  const t = useT();
  const app = useApp();
  return async (patch: Partial<Preferences>) => {
    const scope = cacheScope();
    const saved = await app.run(async () => {
      if (patch.locale) await loadLocale(patch.locale);
      if (scope !== cacheScope()) return undefined;
      return api.preferences(patch);
    }, {
      success: patch.timezone ? t("Fuso horário atualizado") : undefined,
      revalidate: patch.timezone ? (key) => key === "me" || refreshProjects(key) : undefined,
    });
    if (saved && scope === cacheScope()) {
      const changed = Object.fromEntries(Object.keys(patch).map((key) => [key, saved[key as keyof Preferences]]));
      setQueryData<Me>("me", (me) => me && { ...me, preferences: { ...me.preferences, ...changed } });
      return saved;
    }
  };
}

/** Miniatura do tema, pintada com os próprios tokens dele (data-theme no elemento). */
function ThemeCard({ theme, checked, onPick }: { theme: ThemeName; checked: boolean; onPick: () => void }) {
  const t = useT();
  return (
    <button type="button" role="radio" aria-checked={checked} className={`theme-card${checked ? " on" : ""}`} onClick={onPick}>
      <span className="theme-preview" data-theme={theme} aria-hidden="true">
        <span className="tp-side"><i className="tp-accent" /><i /><i /></span>
        <span className="tp-main">
          <i className="tp-title" />
          <span className="tp-row"><b style={{ borderColor: "var(--proj-violeta)" }} /><i /></span>
          <span className="tp-row"><b style={{ borderColor: "var(--proj-ambar)" }} /><i /></span>
          <span className="tp-row"><b style={{ borderColor: "var(--proj-turquesa)" }} /><i /></span>
        </span>
      </span>
      <span className="theme-name">{themeName(theme, t)}</span>
    </button>
  );
}

function ThemeGrid({ label, themes, value, onPick }: {
  label: string; themes: readonly ThemeName[]; value: ThemeName; onPick: (theme: ThemeName) => void;
}) {
  return (
    <div className="theme-grid" role="radiogroup" aria-label={label}>
      {themes.map((theme) => <ThemeCard key={theme} theme={theme} checked={theme === value} onPick={() => onPick(theme)} />)}
    </div>
  );
}

const accentNames: Record<PresetAccent, string> = {
  green: "Verde",
  teal: "Verde-azulado",
  mint: "Verde menta",
  lime: "Verde limão",
  cyan: "Ciano",
  sky: "Azul céu",
  blue: "Azul",
  indigo: "Índigo",
  violet: "Violeta",
  lavender: "Lavanda",
  purple: "Roxo",
  magenta: "Magenta",
  pink: "Rosa",
  red: "Vermelho",
  coral: "Coral",
  orange: "Laranja",
  terracotta: "Terracota",
  amber: "Âmbar",
  yellow: "Amarelo",
  graphite: "Grafite",
};
const accentOptions = [
  ...ACCENTS.filter((value) => value !== "graphite").map((value) => ({ value, label: accentNames[value] })),
  { value: "custom" as const, label: "Cor personalizada" },
];

function AccentPicker({ theme, value, onPick }: { theme: ThemeName; value: Accent; onPick: (accent: Accent) => void }) {
  const t = useT();
  const id = useId();
  const swatch = useRef<HTMLSpanElement>(null);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [customStart, setCustomStart] = useState<HexAccent | null>(null);
  const enabled = isFeitoTheme(theme);
  const custom = isHexAccent(value);
  const selected = custom ? "custom" : value;
  useEffect(() => {
    if (!enabled) {
      setOpen(false);
      setCustomStart(null);
    }
  }, [enabled]);

  const pick = (accent: Accent) => {
    setOpen(false);
    moveFocus(anchor);
    if (accent !== value) onPick(accent);
  };
  const openCustom = () => {
    const current = swatch.current && computedRgbToHex(getComputedStyle(swatch.current).backgroundColor);
    setOpen(false);
    moveFocus(anchor);
    setCustomStart(custom ? value : current ?? "#1e6b4e");
  };
  return (
    <SettingsRow icon={<IconMonitor />} label={<span id={id}>{t("Cor de destaque")}</span>}
      hint={<span id={`${id}-hint`}>{enabled
        ? t("Personaliza botões, itens ativos e indicadores de foco.")
        : t("O tema atual usa uma cor de destaque própria.")}</span>}
      control={
        <>
          <button ref={setAnchor} type="button" className="select accent-trigger" disabled={!enabled}
            aria-labelledby={enabled ? `${id} ${id}-value` : id} aria-describedby={`${id}-hint`}
            aria-haspopup="dialog" aria-expanded={enabled && open} onClick={() => setOpen(!open)}>
            <span ref={swatch} className="accent-swatch" data-theme={theme} data-accent={enabled && !custom ? value : undefined}
              style={enabled && custom ? { backgroundColor: value } : undefined} aria-hidden="true" />
            {enabled ? <><span id={`${id}-value`}>{custom ? value.toUpperCase() : t(accentNames[value])}</span><IconChevronDown /></> : <IconLock />}
          </button>
          <Popover anchor={anchor} open={enabled && open} onClose={() => setOpen(false)}
            label={t("Cor de destaque")} align="end" width={264}>
            <PickerGrid className="accent-picker" label={t("Cor de destaque")} selected={selected}
              options={accentOptions.map((option) => ({ ...option, label: t(option.label) }))}
              onSelect={(accent) => accent === "custom" ? openCustom() : pick(accent)} autoFocus showTooltips={false}>
              {(accent) => (
                accent === "custom"
                  ? <span className="accent-custom-option" aria-hidden="true">{custom ? <IconCheck /> : <IconPlus />}</span>
                  : <span className="accent-swatch" data-theme={theme} data-accent={accent} aria-hidden="true">
                    {accent === value && <IconCheck />}
                  </span>
              )}
            </PickerGrid>
          </Popover>
          <Dialog open={enabled && customStart !== null} onClose={() => setCustomStart(null)} title={t("Cor personalizada")} width={360}>
            {customStart !== null && <AccentColorEditor initial={customStart} onClose={() => setCustomStart(null)}
              onSave={(accent) => {
                setCustomStart(null);
                if (accent !== value) onPick(accent);
              }} />}
          </Dialog>
        </>
      } />
  );
}

function CurrentLanguage() {
  const locale = useApp().me.preferences.locale ?? defaultLocale;
  return <span lang={locale}>{languages.find((language) => language.value === locale)?.label}</span>;
}

function subscribeSystemColorScheme(onChange: () => void) {
  const media = systemColorScheme();
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** Tema em uso agora, já resolvida a escolha de seguir o sistema. */
function useCurrentTheme(): ThemeName {
  const appearance = useAppearance();
  const systemDark = useSyncExternalStore(subscribeSystemColorScheme, () => systemColorScheme().matches, () => false);
  const dark = appearance.theme === "system" ? systemDark : appearance.theme === "dark";
  return dark ? chosenDark(appearance) : chosenLight(appearance);
}

function CurrentFaceName() {
  const t = useT();
  return <>{useAmbience().face === "cozy" ? t("Aconchegante") : t("Clássica")}</>;
}

function CurrentThemeName() {
  const t = useT();
  return themeName(useCurrentTheme(), t);
}

/** Tema: segue o sistema com um tema claro e um escuro, ou fica fixo em um tema. */
function ThemeSettings() {
  const t = useT();
  const appearance = useAppearance();
  const follow = appearance.theme === "system";
  const light = chosenLight(appearance);
  const dark = chosenDark(appearance);
  const current = useCurrentTheme();
  const pickFixed = (theme: ThemeName) => setAppearance(isLightTheme(theme) ? { theme: "light", lightTheme: theme } : { theme: "dark", darkTheme: theme });
  return (
    <>
      <SettingsRow icon={<IconMonitor />} label={t("Seguir o sistema")} labelFor="theme-follow"
        hint={t("Usa um tema quando o sistema estiver claro e outro quando estiver escuro.")}
        control={<button id="theme-follow" type="button" role="switch" aria-checked={follow} className={`switch${follow ? " on" : ""}`}
          onClick={() => setAppearance({ theme: follow ? (isLightTheme(current) ? "light" : "dark") : "system" })} />}
        extra={follow ? (
          <div className="theme-groups">
            <div className="theme-group-h"><IconSun />{t("Quando o sistema estiver claro")}</div>
            <ThemeGrid label={t("Quando o sistema estiver claro")} themes={lightThemes} value={light} onPick={(theme) => setAppearance({ lightTheme: theme as LightTheme })} />
            <div className="theme-group-h"><IconMoon />{t("Quando o sistema estiver escuro")}</div>
            <ThemeGrid label={t("Quando o sistema estiver escuro")} themes={darkThemes} value={dark} onPick={(theme) => setAppearance({ darkTheme: theme as DarkTheme })} />
          </div>
        ) : (
          <div className="theme-groups">
            <ThemeGrid label={t("Tema")} themes={[...lightThemes, ...darkThemes]} value={current} onPick={pickFixed} />
          </div>
        )} />
      <AccentPicker theme={current} value={chosenAccent(appearance)} onPick={(accent) => setAppearance({ accent })} />
    </>
  );
}

function ContentWidthSetting() {
  const t = useT();
  const custom = contentWidth(useAppearance()) !== CONTENT_WIDTH.default;
  return (
    <SettingsRow icon={<IconColumnWidth />} label={t("Largura do conteúdo")}
      hint={t("Arraste uma das bordas para ajustar o espaço das telas. A outra acompanha.")}
      control={<button type="button" className="btn ghost" disabled={!custom} onClick={resetContentWidth}>{t("Restaurar padrão")}</button>}
      extra={<ContentWidthPreview />} />
  );
}

/** Geral: idioma, data e hora e o que vale só neste aparelho. */
function GeneralSettings({ extra }: { extra?: ReactNode }) {
  const t = useT();
  const app = useApp();
  const save = useSavePreferences();
  const spellcheck = useSpellcheck();
  const mobile = useIsMobile();
  return (
    <>
      <SettingsGroup id="idioma" title={t("Idioma")}>
        <div className="set-card">
          <SettingsRow icon={<IconMonitor />} label={t("Idioma")} labelFor="language" hint={t("Idioma da interface neste espaço.")}
            control={<LanguagePicker id="language" value={app.me.preferences.locale ?? defaultLocale}
              onChange={async (locale) => { await save({ locale }); }} />} />
        </div>
      </SettingsGroup>
      <SettingsGroup id="data-e-hora" title={t("Data e hora")}>
        <div className="set-card">
          <SettingsRow icon={<IconGlobe />} label={t("Fuso horário do perfil")} labelFor="tz"
            hint={t("Define o que é “Hoje” e quando uma tarefa fica atrasada.")}
            control={<TimezonePicker id="tz" value={app.timezone} onChange={(timezone) => void save({ timezone })} />} />
          <SettingsRow icon={<IconClock />} label={t("Formato de hora")} labelFor="time-format"
            control={<SelectMenu id="time-format" label={t("Formato de hora")} value={app.timeFormat} options={[
              { value: "24h", label: `${t("24 horas")} (14:30)` },
              { value: "12h", label: `${t("12 horas")} (2:30 PM)` },
            ]} onChange={async (timeFormat) => { await save({ timeFormat }); }} />} />
        </div>
      </SettingsGroup>
      <SettingsGroup id="dispositivo" title={t("Neste dispositivo")}>
        <div className="set-card">
          <SettingsRow icon={<IconEdit />} label={t("Corretor ortográfico")} labelFor="spellcheck"
            hint={t("Sublinha erros de digitação no título, na descrição e nos comentários das tarefas.")}
            control={
              <button id="spellcheck" type="button" role="switch" aria-checked={spellcheck}
                aria-label={t("Corretor ortográfico")} className={`switch${spellcheck ? " on" : ""}`}
                onClick={() => setSpellcheckDisabled(spellcheck)} />
            } />
          {!mobile && <ProjectShortcutSetting />}
          <DailySummarySetting />
        </div>
      </SettingsGroup>
      {extra}
    </>
  );
}

/** Resumo do dia por notificação do sistema, só neste aparelho e com o app aberto. */
function DailySummarySetting() {
  const t = useT();
  const toast = useToast();
  const { timeFormat } = useApp();
  const enabled = useDailySummaryEnabled();
  const hour = useDailySummaryHour();
  const toggle = async () => {
    if (enabled) return setDailySummaryEnabled(false);
    await requestNotifications();
    if (await notificationsAllowed()) return setDailySummaryEnabled(true);
    toast(t("O sistema não permitiu notificações do Feito. Libere nos ajustes do sistema e tente de novo."), { bad: true });
  };
  const time = (value: number) => formatTime(`${String(value).padStart(2, "0")}:00`, timeFormat);
  return (
    <>
      <SettingsRow icon={<IconToday />} label={t("Resumo do dia")} labelFor="daily-summary"
        hint={t("Uma notificação por dia com prazos, tarefas atrasadas e as de hoje, enquanto o Feito estiver aberto.")}
        control={<button id="daily-summary" type="button" role="switch" aria-checked={enabled}
          aria-label={t("Resumo do dia")} className={`switch${enabled ? " on" : ""}`} onClick={() => void toggle()} />} />
      {enabled && <SettingsRow icon={<IconClock />} label={t("Horário do resumo")} labelFor="daily-summary-hour"
        hint={t("Se o Feito estiver fechado nessa hora, o resumo chega quando ele abrir.")}
        control={<SelectMenu id="daily-summary-hour" label={t("Horário do resumo")} value={String(hour)}
          options={Array.from({ length: 24 }, (_, value) => ({ value: String(value), label: time(value) }))}
          onChange={(value) => setDailySummaryHour(Number(value))} />} />}
    </>
  );
}

const PROJECT_SHORTCUT_NAMES: Record<ProjectShortcutKey, string> = { Meta: "Command", Control: "Control", Alt: "Option" };

/** Tecla dos atalhos de projeto, só neste aparelho. Fora do celular, onde não há teclado. */
function ProjectShortcutSetting() {
  const t = useT();
  const { projectShortcutKey } = useApp();
  const name = (key: ProjectShortcutKey) => {
    const label = projectShortcutLabel(key);
    if (label === "^") return "Ctrl";
    if (label === "Alt+") return "Alt";
    return `${label} ${PROJECT_SHORTCUT_NAMES[key]}`;
  };
  return (
    <SettingsRow icon={<IconKeyboard />} label={t("Atalhos de projetos")} labelFor="project-shortcut-key"
      hint={t("Segure a tecla e aperte de 1 a 9 para abrir um dos primeiros projetos.")}
      control={<SelectMenu id="project-shortcut-key" label={t("Atalhos de projetos")} value={projectShortcutKey}
        options={projectShortcutKeys().map((key) => ({ value: key, label: name(key) }))}
        onChange={setProjectShortcutKey} />} />
  );
}

/** Aparência: tema, texto e o desenho das telas. Tudo fica só neste aparelho. */
export function AppearanceSettings() {
  const t = useT();
  const mobile = useIsMobile();
  const showScrollbars = useShowScrollbars();
  return (
    <>
      <SettingsGroup id="tema" title={t("Tema")}><div className="set-card"><ThemeSettings /></div></SettingsGroup>
      <SettingsGroup id="texto" title={t("Texto")}><div className="set-card"><TextSettings /></div></SettingsGroup>
      <SettingsGroup id="layout" title={t("Layout")}>
        <div className="set-card">
          {!mobile && <ContentWidthSetting />}
          <SettingsRow icon={<IconList />} label={t("Mostrar barras de rolagem")} labelFor="show-scrollbars"
            control={
              <button id="show-scrollbars" type="button" role="switch" aria-checked={showScrollbars}
                className={`switch${showScrollbars ? " on" : ""}`}
                onClick={() => setShowScrollbars(!showScrollbars)} />
            } />
        </div>
      </SettingsGroup>
    </>
  );
}

/** Lista da página Projetos arquivados, aberta pelo menu do nome. */
export function ArchivedProjects() {
  const t = useT();
  const app = useApp();
  const archived = useQuery<{ projects: ProjectSummary[] }>("archived", () => api.projects.list("archived"));
  return (
    <div className="set-card">
      {!archived.data && <div className="set-row"><ReadFallback error={archived.error} loading={archived.loading} onRetry={archived.reload} skeleton={<ListSkeleton kind="detail" rows={2} />} /></div>}
      {archived.data?.projects.length === 0 && <div className="set-row"><span className="hint">{t("Nenhum projeto arquivado. Quando você arquivar um, ele aparece aqui.")}</span></div>}
      {archived.data?.projects.map((project) => (
        <SettingsRow key={project.id} icon={<IconHash />} label={<Link href={`/projects/${project.id}`}>{project.name}</Link>} control={
          <button type="button" className="btn" onClick={() => void app.run(() => api.projects.unarchive(project.id, project.revision), {
            success: t("“{0}” reativado", [project.name]), revalidate: refreshProjects,
          })}>{t("Reativar")}</button>
        } />
      ))}
    </div>
  );
}
