import { Button, HStack, Image, Slider } from "@expo/ui/swift-ui";
import {
  accessibilityLabel, background, buttonStyle, disabled, foregroundStyle, frame, padding, shapes, tint,
} from "@expo/ui/swift-ui/modifiers";
import { useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "./text";
import { MASCOTS, WALLPAPERS, type AmbienceFace } from "@feito/ui/client/ambience";
import type { AmbienceReaction } from "@feito/ui/client/ambience-events";
import { MASCOT_NAMES } from "@feito/ui/client/mascot-art";
import { WALLPAPER_NAMES } from "@feito/ui/client/wallpaper-art";
import { setAmbience, setAmbienceFace, useAmbience } from "../data/ambience";
import { playTaskSound } from "../data/ambience-events";
import { useT } from "./i18n";
import { MascotFigure } from "./mascot";
import { NativeHost } from "./native-host";
import { Carousel, SettingsGroup, SettingsRow, Toggle } from "./settings-rows";
import { fonts, useColors } from "./theme";
import { WallpaperPattern } from "./wallpaper";

/** One face of the app, as a card with its look in miniature. */
export function FaceOption({ face }: { face: AmbienceFace }) {
  const { face: current } = useAmbience();
  const colors = useColors();
  const t = useT();
  const cozy = face === "cozy";
  const selected = current === face;
  const label = cozy ? t("Aconchegante") : t("Clássica");
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={label}
      onPress={() => setAmbienceFace(face)}
      style={({ pressed }) => [styles.face, { borderColor: selected ? colors.accent : colors.line, borderWidth: selected ? 2 : 1,
        padding: selected ? 5 : 6, backgroundColor: pressed ? colors.hover : colors.bg }]}>
      <View style={[styles.facePreview, { backgroundColor: colors.surfaceSunken }]}
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {cozy && <>
          <View style={[StyleSheet.absoluteFill, { opacity: 0.24 }]}>
            <WallpaperPattern pattern="folhas" scale={0.65} color={colors.accentText} />
          </View>
          <View style={styles.faceMascot}><MascotFigure species="broto" size={34} /></View>
        </>}
        <Text style={{ fontFamily: cozy ? fonts.title : fonts.semibold, fontSize: 18, color: colors.text }}>{t("Hoje")}</Text>
      </View>
      <Text style={[styles.faceLabel, { color: colors.text }]}>{label}</Text>
    </Pressable>
  );
}

