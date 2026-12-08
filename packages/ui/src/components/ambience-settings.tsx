"use client";
import { useEffect, useState, type ReactNode } from "react";
import { AVATARS, type Avatar } from "@feito/core/types";
import { MASCOTS, setAmbience, setAmbienceFace, TITLE_FONTS, useAmbience, WALLPAPERS, type Ambience, type AmbienceFace, type TitleFont, type Wallpaper } from "../client/ambience";
import { playTaskSound, type AmbienceReaction } from "../client/ambience-events";
import { FONT_SIZE, setAppearance, useAppearance, fontSize as chosenFontSize } from "../client/appearance";
import { greetingName } from "../client/greeting";
import { useApp } from "./app";
import { AvatarImage, DEFAULT_AVATAR, ICON_AVATARS, MASCOT_NAMES, useAvatarLabel } from "./avatar";
import { TodayGreeting } from "./greeting";
import { IconCheck, IconCheckCircle, IconEdit, IconFocus, IconHash, IconImage, IconList, IconMonitor, IconMoon, IconPlay, IconSofa, IconSun } from "./icons";
import { useT } from "./language";
import { MascotFigure } from "./mascot";
import { SelectMenu } from "./select-menu";
import { SettingsGroup, SettingsRow, useSavePreferences } from "./settings";
import { WallpaperPattern } from "./wallpaper";

// Ajustes › Ambiente, a fonte e o tamanho do texto de Ajustes › Aparência e a página Perfil, como no protótipo "Feito Cozy".
// O ambiente fica só neste aparelho; o perfil (nome, apelido e avatar) vai com a conta.

export const WALLPAPER_NAMES: Record<Wallpaper, string> = {
  folhas: "Folhas", estrelas: "Estrelas", xicaras: "Xícaras", nuvens: "Nuvens", patinhas: "Patinhas", livros: "Livros",
  codigo: "Código", terminal: "Terminal", pinguins: "Pinguins", tux: "Tux", linguagens: "Linguagens", plantas: "Plantas",
};

function Tick() {
  return <span className="opt-tick" aria-hidden="true"><IconCheck /></span>;
}

export function Option({ on, onPick, label, className, children }: { on: boolean; onPick: () => void; label: ReactNode; className?: string; children: ReactNode }) {
  return (
    <button type="button" className={`opt${on ? " on" : ""}${className ? ` ${className}` : ""}`} aria-pressed={on} onClick={onPick}>
      <Tick />{children}{label}
    </button>
  );
}

export function Switch({ id, on, label, disabled, onFlip }: { id: string; on: boolean; label: string; disabled?: boolean; onFlip: () => void }) {
  return <button id={id} type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled}
    className={`switch${on ? " on" : ""}`} onClick={onFlip} />;
}

export function SoftSoundsControl({ id }: { id: string }) {
  const t = useT();
  const { sounds } = useAmbience();
  const [next, setNext] = useState<AmbienceReaction>("create");
  const previewLabel = next === "create" ? t("Ouvir som de criação") : t("Ouvir som de conclusão");
  const preview = () => {
    playTaskSound(next);
    setNext(next === "create" ? "complete" : "create");
  };
  return (
    <span className="soft-sounds-control">
      <button type="button" className="icon-btn" aria-label={previewLabel} data-tooltip={previewLabel} onClick={preview}>
        <IconPlay width={16} height={16} />
      </button>
      <Switch id={id} on={sounds} label={t("Sons suaves")} onFlip={() => setAmbience({ sounds: !sounds })} />
    </span>
  );
}

export function FacePreview({ face }: { face: AmbienceFace }) {
  const t = useT();
  return (
    <span className="opt-thumb face-thumb" aria-hidden="true">
      {face === "cozy" && <span className="face-wall"><WallpaperPattern pattern="folhas" /></span>}
      {face === "cozy" && <span className="face-pet"><MascotFigure species="broto" size={34} /></span>}
      <span className={`face-title${face === "cozy" ? " cozy" : ""}`}>{t("Hoje")}</span>
    </span>
  );
}

