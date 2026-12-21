import { Picker, Text as SwiftText } from "@expo/ui/swift-ui";
import { pickerStyle, tag, tint } from "@expo/ui/swift-ui/modifiers";
import { getCalendars } from "expo-localization";
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AVATARS, type Avatar, type Locale, type Preferences, type TimeFormat } from "@feito/core/types";
import { starterIdCount } from "@feito/core/product/starter";
import { MASCOTS, WALLPAPERS, type Mascot } from "@feito/ui/client/ambience";
import { api } from "@feito/ui/client/api";
import { DEFAULT_AVATAR, ICON_AVATARS, ICONS } from "@feito/ui/client/avatar-art";
import { greetingName, greetingPeriod, hourIn } from "@feito/ui/client/greeting";
import { languages } from "@feito/ui/client/locale";
import type { MascotMood } from "@feito/ui/client/mascot-motion";
import { MASCOT_NAMES } from "@feito/ui/client/mascot-art";
import { likelyTimeFormat, onboardingMascot } from "@feito/ui/client/onboarding";
import { cacheScope, invalidate, isTaskProjection } from "@feito/ui/client/store";
import { WALLPAPER_NAMES } from "@feito/ui/client/wallpaper-art";
import { useApp } from "../app-context";
import { setAmbience, useAmbience } from "../data/ambience";
import { playPokeSound } from "../data/ambience-events";
import { setDeviceSettings, useDeviceSettings } from "../data/device-settings";
import { FaceOption, SoundsControl, Tile } from "../ui/ambience-settings";
import { Field as Input } from "../ui/field";
import { useT } from "../ui/i18n";
import { useWide } from "../ui/layout";
import { MascotFigure } from "../ui/mascot";
import { NativeHost } from "../ui/native-host";
import { Carousel, Segmented } from "../ui/settings-rows";
import { Text } from "../ui/text";
import { fonts, useColors } from "../ui/theme";
import { WallpaperLayer, WallpaperPattern } from "../ui/wallpaper";
import { AvatarChoice, TimezoneMenu, useSavePreferences, zoneName } from "./settings";

// The first launch, as the web's onboarding: language and region, you, appearance, company (cozy only) and
// done. The language is saved at once so the screen changes language; appearance and company stay on this
// device and apply at once. Time zone, time format, name, nickname and avatar go to the account at the end.

type Step = "idioma" | "voce" | "estilo" | "companhia" | "pronto";
const WALLPAPER_CHOICES = WALLPAPERS.filter((wallpaper) => ["folhas", "estrelas", "xicaras", "nuvens", "patinhas", "livros"].includes(wallpaper));
const PERIODS = { morning: "Bom dia, {0}.", afternoon: "Boa tarde, {0}.", night: "Boa noite, {0}." } as const;
const PLAIN_PERIODS = { morning: "Bom dia.", afternoon: "Boa tarde.", night: "Boa noite." } as const;
const isMascot = (avatar: Avatar): avatar is Mascot => (MASCOTS as readonly string[]).includes(avatar);
/** Reactions the mascot already has, with how long each stays on screen. */
const PET_PLAYS: readonly { mood: MascotMood; ms: number }[] = [
  { mood: "poke", ms: 750 }, { mood: "party", ms: 1900 }, { mood: "shake", ms: 520 },
];

