import { Button, Image, Slider } from "@expo/ui/swift-ui";
import { accessibilityLabel, buttonStyle, disabled, foregroundStyle, frame, tint } from "@expo/ui/swift-ui/modifiers";
import { SymbolView } from "expo-symbols";
import { useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { MASCOTS, setAmbience, setAmbienceFace, useAmbience, WALLPAPERS, type AmbienceFace } from "@feito/ui/client/ambience";
import { playTaskSound, type AmbienceReaction } from "@feito/ui/client/ambience-events";
import { MASCOT_NAMES } from "@feito/ui/client/mascot-art";
import { WALLPAPER_NAMES } from "@feito/ui/client/wallpaper-art";
import { useT } from "./i18n";
import { MascotFigure } from "./mascot";
import { NativeHost } from "./native-host";
import { SettingsGroup, SettingsRow, Toggle } from "./settings-rows";
import { fonts, useColors } from "./theme";
import { WallpaperPattern } from "./wallpaper";

function Option({ selected, label, description, wide, onPress, children }: {
  selected: boolean; label: string; description?: string; wide?: boolean; onPress: () => void; children?: ReactNode;
}) {
  const colors = useColors();
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={label}
      accessibilityHint={description} onPress={onPress}
      style={({ pressed }) => [styles.option, wide && styles.wideOption,
        { borderColor: selected ? colors.accent : colors.line, backgroundColor: pressed ? colors.hover : colors.bg }]}>
      <View style={[styles.preview, { backgroundColor: colors.surfaceSunken }]}
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {children}
      </View>
      {selected && <View style={[styles.tick, { backgroundColor: colors.accent }]}>
        <SymbolView name="checkmark" size={10} weight="bold" tintColor={colors.onAccent} />
      </View>}
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      {description && <Text style={[styles.description, { color: colors.text2 }]}>{description}</Text>}
    </Pressable>
  );
}

function FaceOption({ face }: { face: AmbienceFace }) {
  const { face: current } = useAmbience();
  const colors = useColors();
  const t = useT();
  const cozy = face === "cozy";
  return (
    <Option wide selected={current === face} label={cozy ? t("Aconchegante") : t("Clássica")}
      description={cozy ? t("Papel de parede, mascote e saudação.") : t("O Feito de sempre, liso e direto.")}
      onPress={() => setAmbienceFace(face)}>
      {cozy && <>
        <View style={[StyleSheet.absoluteFill, { opacity: 0.24 }]}>
          <WallpaperPattern pattern="folhas" scale={0.65} color={colors.accentText} />
        </View>
        <View style={styles.faceMascot}><MascotFigure species="broto" size={34} /></View>
      </>}
      <Text style={{ fontFamily: cozy ? fonts.title : fonts.semibold, fontSize: 18, color: colors.text }}>{t("Hoje")}</Text>
    </Option>
  );
}

function SoundsControl() {
  const t = useT();
  const colors = useColors();
  const { sounds } = useAmbience();
  const [next, setNext] = useState<AmbienceReaction>("create");
  return (
    <Toggle on={sounds} label={t("Sons suaves")} onChange={(on) => setAmbience({ sounds: on })}
      leadingControl={(
        <Button
          modifiers={[buttonStyle("borderless"), accessibilityLabel(next === "create"
            ? t("Ouvir som de criação") : t("Ouvir som de conclusão"))]}
          onPress={() => {
            playTaskSound(next);
            setNext(next === "create" ? "complete" : "create");
          }}>
          <Image systemName="play.fill" size={15}
            modifiers={[frame({ width: 44, height: 44 }), foregroundStyle(colors.accentText)]} />
        </Button>
      )} />
  );
}

function WallpaperIntensity() {
  const t = useT();
  const colors = useColors();
  const { wallpaper, wallpaperIntensity } = useAmbience();
  const editing = useRef<number | null>(null);
  const label = t("Intensidade");

  return (
    <SettingsRow label={label} hint={t("Mais apagado ou mais presente.")}
      extra={<NativeHost matchContents={{ vertical: true }}>
        <Slider min={0} max={100} step={5} value={wallpaperIntensity}
          modifiers={[accessibilityLabel(label), disabled(wallpaper === "none"), tint(colors.accent)]}
          onEditingChanged={(isEditing) => {
            if (isEditing) {
              editing.current = wallpaperIntensity;
            } else if (editing.current !== null) {
              const value = editing.current;
              editing.current = null;
              setAmbience({ wallpaperIntensity: value });
            }
          }}
          onValueChange={(value) => {
            if (editing.current === null) setAmbience({ wallpaperIntensity: value });
            else editing.current = value;
          }} />
      </NativeHost>} />
  );
}