/** Tamanho do texto base neste aparelho, em pixels: o slider e o campo mudam o app na hora. */
function FontSizeSetting() {
  const t = useT();
  const current = chosenFontSize(useAppearance());
  // O campo guarda o que está sendo digitado; só um número dentro dos limites muda o app.
  const [draft, setDraft] = useState<string | null>(null);
  const apply = (size: number) => setAppearance({ fontSize: size === FONT_SIZE.default ? undefined : size });
  const type = (text: string) => {
    setDraft(text);
    const size = Number(text);
    if (text.trim() && Number.isInteger(size) && size >= FONT_SIZE.min && size <= FONT_SIZE.max) apply(size);
  };
  const commit = () => {
    const size = Number(draft);
    if (draft !== null && draft.trim() && Number.isFinite(size)) apply(chosenFontSize({ theme: "system", fontSize: size }));
    setDraft(null);
  };
  return (
    <SettingsRow icon={<IconEdit />} label={t("Tamanho do texto")}
      hint={t("Tamanho do texto das listas, em pixels. Títulos e detalhes acompanham na mesma proporção. Vale neste aparelho.")}
      extra={(
        <div className="font-size-control">
          <input type="range" min={FONT_SIZE.min} max={FONT_SIZE.max} step={1} value={current}
            aria-label={t("Tamanho do texto")} aria-valuetext={`${current} px`}
            onChange={(event) => { setDraft(null); apply(Number(event.target.value)); }} />
          <label className="font-size-field">
            <input type="number" inputMode="numeric" min={FONT_SIZE.min} max={FONT_SIZE.max} step={1}
              value={draft ?? String(current)} aria-label={t("Tamanho do texto em pixels")}
              onChange={(event) => type(event.target.value)} onBlur={commit}
              onKeyDown={(event) => { if (event.key === "Enter") commit(); }} />
            <span aria-hidden="true">px</span>
          </label>
          <button type="button" className="btn ghost" disabled={current === FONT_SIZE.default}
            onClick={() => { setDraft(null); apply(FONT_SIZE.default); }}>{t("Restaurar padrão")}</button>
        </div>
      )} />
  );
}

/** Fonte e tamanho do texto, em Aparência. A fonte faz parte do estilo do Ambiente: cada estilo lembra a sua. */
export function TextSettings() {
  const t = useT();
  const { titleFont } = useAmbience();
  const fonts: Record<TitleFont, string> = { cozy: t("Aconchegante"), classic: t("Clássica"), dyslexic: "OpenDyslexic" };
  return (
    <>
      <SettingsRow icon={<IconList />} label={t("Fonte")} labelFor="amb-title-font" hint={t("Aconchegante e Clássica mudam só os títulos. A OpenDyslexic vale para todo o texto.")}
        control={(
          <SelectMenu id="amb-title-font" label={t("Fonte")} value={titleFont}
            options={TITLE_FONTS.map((font) => ({ value: font, label: fonts[font] }))}
            onChange={(next) => setAmbience({ titleFont: next })} />
        )} />
      <FontSizeSetting />
    </>
  );
}

