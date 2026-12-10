"use client";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AVATARS, type Avatar, type Locale, type Preferences, type TimeFormat } from "@feito/core/types";
import { playMascotSound } from "../client/ambience-events";
import { MASCOTS, setAmbience, setAmbienceFace, useAmbience, type Mascot, type Wallpaper } from "../client/ambience";
import { setAppearance, useAppearance } from "../client/appearance";
import { greetingName, greetingPeriod, hourIn } from "../client/greeting";
import { DEFAULT_LOCALE, knownLocale, languages } from "../client/locale";
import { likelyTimeFormat, onboardingMascot, setOnboardingShowing } from "../client/onboarding";
import { FacePreview, Option, SoftSoundsControl, WALLPAPER_NAMES } from "./ambience-settings";
import { useApp } from "./app";
import { Collapse, exitingProps, useContentResize, usePresence, useSticky } from "./motion";
import { api } from "../client/api";
import { cacheScope, invalidate, isTaskProjection } from "../client/store";
import { starterIdCount } from "@feito/core/product/starter";
import { AvatarImage, DEFAULT_AVATAR, ICON_AVATARS, MASCOT_NAMES, useAvatarLabel } from "./avatar";
import { IconCheck, IconMonitor, IconMoon, IconSun, Logo } from "./icons";
import { useT } from "./language";
import { LanguagePicker } from "./language-picker";
import { MascotFigure, type MascotMood } from "./mascot";
import { useSavePreferences } from "./settings";
import { TimezonePicker, zoneLabel } from "./timezone-picker";
import { SegmentedControl, useIsMobile, useToast } from "./ui";
import { WallpaperLayer, WallpaperPattern } from "./wallpaper";
import { useRouter } from "../navigation";

// Primeiro acesso, como no protótipo "Feito Cozy": idioma e região, você, aparência, companhia (só na aconchegante) e pronto.
// O idioma é salvo na hora, para a tela já mudar de língua. A aparência e a companhia ficam neste aparelho e valem na hora.
// Fuso, formato de hora, nome, apelido e avatar vão juntos para a conta no fim.
// Num aparelho novo de uma conta que já tem nome, o passo do perfil é omitido.

type Step = "idioma" | "voce" | "estilo" | "companhia" | "pronto";
const WALLPAPER_CHOICES: readonly Wallpaper[] = ["folhas", "estrelas", "xicaras", "nuvens", "patinhas", "livros"];
const PERIODS = { morning: "Bom dia, {0}.", afternoon: "Boa tarde, {0}.", night: "Boa noite, {0}." } as const;
const PLAIN_PERIODS = { morning: "Bom dia.", afternoon: "Boa tarde.", night: "Boa noite." } as const;
const isMascot = (avatar: Avatar): avatar is Mascot => (MASCOTS as readonly string[]).includes(avatar);

function browserZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export default function Onboarding({ askName, onDone }: { askName: boolean; onDone: () => void }) {
  const t = useT();
  const app = useApp();
  const toast = useToast();
  const router = useRouter();
  const save = useSavePreferences();
  const avatarLabel = useAvatarLabel();
  const mobile = useIsMobile();
  const ambience = useAmbience();
  const appearance = useAppearance();
  const prefs = app.me.preferences;
  const cozy = ambience.face === "cozy";

  const [locale, setLocale] = useState<Locale>(() => prefs.locale ?? knownLocale() ?? DEFAULT_LOCALE);
  const [timezone, setTimezone] = useState(() => (askName && browserZone()) || prefs.timezone);
  // Cada seleção de idioma volta a sugerir o formato usado nesse idioma.
  const [chosenFormat, setChosenFormat] = useState<TimeFormat>();
  const timeFormat = chosenFormat ?? likelyTimeFormat(locale);
  const [name, setName] = useState(prefs.displayName ?? "");
  const [nickname, setNickname] = useState(prefs.nickname ?? "");
  const [avatar, setAvatar] = useState<Avatar>(prefs.avatar ?? DEFAULT_AVATAR);
  const [tried, setTried] = useState(false);
  const [finishing, setFinishing] = useState(false);

  // O idioma vem sempre primeiro; o nome, só enquanto a conta não tem um.
  const steps: Step[] = ["idioma", ...(askName ? ["voce"] as const : []), "estilo", ...(cozy ? ["companhia"] as const : []), "pronto"];
  const [current, setCurrent] = useState<Step>(steps[0]);
  const step = steps.includes(current) ? current : "pronto";
  const index = steps.indexOf(step);

  useEffect(() => {
    setOnboardingShowing(true);
    return () => setOnboardingShowing(false);
  }, []);

  const screen = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  // A cada passo, o cartão anima até a altura nova, como o painel da tarefa.
  const body = useRef<HTMLDivElement>(null);
  useContentResize(body, true, step);
  const first = useRef(true);
  useEffect(() => {
    // O foco vai para o título de cada passo, menos na abertura: lá ele fica no primeiro campo.
    if (first.current) first.current = false;
    else {
      title.current?.focus({ preventScroll: true });
      // O passo novo começa do topo, com o título à vista.
      screen.current?.scrollTo({ top: 0 });
    }
  }, [step]);

  const named = name.trim();
  const called = greetingName({ displayName: askName ? named : prefs.displayName, nickname: askName ? nickname : prefs.nickname });
  const blocked = step === "voce" && !named;
  const invalid = blocked && tried;

  const pickLocale = async (next: Locale) => {
    setLocale(next);
    setChosenFormat(undefined);
    await save({ locale: next });
  };
  const pickAvatar = (next: Avatar) => {
    setAvatar(next);
    // Na aconchegante, o mascote começa igual ao avatar, quando o avatar é um mascote.
    if (isMascot(next)) setAmbience({ mascot: next }, "cozy");
  };

  const finish = async (then?: string) => {
    if (finishing) return;
    setFinishing(true);
    const scope = cacheScope();
    const patch: Partial<Preferences> = { locale, timezone, timeFormat };
    if (askName) {
      Object.assign(patch, { displayName: named, avatar });
      if (nickname.trim() || prefs.nickname) patch.nickname = nickname.trim();
    }
    try {
      if (!await save(patch) || scope !== cacheScope()) return;
      try {
        const { added } = await api.starter({ locale, timezone, ids: Array.from({ length: starterIdCount }, () => crypto.randomUUID()) });
        if (scope !== cacheScope()) return;
        if (added) await invalidate(isTaskProjection);
      } catch {
        if (scope === cacheScope()) toast(t("Não foi possível criar as tarefas de exemplo."), { bad: true });
        return;
      }
      if (scope !== cacheScope()) return;
      onDone();
      if (then) router.push(then);
    } finally {
      setFinishing(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (blocked) {
      setTried(true);
      document.getElementById("onb-name")?.focus();
      return;
    }
    setTried(false);
    if (step === "pronto") void finish();
    else setCurrent(steps[index + 1]);
  };

  const texts: Record<Step, [string, string]> = {
    idioma: [t("Olá! Vamos deixar o Feito com a sua cara."), t("Idioma, fuso e formato de hora já vêm deste aparelho. Dá para mudar tudo depois.")],
    voce: [cozy ? t("Como podemos te chamar?") : t("Seu nome"), t("Aparece na saudação do Hoje e no menu da conta.")],
    estilo: [cozy ? t("Que cara o Feito vai ter?") : t("Aparência"), t("A aconchegante tem papel de parede, mascote e títulos em Fraunces. A clássica é lisa e direta.")],
    companhia: [t("Escolha a sua companhia"), t("Ele passeia pela borda de baixo da janela e comemora quando você conclui uma tarefa.")],
    pronto: [cozy && called ? t("Tudo pronto, {0}!", [called]) : t("Tudo pronto"), t("Confira as escolhas. Elas ficam nos Ajustes e no Perfil.")],
  };

  // O alto do cartão segue a escolha na hora: com "Nenhum" o mascote sai e o título sobe para o lugar dele.
  const topMascot = onboardingMascot(ambience.face, ambience.mascot);
  const petPresence = usePresence(topMascot !== null, { appear: false });
  const mascotOnTop = useSticky(topMascot ?? "broto", topMascot !== null);
  const stepMood: MascotMood = step === "pronto" ? "party" : (step === "voce" && named) || step === "companhia" ? "look" : "idle";
  const pet = usePetPlay();
  const mood = pet.play?.mood ?? stepMood;
  const modes = [
    { id: "system", label: t("Automático"), icon: <IconMonitor /> },
    { id: "light", label: t("Claro"), icon: <IconSun /> },
    { id: "dark", label: t("Escuro"), icon: <IconMoon /> },
  ] as const;
  const modeName = modes.find((mode) => mode.id === appearance.theme)?.label;
  const period = greetingPeriod(hourIn(timezone));
  const summary: { key: string; value: string; step: Step }[] = [
    { key: t("Idioma"), value: languages.find((language) => language.value === locale)?.label ?? locale, step: "idioma" },
    { key: t("Fuso"), value: zoneLabel(timezone), step: "idioma" },
    { key: t("Hora"), value: timeFormat === "12h" ? t("12 horas") : t("24 horas"), step: "idioma" },
    ...(askName ? [{ key: t("Nome"), value: named + (nickname.trim() ? ` · ${nickname.trim()}` : ""), step: "voce" as const }] : []),
    { key: t("Aparência"), value: `${cozy ? t("Aconchegante") : t("Clássica")} · ${modeName}`, step: "estilo" },
    ...(cozy ? [{
      key: t("Companhia"),
      value: [ambience.mascot === "none" ? t("Nenhum") : MASCOT_NAMES[ambience.mascot],
        ambience.wallpaper === "none" ? t("Nenhum") : t(WALLPAPER_NAMES[ambience.wallpaper]),
        ...(ambience.sounds ? [t("com sons")] : [])].join(" · "),
      step: "companhia" as const,
    }] : []),
  ];

  const field = (id: string, label: string, control: ReactNode, hint?: string) => (
    <div className="onb-field">
      <label htmlFor={id}>{label}</label>
      {control}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );

  return (
    <main id="conteudo" ref={screen} className={`onb-screen${cozy ? "" : " sober"}`}>
      {cozy && ambience.wallpaper !== "none" && <WallpaperLayer pattern={ambience.wallpaper} intensity={ambience.wallpaperIntensity} />}
      <div className="onb-brand"><Logo size={22} />Feito</div>
      <form className={`onb-card${cozy && !topMascot ? " no-pet" : ""}`} onSubmit={submit} noValidate aria-labelledby="onb-h">
        {cozy && petPresence.mounted && (
          <span className="onb-pet" data-state={petPresence.state} aria-hidden="true" {...exitingProps(petPresence.state)}>
            <button type="button" className="onb-pet-btn" tabIndex={-1} onClick={pet.poke}>
              <MascotFigure key={pet.play?.key} species={mascotOnTop} mood={mood} size={mobile ? 92 : 110} />
            </button>
          </span>
        )}
        <div ref={body} className="onb-body">
        <div key={step} className="onb-step">
          <div className="onb-h">
            {!cozy && <span className="onb-stepno">{t("Passo {0} de {1}", [index + 1, steps.length])}</span>}
            <h1 id="onb-h" ref={title} tabIndex={-1}>{texts[step][0]}</h1>
            <p>{texts[step][1]}</p>
          </div>

          {step === "idioma" && <>
            <div className="onb-field">
              <label htmlFor="onb-locale">{t("Idioma")}</label>
              <LanguagePicker id="onb-locale" value={locale} onChange={pickLocale} onReselect={() => setChosenFormat(undefined)} fill />
              <span className="hint">{t("Vale para a sua conta, em todos os aparelhos.")}</span>
            </div>
            {field("onb-tz", t("Fuso horário"), <TimezonePicker id="onb-tz" value={timezone} onChange={setTimezone} fill />,
              t("Define o que é “Hoje” e quando uma tarefa fica atrasada."))}
            <div className="onb-field">
              <span className="onb-label" id="onb-time">{t("Formato de hora")}</span>
              <SegmentedControl count={2} activeIndex={timeFormat === "24h" ? 0 : 1} className="compact onb-seg" role="group" aria-labelledby="onb-time">
                {(["24h", "12h"] as const).map((format) => (
                  <button key={format} type="button" className={`seg-o${timeFormat === format ? " on" : ""}`} aria-pressed={timeFormat === format}
                    onClick={() => setChosenFormat(format)}>
                    {format === "24h" ? t("24 horas") : t("12 horas")}
                  </button>
                ))}
              </SegmentedControl>
            </div>
          </>}

          {step === "voce" && <>
            <div className="onb-field">
              <label htmlFor="onb-name">{t("Nome")}</label>
              <input id="onb-name" className={`input${invalid ? " err" : ""}`} value={name} maxLength={80} autoComplete="name" autoFocus
                placeholder={t("Seu nome")} aria-invalid={invalid} aria-describedby={invalid ? "onb-name-err" : undefined}
                onChange={(event) => setName(event.currentTarget.value)} />
              {invalid && <span className="field-error" id="onb-name-err" role="alert">{t("Diga um nome para continuar.")}</span>}
            </div>
            <div className="onb-field">
              <label htmlFor="onb-nick">{t("Como prefere ser chamado")} <span className="onb-opt">· {t("opcional")}</span></label>
              <input id="onb-nick" className="input" value={nickname} maxLength={40} autoComplete="nickname"
                placeholder={named.split(/\s+/)[0] || undefined} onChange={(event) => setNickname(event.currentTarget.value)} />
            </div>
            <div className="onb-field">
              <span className="onb-label" id="onb-av">{t("Avatar")} <span className="onb-opt">· {t("aparece no menu da conta")}</span></span>
              <div className="onb-avatars" role="radiogroup" aria-labelledby="onb-av">
                {[...AVATARS.filter((choice) => !ICON_AVATARS.includes(choice as never)), ...ICON_AVATARS].map((choice) => (
                  <button key={choice} type="button" role="radio" aria-checked={choice === avatar} aria-label={avatarLabel(choice)}
                    data-tooltip={avatarLabel(choice)} className={`avatar-opt${choice === avatar ? " on" : ""}`} onClick={() => pickAvatar(choice)}>
                    <AvatarImage avatar={choice} size={48} />
                  </button>
                ))}
              </div>
            </div>
          </>}

          {step === "estilo" && <>
            <div className="opt-grid two" role="group" aria-label={t("Cara do app")}>
              <Option on={cozy} onPick={() => setAmbienceFace("cozy")}
                label={<><span className="opt-label">{t("Aconchegante")}</span><span className="opt-desc">{t("Papel de parede, mascote, saudação e Fraunces nos títulos.")}</span></>}>
                <FacePreview face="cozy" />
              </Option>
              <Option on={!cozy} onPick={() => setAmbienceFace("classic")}
                label={<><span className="opt-label">{t("Clássica")}</span><span className="opt-desc">{t("Fundo liso, sem mascote e Inter Tight nos títulos.")}</span></>}>
                <FacePreview face="classic" />
              </Option>
            </div>
            <div className="onb-field">
              <span className="onb-label" id="onb-mode">{t("Claro ou escuro")}</span>
              <SegmentedControl count={modes.length} activeIndex={modes.findIndex(({ id }) => id === appearance.theme)}
                className="compact onb-seg" role="group" aria-labelledby="onb-mode">
                {modes.map((mode) => (
                  <button key={mode.id} type="button" className={`seg-o${appearance.theme === mode.id ? " on" : ""}`}
                    aria-pressed={appearance.theme === mode.id} onClick={() => setAppearance({ theme: mode.id })}>
                    {mode.icon}{mode.label}
                  </button>
                ))}
              </SegmentedControl>
              <span className="hint">{t("A cor de destaque e os temas ficam nos Ajustes.")}</span>
            </div>
          </>}

          {step === "companhia" && <>
            <div className="onb-field">
              <span className="onb-label" id="onb-pet">{t("Mascote")}</span>
              <div className="opt-grid onb-pets" role="group" aria-labelledby="onb-pet">
                {MASCOTS.map((mascot) => (
                  <Option key={mascot} on={ambience.mascot === mascot} onPick={() => setAmbience({ mascot })} className="pet"
                    label={<span className="opt-label">{MASCOT_NAMES[mascot]}</span>}>
                    <span className="opt-pet" aria-hidden="true"><MascotFigure species={mascot} mood={ambience.mascot === mascot ? "look" : "idle"} size={56} /></span>
                  </Option>
                ))}
                <Option on={ambience.mascot === "none"} onPick={() => setAmbience({ mascot: "none" })} className="pet pet-none"
                  label={<span className="opt-label">{t("Nenhum")}</span>}>
                  <span className="opt-pet" aria-hidden="true"><span className="opt-empty" /></span>
                </Option>
              </div>
            </div>
            <div className="onb-field">
              <span className="onb-label" id="onb-wall">{t("Papel de parede")}</span>
              <div className="opt-grid onb-walls" role="group" aria-labelledby="onb-wall">
                {WALLPAPER_CHOICES.map((wallpaper) => (
                  <button key={wallpaper} type="button" className={`opt small${ambience.wallpaper === wallpaper ? " on" : ""}`}
                    aria-pressed={ambience.wallpaper === wallpaper} aria-label={t(WALLPAPER_NAMES[wallpaper])} data-tooltip={t(WALLPAPER_NAMES[wallpaper])}
                    onClick={() => setAmbience({ wallpaper })}>
                    <span className="opt-tick" aria-hidden="true"><IconCheck /></span>
                    <span className="opt-thumb wall-thumb" aria-hidden="true"><WallpaperPattern pattern={wallpaper} scale={0.7} /></span>
                  </button>
                ))}
              </div>
              <span className="hint">{t("Há mais padrões e a intensidade nos Ajustes.")}</span>
            </div>
            <div className="onb-switch">
              <span className="set-text">
                <label className="set-label" htmlFor="onb-sounds">{t("Sons suaves")}</label>
                <span className="hint">{t("Um toque baixinho ao concluir e ao criar tarefas.")}</span>
              </span>
              <SoftSoundsControl id="onb-sounds" />
            </div>
          </>}

          {step === "pronto" && <>
            <div className="onb-sum">
              {summary.map((row) => (
                <div key={row.key} className="onb-sum-row">
                  <span className="onb-sum-k">{row.key}</span>
                  <span className="onb-sum-v">{row.value}</span>
                  <button type="button" className="onb-link" disabled={finishing} aria-label={`${t("Mudar")}: ${row.key}`} onClick={() => setCurrent(row.step)}>{t("Mudar")}</button>
                </div>
              ))}
            </div>
            <div className="onb-preview" aria-live="polite">
              <small>{t("No Hoje")}</small>
              <p className="greet">{called ? t(PERIODS[period], [called]) : t(PLAIN_PERIODS[period])}</p>
            </div>
          </>}
        </div>
        </div>

        {/* Voltar, pontos e Continuar ficam nas mesmas colunas em todos os passos e descem junto com a borda do cartão. */}
        <div className="onb-actions">
        <div className="onb-nav">
          {index > 0 && <button type="button" className="btn ghost onb-big onb-back" disabled={finishing} onClick={() => { setTried(false); setCurrent(steps[index - 1]); }}>{t("Voltar")}</button>}
          {cozy && <div className="onb-dots" aria-hidden="true">{steps.map((item) => <i key={item} className={item === step ? "on" : undefined} />)}</div>}
          <button type="submit" disabled={finishing} className={`btn primary onb-big onb-next${blocked ? " is-off" : ""}`}>
            {step === "pronto" ? t("Abrir o Hoje") : t("Continuar")}
          </button>
        </div>
        <Collapse open={step === "pronto" && askName} className="onb-foot-wrap">
          <p className="onb-foot">{t("Vindo de outro app?")} <button type="button" className="onb-link" disabled={finishing} onClick={() => void finish(`${app.account.href}#dados`)}>{t("Importar tarefas")}</button></p>
        </Collapse>
        </div>
      </form>
    </main>
  );
}

// Reações que o mascote já tem, com quanto tempo cada uma fica na tela.
const PET_PLAYS: readonly { mood: MascotMood; ms: number }[] = [
  { mood: "poke", ms: 750 }, { mood: "party", ms: 1900 }, { mood: "shake", ms: 520 },
];

/** O mascote do cartão: um clique toca uma das reações, sem repetir a anterior. */
function usePetPlay() {
  const [play, setPlay] = useState<{ mood: MascotMood; key: number }>();
  const last = useRef(-1);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const poke = () => {
    let index = Math.floor(Math.random() * (PET_PLAYS.length - 1));
    if (index >= last.current && last.current >= 0) index += 1;
    last.current = index;
    const chosen = PET_PLAYS[index];
    clearTimeout(timer.current);
    setPlay({ mood: chosen.mood, key: Date.now() });
    timer.current = setTimeout(() => setPlay(undefined), chosen.ms);
    playMascotSound("poke");
  };

  return { play, poke };
}