/** A choice in a carousel: its picture, framed in the accent when chosen, and its name below. */
export function Tile({ selected, label, round, onPress, children }: {
  selected: boolean; label: string; round?: boolean; onPress: () => void; children?: ReactNode;
}) {
  const colors = useColors();
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={label} onPress={onPress}
      style={round ? styles.pet : styles.wallpaper}>
      <View style={[round ? styles.petArt : styles.wallpaperArt, { backgroundColor: colors.surfaceSunken,
        borderColor: selected ? colors.accent : round ? "transparent" : colors.line, borderWidth: selected || !round ? (selected ? 2 : 1) : 2 }]}
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {children}
      </View>
      <Text style={[round ? styles.petLabel : styles.wallpaperLabel, { color: colors.text }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function SoundsControl() {
  const t = useT();
  const colors = useColors();
  const { sounds } = useAmbience();
  const [next, setNext] = useState<AmbienceReaction>("create");
  return (
    <Toggle on={sounds} label={t("Sons suaves")} onChange={(on) => setAmbience({ sounds: on })}
      leadingControl={(
        <Button
          modifiers={[buttonStyle("plain"), accessibilityLabel(next === "create"
            ? t("Ouvir som de criação") : t("Ouvir som de conclusão"))]}
          onPress={() => {
            playTaskSound(next);
            setNext(next === "create" ? "complete" : "create");
          }}>
          <Image systemName="play.fill" size={12} modifiers={[frame({ width: 34, height: 34 }),
            background(colors.accentSoft, shapes.circle()), foregroundStyle(colors.accentText), padding({ trailing: 6 })]} />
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
    <View style={[styles.intensity, { borderTopColor: colors.line }]}>
      <View style={styles.intensityHead}>
        <Text style={[styles.rowLabel, { color: colors.text }]}>{label}</Text>
        <Text style={[styles.value, { color: colors.text2 }]}>{wallpaper === "none" ? "—" : `${wallpaperIntensity}%`}</Text>
      </View>
      <NativeHost matchContents={{ vertical: true }}>
        <HStack spacing={12}>
          <Image systemName="sun.min" size={15} modifiers={[foregroundStyle(colors.text2)]} />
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
          <Image systemName="sun.max" size={19} modifiers={[foregroundStyle(colors.text2)]} />
        </HStack>
      </NativeHost>
    </View>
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
      <SettingsGroup title={t("Cara do app")} footer={t("Cada cara lembra suas escolhas de fonte, papel de parede, mascote e sons.")}>
        <View style={styles.faces} accessibilityRole="radiogroup" accessibilityLabel={t("Cara do app")}>
          <FaceOption face="cozy" /><FaceOption face="classic" />
        </View>
        <SettingsRow label={t("Saudação no Hoje")} hint={t("Cumprimenta pelo nome.")}
          control={<Toggle on={ambience.greeting} label={t("Saudação no Hoje")} onChange={(on) => setAmbience({ greeting: on })} />} />
      </SettingsGroup>
      <SettingsGroup title={t("Papel de parede")} footer={`${t("As tarefas ficam sobre o fundo liso, para a leitura não mudar.")} ${
        t("Tux por Larry Ewing, feito com o GIMP. Os logotipos das linguagens pertencem aos seus donos.")}`}>
        <Carousel label={t("Papel de parede")}>
          {WALLPAPERS.map((wallpaper) => (
            <Tile key={wallpaper} selected={ambience.wallpaper === wallpaper} label={t(WALLPAPER_NAMES[wallpaper])}
              onPress={() => setAmbience({ wallpaper })}>
              <WallpaperPattern pattern={wallpaper} scale={0.7} color={colors.accentText} />
            </Tile>
          ))}
          <Tile selected={ambience.wallpaper === "none"} label={none} onPress={() => setAmbience({ wallpaper: "none" })} />
        </Carousel>
        <WallpaperIntensity key={ambience.face} />
      </SettingsGroup>
      <SettingsGroup title={t("Mascote")} footer={t("Passeia pela borda de baixo da tela.")}>
        <Carousel label={t("Mascote")} gap={8}>
          {MASCOTS.map((mascot) => (
            <Tile key={mascot} round selected={ambience.mascot === mascot} label={MASCOT_NAMES[mascot]}
              onPress={() => setAmbience({ mascot })}>
              <View style={styles.petFigure}><MascotFigure species={mascot} mood={ambience.mascot === mascot ? "look" : "idle"} size={56} /></View>
            </Tile>
          ))}
          <Tile round selected={noMascot} label={none} onPress={() => setAmbience({ mascot: "none" })} />
        </Carousel>
        <SettingsRow label={t("Reagir às tarefas")} hint={t("Olha ao criar, comemora ao concluir.")}
          control={<Toggle disabled={noMascot} on={ambience.mascotReacts} label={t("Reagir às tarefas")}
            onChange={(on) => setAmbience({ mascotReacts: on })} />} />
        <SettingsRow label={t("Aparecer nos projetos")}
          control={<Toggle disabled={noMascot} on={ambience.mascotInProjects} label={t("Aparecer nos projetos")}
            onChange={(on) => setAmbience({ mascotInProjects: on })} />} />
        <SettingsRow label={t("Dormir à noite")} hint={t("Depois das 22h.")}
          control={<Toggle disabled={noMascot} on={ambience.mascotSleeps} label={t("Dormir à noite")}
            onChange={(on) => setAmbience({ mascotSleeps: on })} />} />
        <SettingsRow label={t("Acessórios sazonais")}
          control={<Toggle disabled={noMascot} on={ambience.seasonalAccessories} label={t("Acessórios sazonais")}
            onChange={(on) => setAmbience({ seasonalAccessories: on })} />} />
      </SettingsGroup>
      <SettingsGroup title={t("Sons")} footer={t("Estas escolhas ficam só neste iPhone.")}>
        <SettingsRow first label={t("Sons suaves")} hint={t("Ao concluir e ao criar tarefas.")}
          control={<SoundsControl />} />
      </SettingsGroup>
    </>
  );
}

const styles = StyleSheet.create({
  faces: { flexDirection: "row", gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  face: { flex: 1, borderRadius: 12, gap: 6 },
  facePreview: { height: 56, borderRadius: 8, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  faceMascot: { position: "absolute", right: 3, bottom: 0 },
  faceLabel: { fontFamily: fonts.semibold, fontSize: 14, paddingHorizontal: 4 },
  wallpaper: { width: 104, gap: 5 },
  wallpaperArt: { width: 104, height: 64, borderRadius: 10, overflow: "hidden" },
  wallpaperLabel: { fontFamily: fonts.medium, fontSize: 13 },
  pet: { width: 66, alignItems: "center", gap: 4 },
  petArt: { width: 60, height: 60, borderRadius: 30, overflow: "hidden", alignItems: "center", justifyContent: "flex-end" },
  petFigure: { marginBottom: -6 },
  petLabel: { fontFamily: fonts.medium, fontSize: 12 },
  intensity: { borderTopWidth: 1, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14, gap: 10 },
  intensityHead: { flexDirection: "row", justifyContent: "space-between" },
  rowLabel: { fontFamily: fonts.semibold, fontSize: 15 },
  value: { fontFamily: fonts.text, fontSize: 15 },
});