export function AmbienceSettings() {
  const t = useT();
  const ambience = useAmbience();
  const set = (patch: Partial<Ambience>) => setAmbience(patch);
  const noMascot = ambience.mascot === "none";
  return (
    <>
      <SettingsGroup id="estilo" title={t("Estilo")}>
        <div className="set-card">
          <SettingsRow icon={<IconSun />} tone="brand" label={t("Cara do app")}
            hint={t("Cada estilo lembra suas escolhas de fonte, papel de parede, mascote e sons.")}
            extra={(
              <div className="opt-grid two" role="group" aria-label={t("Cara do app")}>
                <Option on={ambience.face === "cozy"} onPick={() => setAmbienceFace("cozy")}
                  label={<><span className="opt-label">{t("Aconchegante")}</span><span className="opt-desc">{t("Papel de parede, mascote e saudação.")}</span></>}>
                  <FacePreview face="cozy" />
                </Option>
                <Option on={ambience.face === "classic"} onPick={() => setAmbienceFace("classic")}
                  label={<><span className="opt-label">{t("Clássica")}</span><span className="opt-desc">{t("O Feito de sempre, liso e direto.")}</span></>}>
                  <FacePreview face="classic" />
                </Option>
              </div>
            )} />
          <SettingsRow icon={<IconMoon />} label={t("Saudação no Hoje")} labelFor="amb-greeting"
            hint={t("Cumprimenta pelo nome e diz quantas tarefas faltam.")}
            control={<Switch id="amb-greeting" on={ambience.greeting} label={t("Saudação no Hoje")} onFlip={() => set({ greeting: !ambience.greeting })} />} />
        </div>
      </SettingsGroup>

      <SettingsGroup id="papel-de-parede" title={t("Papel de parede")}>
        <div className="set-card">
          <SettingsRow icon={<IconImage />} label={t("Padrão")} hint={t("Aparece atrás das listas. As tarefas ficam sobre o fundo liso, para a leitura não mudar.")}
            extra={<>
              <div className="opt-grid wallpapers" role="group" aria-label={t("Papel de parede")}>
                {WALLPAPERS.map((wallpaper) => (
                  <Option key={wallpaper} on={ambience.wallpaper === wallpaper} onPick={() => set({ wallpaper })} className="small"
                    label={<span className="opt-label">{t(WALLPAPER_NAMES[wallpaper])}</span>}>
                    <span className="opt-thumb wall-thumb" aria-hidden="true"><WallpaperPattern pattern={wallpaper} scale={0.7} /></span>
                  </Option>
                ))}
                <Option on={ambience.wallpaper === "none"} onPick={() => set({ wallpaper: "none" })} className="small"
                  label={<span className="opt-label">{t("Nenhum")}</span>}>
                  <span className="opt-thumb" aria-hidden="true" />
                </Option>
              </div>
              <p className="hint opt-credit">{t("Tux por Larry Ewing, feito com o GIMP. Os logotipos das linguagens pertencem aos seus donos.")}</p>
            </>} />
          <SettingsRow icon={<IconSun />} label={t("Intensidade")} labelFor="amb-intensity" hint={t("Mais apagado ou mais presente.")}
            control={<input id="amb-intensity" className="amb-range" type="range" min={0} max={100} step={5} value={ambience.wallpaperIntensity}
              disabled={ambience.wallpaper === "none"} onChange={(event) => set({ wallpaperIntensity: Number(event.currentTarget.value) })} />} />
        </div>
      </SettingsGroup>

      <SettingsGroup id="mascote" title={t("Mascote")}>
        <div className="set-card">
          <SettingsRow icon={<IconFocus />} label={t("Companhia")} hint={t("Passeia pela borda de baixo da janela.")}
            extra={(
              <div className="opt-grid mascots" role="group" aria-label={t("Mascote")}>
                {MASCOTS.map((mascot) => (
                  <Option key={mascot} on={ambience.mascot === mascot} onPick={() => set({ mascot })} className="pet"
                    label={<span className="opt-label">{MASCOT_NAMES[mascot]}</span>}>
                    <span className="opt-pet" aria-hidden="true"><MascotFigure species={mascot} mood={ambience.mascot === mascot ? "look" : "idle"} size={56} /></span>
                  </Option>
                ))}
                <Option on={noMascot} onPick={() => set({ mascot: "none" })} className="pet" label={<span className="opt-label">{t("Nenhum")}</span>}>
                  <span className="opt-pet" aria-hidden="true"><span className="opt-empty" /></span>
                </Option>
              </div>
            )} />
          <SettingsRow icon={<IconCheckCircle />} label={t("Reagir às tarefas")} labelFor="amb-reacts"
            hint={t("Olha quando você cria uma tarefa e comemora quando conclui.")}
            control={<Switch id="amb-reacts" on={ambience.mascotReacts} disabled={noMascot} label={t("Reagir às tarefas")} onFlip={() => set({ mascotReacts: !ambience.mascotReacts })} />} />
          <SettingsRow icon={<IconHash />} label={t("Aparecer nos projetos")} labelFor="amb-projects" hint={t("Também passeia nas listas dos projetos.")}
            control={<Switch id="amb-projects" on={ambience.mascotInProjects} disabled={noMascot} label={t("Aparecer nos projetos")} onFlip={() => set({ mascotInProjects: !ambience.mascotInProjects })} />} />
          <SettingsRow icon={<IconMoon />} label={t("Dormir à noite")} labelFor="amb-sleeps" hint={t("Depois das 22h, tira um cochilo no canto.")}
            control={<Switch id="amb-sleeps" on={ambience.mascotSleeps} disabled={noMascot} label={t("Dormir à noite")} onFlip={() => set({ mascotSleeps: !ambience.mascotSleeps })} />} />
          <SettingsRow icon={<IconSun />} label={t("Acessórios sazonais")} labelFor="amb-seasonal-accessories"
            hint={t("Acessórios aparecem automaticamente nas épocas do ano correspondentes.")}
            control={<Switch id="amb-seasonal-accessories" on={ambience.seasonalAccessories} label={t("Acessórios sazonais")} onFlip={() => set({ seasonalAccessories: !ambience.seasonalAccessories })} />} />
        </div>
      </SettingsGroup>

      <SettingsGroup id="sons" title={t("Sons")} footer={t("Estas escolhas ficam só neste aparelho e não são sincronizadas, como o tema.")}>
        <div className="set-card">
          <SettingsRow icon={<IconFocus />} label={t("Sons suaves")} labelFor="amb-sounds" hint={t("Um toque baixinho ao concluir e ao criar tarefas.")}
            control={<SoftSoundsControl id="amb-sounds" />} />
        </div>
      </SettingsGroup>
    </>
  );
}