export function Onboarding({ onDone }: { onDone: () => void }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const reduceMotion = useReducedMotion();
  const save = useSavePreferences();
  const ambience = useAmbience();
  const device = useDeviceSettings();
  const prefs = app.me.preferences;
  const cozy = ambience.face === "cozy";

  const [locale, setLocale] = useState<Locale>(prefs.locale ?? "pt-BR");
  const [timezone, setTimezone] = useState(() => getCalendars()[0]?.timeZone || prefs.timezone);
  // Each language suggests again the time format used in it.
  const [chosenFormat, setChosenFormat] = useState<TimeFormat>();
  const timeFormat = chosenFormat ?? likelyTimeFormat(locale);
  const [name, setName] = useState(prefs.displayName ?? "");
  const [nickname, setNickname] = useState(prefs.nickname ?? "");
  const [avatar, setAvatar] = useState<Avatar>(prefs.avatar ?? DEFAULT_AVATAR);
  const [tried, setTried] = useState(false);
  const [finishing, setFinishing] = useState(false);

  const steps: Step[] = ["idioma", "voce", "estilo", ...(cozy ? ["companhia"] as const : []), "pronto"];
  const [current, setCurrent] = useState<Step>(steps[0]!);
  const step = steps.includes(current) ? current : "pronto";
  const index = steps.indexOf(step);
  // The last button has the longest label: on a phone, the sides size to their labels so it is not cut.
  const fitSlots = !wide && step === "pronto";
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }); }, [step]);

  const named = name.trim();
  const called = greetingName({ displayName: named, nickname });
  const blocked = step === "voce" && !named;
  const invalid = blocked && tried;

  const pickLocale = async (next: Locale) => {
    setLocale(next);
    setChosenFormat(undefined);
    await save({ locale: next });
  };
  const pickAvatar = (next: Avatar) => {
    setAvatar(next);
    // In the cozy face, the mascot starts as the avatar when the avatar is a mascot.
    if (cozy && isMascot(next)) setAmbience({ mascot: next });
  };

  const finish = async () => {
    if (finishing) return;
    setFinishing(true);
    const scope = cacheScope();
    const patch: Partial<Preferences> = { locale, timezone, timeFormat, displayName: named, avatar };
    if (nickname.trim() || prefs.nickname) patch.nickname = nickname.trim();
    try {
      if (!await save(patch) || scope !== cacheScope()) return;
      try {
        const { added } = await api.starter({ locale, timezone, ids: Array.from({ length: starterIdCount }, () => crypto.randomUUID()) });
        if (scope !== cacheScope()) return;
        if (added) await invalidate(isTaskProjection);
      } catch {
        if (scope === cacheScope()) app.toast(t("Não foi possível criar as tarefas de exemplo."), { bad: true });
        return;
      }
      if (scope === cacheScope()) onDone();
    } finally {
      setFinishing(false);
    }
  };

  const next = () => {
    if (blocked) { setTried(true); return; }
    setTried(false);
    if (step === "pronto") void finish();
    else setCurrent(steps[index + 1]!);
  };

  const texts: Record<Step, [string, string]> = {
    idioma: [t("Olá! Vamos deixar o Feito com a sua cara."), t("Idioma, fuso e formato de hora já vêm deste aparelho. Dá para mudar tudo depois.")],
    voce: [cozy ? t("Como podemos te chamar?") : t("Seu nome"), t("Aparece na saudação do Hoje e no menu da conta.")],
    estilo: [cozy ? t("Que cara o Feito vai ter?") : t("Aparência"), t("A aconchegante tem papel de parede, mascote e títulos em Literata. A clássica é lisa e direta.")],
    companhia: [t("Escolha a sua companhia"), t("Ele passeia pela borda de baixo da janela e comemora quando você conclui uma tarefa.")],
    pronto: [cozy && called ? t("Tudo pronto, {0}!", [called]) : t("Tudo pronto"), t("Confira as escolhas. Elas ficam nos Ajustes e no Perfil.")],
  };

  // The top of the card follows the choice at once: with "Nenhum" the mascot leaves.
  const topMascot = onboardingMascot(ambience.face, ambience.mascot);
  const stepMood: MascotMood = step === "pronto" ? "party" : (step === "voce" && named) || step === "companhia" ? "look" : "idle";
  const pet = usePetPlay();
  const modes = [
    { value: "system" as const, label: t("Automático") },
    { value: "light" as const, label: t("Claro") },
    { value: "dark" as const, label: t("Escuro") },
  ];
  const modeName = modes.find((mode) => mode.value === device.theme)?.label;
  const period = greetingPeriod(hourIn(timezone));
  const summary: { key: string; value: string; step: Step }[] = [
    { key: t("Idioma"), value: languages.find((language) => language.value === locale)?.label ?? locale, step: "idioma" },
    { key: t("Fuso"), value: zoneName(timezone), step: "idioma" },
    { key: t("Hora"), value: timeFormat === "12h" ? t("12 horas") : t("24 horas"), step: "idioma" },
    { key: t("Nome"), value: named + (nickname.trim() ? ` · ${nickname.trim()}` : ""), step: "voce" },
    { key: t("Aparência"), value: `${cozy ? t("Aconchegante") : t("Clássica")} · ${modeName}`, step: "estilo" },
    ...(cozy ? [{
      key: t("Companhia"),
      value: [ambience.mascot === "none" ? t("Nenhum") : MASCOT_NAMES[ambience.mascot],
        ambience.wallpaper === "none" ? t("Nenhum") : t(WALLPAPER_NAMES[ambience.wallpaper]),
        ...(ambience.sounds ? [t("com sons")] : [])].join(" · "),
      step: "companhia" as const,
    }] : []),
  ];

  return (
    <View style={[styles.screen, { backgroundColor: colors.bg }]}>
      {/* `.onb-screen`: the wallpaper over the whole screen, the brand in the corner and the card in the middle. */}
      {cozy && <View pointerEvents="none" style={StyleSheet.absoluteFill}><WallpaperLayer fade={false} /></View>}
      <Text style={[styles.brand, wide && styles.brandWide, { color: colors.text, top: insets.top + (wide ? 22 : 16) }]}>Feito</Text>
      <KeyboardAvoidingView behavior="padding" style={styles.screen}>
        <View style={[styles.screen, styles.stage, wide && styles.stageWide,
          { paddingTop: insets.top + (topMascot ? 88 : 56), paddingBottom: insets.bottom + (wide ? 56 : 8) }]}>
        <View style={[styles.card, cozy ? styles.cardCozy : styles.cardClassic,
          { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={styles.cardScroll}
          contentContainerStyle={[styles.content, wide && styles.contentWide]}>
            <View style={[styles.head, topMascot && styles.headPet]}>
              {!cozy && <Text style={[styles.stepNo, { color: colors.text2 }]}>{t("Passo {0} de {1}", [index + 1, steps.length])}</Text>}
              <Text style={[styles.title, { color: colors.text, fontFamily: cozy ? fonts.title : fonts.semibold }, cozy && styles.centered, cozy && wide && styles.titleWide]}
                accessibilityRole="header">
                {texts[step][0]}
              </Text>
              <Text style={[styles.lead, { color: colors.text2 }, cozy && styles.centered]}>{texts[step][1]}</Text>
            </View>

            {step === "idioma" && <>
              <Row label={t("Idioma")} hint={t("Vale para a sua conta, em todos os aparelhos.")}>
                <NativeHost matchContents>
                  <Picker selection={locale} modifiers={[pickerStyle("menu"), tint(colors.text2)]}
                    onSelectionChange={(value: Locale) => void pickLocale(value)}>
                    {languages.map((language) => <SwiftText key={language.value} modifiers={[tag(language.value)]}>{language.label}</SwiftText>)}
                  </Picker>
                </NativeHost>
              </Row>
              <Row label={t("Fuso horário")} hint={t("Define o que é “Hoje” e quando uma tarefa fica atrasada.")}>
                <TimezoneMenu value={timezone} onChange={setTimezone} />
              </Row>
              <Field label={t("Formato de hora")}>
                <Segmented<TimeFormat> label={t("Formato de hora")} value={timeFormat}
                  options={[{ value: "24h", label: t("24 horas") }, { value: "12h", label: t("12 horas") }]} onChange={setChosenFormat} />
              </Field>
            </>}

            {step === "voce" && <>
              <Field label={t("Nome")}>
                <Input value={name} onChangeText={setName} maxLength={80} autoFocus textContentType="name" placeholder={t("Seu nome")}
                  accessibilityLabel={t("Nome")} returnKeyType="next" onSubmitEditing={next} />
                {invalid && <Text accessibilityRole="alert" style={[styles.error, { color: colors.late }]}>{t("Diga um nome para continuar.")}</Text>}
              </Field>
              <Field label={`${t("Como prefere ser chamado")} · ${t("opcional")}`}>
                <Input value={nickname} onChangeText={setNickname} maxLength={40} textContentType="nickname"
                  placeholder={named.split(/\s+/)[0] || undefined} accessibilityLabel={t("Como prefere ser chamado")} returnKeyType="done" />
              </Field>
              <Field label={`${t("Avatar")} · ${t("aparece no menu da conta")}`}>
                <View style={[styles.carousel, { borderColor: colors.line }]}>
                  <Carousel label={t("Avatar")}>
                    {[...AVATARS.filter((choice) => !ICON_AVATARS.includes(choice as never)), ...ICON_AVATARS].map((choice) => (
                      <AvatarChoice key={choice} avatar={choice} selected={choice === avatar} onPress={() => pickAvatar(choice)}
                        label={isMascot(choice) ? MASCOT_NAMES[choice] : t(ICONS[choice as keyof typeof ICONS].label)} />
                    ))}
                  </Carousel>
                </View>
              </Field>
            </>}

            {step === "estilo" && <>
              <View style={styles.faces} accessibilityRole="radiogroup" accessibilityLabel={t("Cara do app")}>
                <FaceOption face="cozy" /><FaceOption face="classic" />
              </View>
              <Field label={t("Claro ou escuro")} hint={t("A cor de destaque e os temas ficam nos Ajustes.")}>
                <Segmented label={t("Claro ou escuro")} value={device.theme} options={modes}
                  onChange={(theme) => setDeviceSettings({ theme })} />
              </Field>
            </>}

            {step === "companhia" && <>
              <Field label={t("Mascote")}>
                <View style={[styles.carousel, { borderColor: colors.line }]}>
                  <Carousel label={t("Mascote")} gap={8}>
                    {MASCOTS.map((mascot) => (
                      <Tile key={mascot} round selected={ambience.mascot === mascot} label={MASCOT_NAMES[mascot]}
                        onPress={() => setAmbience({ mascot })}>
                        <View style={styles.petFigure}><MascotFigure species={mascot} mood={ambience.mascot === mascot ? "look" : "idle"} size={56} /></View>
                      </Tile>
                    ))}
                    <Tile round selected={ambience.mascot === "none"} label={t("Nenhum")} onPress={() => setAmbience({ mascot: "none" })} />
                  </Carousel>
                </View>
              </Field>
              <Field label={t("Papel de parede")} hint={t("Há mais padrões e a intensidade nos Ajustes.")}>
                <View style={[styles.carousel, { borderColor: colors.line }]}>
                  <Carousel label={t("Papel de parede")}>
                    {WALLPAPER_CHOICES.map((wallpaper) => (
                      <Tile key={wallpaper} selected={ambience.wallpaper === wallpaper} label={t(WALLPAPER_NAMES[wallpaper])}
                        onPress={() => setAmbience({ wallpaper })}>
                        <WallpaperPattern pattern={wallpaper} scale={0.7} color={colors.accentText} />
                      </Tile>
                    ))}
                  </Carousel>
                </View>
              </Field>
              <Row label={t("Sons suaves")} hint={t("Um toque baixinho ao concluir e ao criar tarefas.")}>
                <SoundsControl />
              </Row>
            </>}

            {step === "pronto" && <>
              <View style={[styles.summary, { borderColor: colors.line }]}>
                {summary.map((row, position) => (
                  <View key={row.key} style={[styles.summaryRow, position > 0 && { borderTopWidth: 1, borderTopColor: colors.line }]}>
                    <Text style={[styles.summaryKey, { color: colors.text2 }]}>{row.key}</Text>
                    <Text style={[styles.summaryValue, { color: colors.text }]} numberOfLines={2}>{row.value}</Text>
                    <Pressable onPress={() => setCurrent(row.step)} disabled={finishing} hitSlop={8} accessibilityRole="button"
                      accessibilityLabel={`${t("Mudar")}: ${row.key}`}>
                      <Text style={[styles.change, { color: colors.accentText }]}>{t("Mudar")}</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
              <View style={[styles.preview, { backgroundColor: colors.surfaceSunken }]} accessibilityLiveRegion="polite">
                <Text style={[styles.previewLabel, { color: colors.text2 }]}>{t("No Hoje")}</Text>
                <Text style={[styles.greet, { color: colors.text, fontFamily: cozy ? fonts.greeting : fonts.text }]}>
                  {called ? t(PERIODS[period], [called]) : t(PLAIN_PERIODS[period])}
                </Text>
              </View>
            </>}
        </ScrollView>

        {/* `.onb-nav`: one line with Back on the left, the dots in the middle and Continue on the right, each button as wide
            as its label. */}
        <View style={[styles.nav, wide && styles.navWide]}>
          <View style={styles.buttons}>
            <View style={[styles.buttonSlot, styles.backSlot, fitSlots && styles.slotFit]}>
              {index > 0 && (
                <Pressable onPress={() => { setTried(false); setCurrent(steps[index - 1]!); }} disabled={finishing} accessibilityRole="button"
                  style={({ pressed }) => [styles.button, !cozy && styles.buttonClassic, pressed && { backgroundColor: colors.hover }]}>
                  <Text style={[styles.buttonText, { color: colors.text }]}>{t("Voltar")}</Text>
                </Pressable>
              )}
            </View>
            {cozy && (
              <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {steps.map((item) => <View key={item} style={[styles.dot, item === step
                  ? { width: 18, backgroundColor: colors.accent } : { backgroundColor: colors.lineStrong }]} />)}
              </View>
            )}
            <View style={[styles.buttonSlot, styles.nextSlot, fitSlots && styles.slotFit]}>
              <Pressable onPress={next} disabled={finishing} accessibilityRole="button" accessibilityState={{ disabled: finishing || blocked, busy: finishing }}
                style={({ pressed }) => [styles.button, !cozy && styles.buttonClassic,
                  { backgroundColor: colors.accent, opacity: blocked ? 0.5 : pressed ? 0.8 : 1 }]}>
                <Text style={[styles.buttonText, { color: colors.onAccent }]} numberOfLines={1}>{step === "pronto" ? t("Abrir o Hoje") : t("Continuar")}</Text>
              </Pressable>
            </View>
          </View>
        </View>
        {/* `.onb-pet`: over the card's top edge and out of the scrolled area, so a hop is never cut. */}
        {topMascot && (
          <View pointerEvents="box-none" style={styles.pet}>
            <Pressable onPress={pet.poke} accessible={false}>
              <MascotFigure key={pet.play?.key} species={topMascot} mood={pet.play?.mood ?? stepMood} size={wide ? 110 : 92}
                animate={!reduceMotion} keepCheering />
            </Pressable>
          </View>
        )}
        </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

/** A labeled field of the card, as `.onb-field`, with the control below the label. */
function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      {children}
      {hint && <Text style={[styles.hint, { color: colors.text2 }]}>{hint}</Text>}
    </View>
  );
}

/** A labeled field whose control sits on the right, as a settings row. */
function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.field}>
      <View style={styles.row}>
        <Text style={[styles.label, styles.rowLabel, { color: colors.text }]}>{label}</Text>
        {children}
      </View>
      {hint && <Text style={[styles.hint, { color: colors.text2 }]}>{hint}</Text>}
    </View>
  );
}

/** A tap on the card's mascot plays one of its reactions, never the same as the last. */
function usePetPlay() {
  const [play, setPlay] = useState<{ mood: MascotMood; key: number }>();
  const last = useRef(-1);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const poke = () => {
    let index = Math.floor(Math.random() * (PET_PLAYS.length - 1));
    if (index >= last.current && last.current >= 0) index += 1;
    last.current = index;
    const chosen = PET_PLAYS[index]!;
    clearTimeout(timer.current);
    setPlay({ mood: chosen.mood, key: Date.now() });
    timer.current = setTimeout(() => setPlay(undefined), chosen.ms);
    playPokeSound();
  };
  return { play, poke };
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  stage: { justifyContent: "center", alignItems: "center", paddingHorizontal: 12 },
  stageWide: { paddingHorizontal: 24 },
  brand: { position: "absolute", left: 18, fontFamily: fonts.semibold, fontSize: 15 },
  brandWide: { left: 28 },
  card: { width: 540, maxWidth: "100%", borderWidth: 1, flexShrink: 1, overflow: "visible",
    shadowColor: "#14140F", shadowOpacity: 0.12, shadowRadius: 24, shadowOffset: { width: 0, height: 12 } },
  cardCozy: { borderRadius: 24 },
  cardClassic: { borderRadius: 14 },
  cardScroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: 18, paddingTop: 24, paddingBottom: 16, gap: 16 },
  contentWide: { paddingHorizontal: 32, paddingTop: 30 },
  pet: { position: "absolute", top: -64, left: 0, right: 0, alignItems: "center" },
  petFigure: { marginBottom: -6 },
  head: { gap: 6 },
  headPet: { paddingTop: 26 },
  centered: { textAlign: "center" },
  stepNo: { fontFamily: fonts.medium, fontSize: 13 },
  title: { fontSize: 24, lineHeight: 29 },
  titleWide: { fontSize: 28, lineHeight: 34 },
  lead: { fontFamily: fonts.text, fontSize: 15, lineHeight: 21 },
  field: { gap: 8 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 36 },
  rowLabel: { flexShrink: 1 },
  label: { fontFamily: fonts.semibold, fontSize: 15 },
  hint: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
  error: { fontFamily: fonts.text, fontSize: 13 },
  carousel: { borderWidth: 1, borderRadius: 14, marginHorizontal: -4 },
  faces: { flexDirection: "row", gap: 10 },
  summary: { borderWidth: 1, borderRadius: 14 },
  summaryRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  summaryKey: { fontFamily: fonts.medium, fontSize: 14, width: 92 },
  summaryValue: { flex: 1, fontFamily: fonts.text, fontSize: 15 },
  change: { fontFamily: fonts.semibold, fontSize: 14 },
  preview: { borderRadius: 14, padding: 14, gap: 4 },
  previewLabel: { fontFamily: fonts.medium, fontSize: 12, textTransform: "uppercase", letterSpacing: 0.5 },
  greet: { fontSize: 20 },
  nav: { paddingHorizontal: 18, paddingTop: 4, paddingBottom: 18 },
  navWide: { paddingHorizontal: 32, paddingBottom: 22 },
  dots: { flexDirection: "row", gap: 6, justifyContent: "center" },
  dot: { width: 6, height: 6, borderRadius: 3 },
  buttons: { flexDirection: "row", alignItems: "center", gap: 8 },
  // Not the `flex` shorthand: with it, Yoga keeps the basis at zero and `slotFit` does nothing.
  buttonSlot: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  backSlot: { alignItems: "flex-start" },
  nextSlot: { alignItems: "flex-end" },
  slotFit: { flexBasis: "auto" },
  button: { height: 44, paddingHorizontal: 22, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  buttonClassic: { borderRadius: 10 },
  buttonText: { fontFamily: fonts.semibold, fontSize: 15 },
});