export function AmbienceSettings() {
  const t = useT();
  const colors = useColors();
  const ambience = useAmbience();
  const noMascot = ambience.mascot === "none";
  const none = t("Nenhum");
  return (
    <>
      <SettingsGroup title={t("Estilo")}>
        <SettingsRow first label={t("Cara do app")}
          hint={t("Cada estilo lembra suas escolhas de fonte, papel de parede, mascote e sons.")}
          extra={<View style={styles.options}><FaceOption face="cozy" /><FaceOption face="classic" /></View>} />
        <SettingsRow label={t("Saudação no Hoje")} hint={t("Cumprimenta pelo nome.")}
          control={<Toggle on={ambience.greeting} label={t("Saudação no Hoje")} onChange={(on) => setAmbience({ greeting: on })} />} />
      </SettingsGroup>
      <SettingsGroup title={t("Papel de parede")}>
        <SettingsRow first label={t("Padrão")}
          hint={t("Aparece atrás das listas. As tarefas ficam sobre o fundo liso, para a leitura não mudar.")}
          extra={<>
            <View style={styles.options}>
              {WALLPAPERS.map((wallpaper) => (
                <Option key={wallpaper} selected={ambience.wallpaper === wallpaper} label={t(WALLPAPER_NAMES[wallpaper])}
                  onPress={() => setAmbience({ wallpaper })}>
                  <WallpaperPattern pattern={wallpaper} scale={0.7} color={colors.accentText} />
                </Option>
              ))}
              <Option selected={ambience.wallpaper === "none"} label={none} onPress={() => setAmbience({ wallpaper: "none" })} />
            </View>
            <Text style={[styles.credit, { color: colors.text2 }]}>
              {t("Tux por Larry Ewing, feito com o GIMP. Os logotipos das linguagens pertencem aos seus donos.")}
            </Text>
          </>} />
        <WallpaperIntensity key={ambience.face} />
      </SettingsGroup>
      <SettingsGroup title={t("Mascote")}>
        <SettingsRow first label={t("Companhia")} hint={t("Passeia pela borda de baixo da janela.")}
          extra={<View style={styles.options}>
            {MASCOTS.map((mascot) => (
              <Option key={mascot} selected={ambience.mascot === mascot} label={MASCOT_NAMES[mascot]}
                onPress={() => setAmbience({ mascot })}>
                <MascotFigure species={mascot} mood={ambience.mascot === mascot ? "look" : "idle"} size={52} />
              </Option>
            ))}
            <Option selected={noMascot} label={none} onPress={() => setAmbience({ mascot: "none" })} />
          </View>} />
        <SettingsRow label={t("Reagir às tarefas")} hint={t("Olha quando você cria uma tarefa e comemora quando conclui.")}
          control={<Toggle disabled={noMascot} on={ambience.mascotReacts} label={t("Reagir às tarefas")}
            onChange={(on) => setAmbience({ mascotReacts: on })} />} />
        <SettingsRow label={t("Aparecer nos projetos")} hint={t("Também passeia nas listas dos projetos.")}
          control={<Toggle disabled={noMascot} on={ambience.mascotInProjects} label={t("Aparecer nos projetos")}
            onChange={(on) => setAmbience({ mascotInProjects: on })} />} />
        <SettingsRow label={t("Dormir à noite")} hint={t("Depois das 22h, tira um cochilo no canto.")}
          control={<Toggle disabled={noMascot} on={ambience.mascotSleeps} label={t("Dormir à noite")}
            onChange={(on) => setAmbience({ mascotSleeps: on })} />} />
        <SettingsRow label={t("Acessórios sazonais")} hint={t("Acessórios aparecem automaticamente nas épocas do ano correspondentes.")}
          control={<Toggle on={ambience.seasonalAccessories} label={t("Acessórios sazonais")}
            onChange={(on) => setAmbience({ seasonalAccessories: on })} />} />
      </SettingsGroup>
      <SettingsGroup title={t("Sons")} footer={t("Estas escolhas ficam só neste aparelho e não são sincronizadas, como o tema.")}>
        <SettingsRow first label={t("Sons suaves")} hint={t("Um toque baixinho ao concluir e ao criar tarefas.")}
          control={<SoundsControl />} />
      </SettingsGroup>
    </>
  );
}

const styles = StyleSheet.create({
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: { flexBasis: "31.5%", borderWidth: 1, borderRadius: 12, padding: 5, gap: 4 },
  wideOption: { flexBasis: "45%", flexGrow: 1 },
  preview: { height: 56, borderRadius: 7, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  faceMascot: { position: "absolute", right: 3, bottom: 0 },
  tick: { position: "absolute", top: 8, right: 8, width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  label: { fontFamily: fonts.semibold, fontSize: 13, paddingHorizontal: 3 },
  description: { fontFamily: fonts.text, fontSize: 12, paddingHorizontal: 3, paddingBottom: 3 },
  credit: { fontFamily: fonts.text, fontSize: 12, lineHeight: 17 },
});