/** Campo de texto que salva ao sair dele ou ao apertar Enter. */
function ProfileField({ id, value, maxLength, placeholder, onSave }: {
  id: string; value: string; maxLength: number; placeholder?: string; onSave: (value: string) => Promise<unknown>;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = draft.trim();
    if (next !== value) void onSave(next);
    else if (draft !== value) setDraft(value);
  };
  return (
    <input id={id} className="input profile-input" value={draft} maxLength={maxLength} placeholder={placeholder} autoComplete="off"
      onChange={(event) => setDraft(event.currentTarget.value)} onBlur={commit}
      onKeyDown={(event) => { if (event.key === "Enter") commit(); }} />
  );
}

export function ProfileSettings() {
  const t = useT();
  const app = useApp();
  const save = useSavePreferences();
  const label = useAvatarLabel();
  const { displayName = "", nickname = "", avatar } = app.me.preferences;
  const current = avatar ?? DEFAULT_AVATAR;
  const firstName = greetingName({ displayName });
  const avatarButton = (choice: Avatar) => (
    <button key={choice} type="button" className={`avatar-opt${choice === avatar ? " on" : ""}`} aria-pressed={choice === avatar}
      aria-label={label(choice)} data-tooltip={label(choice)} onClick={() => void save({ avatar: choice })}>
      <AvatarImage avatar={choice} size={64} />
    </button>
  );
  return (
    <>
      <SettingsGroup id="perfil" title={t("Você")}>
        <div className="set-card">
          <div className="set-row profile-preview">
            <AvatarImage avatar={current} size={84} mood="look" />
            <span className="set-text">
              <TodayGreeting />
              <span className="hint">{t("É assim que o Feito vai te cumprimentar.")}</span>
            </span>
          </div>
          <SettingsRow icon={<IconEdit />} label={t("Nome")} labelFor="profile-name"
            control={<ProfileField id="profile-name" value={displayName} maxLength={80} onSave={(value) => save({ displayName: value })} />} />
          <SettingsRow icon={<IconSofa />} label={t("Como prefere ser chamado")} labelFor="profile-nickname" hint={t("Opcional. Sem ele, usamos o primeiro nome.")}
            control={<ProfileField id="profile-nickname" value={nickname} maxLength={40} placeholder={firstName} onSave={(value) => save({ nickname: value })} />} />
          {app.account.kind === "spaces" && app.account.hint && (
            <SettingsRow icon={<IconMonitor />} label={app.account.label}
              control={<span className="set-value profile-workspace-address" title={app.account.hint}>{app.account.hint}</span>} />
          )}
        </div>
      </SettingsGroup>
      <SettingsGroup id="avatar" title={t("Avatar")} footer={t("O perfil vai com a sua conta e aparece em todos os aparelhos.")}>
        <div className="set-card">
          <div className="set-row avatar-pick">
            <p className="avatar-h">{t("Mascotes")}</p>
            <div className="avatar-row" role="group" aria-label={t("Mascotes")}>{AVATARS.filter((choice) => !ICON_AVATARS.includes(choice as never)).map(avatarButton)}</div>
            <p className="avatar-h">{t("Ícones")}</p>
            <div className="avatar-row" role="group" aria-label={t("Ícones")}>{ICON_AVATARS.map(avatarButton)}</div>
          </div>
        </div>
      </SettingsGroup>
    </>
  );
}
