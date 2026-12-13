import { Button, HStack, Image, Menu, Picker, Text as SwiftText } from "@expo/ui/swift-ui";
import { pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { getCalendars } from "expo-localization";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Linking, StyleSheet, Switch, Text, TextInput, useColorScheme, View } from "react-native";
import type { Locale, Me, Preferences, TimeFormat } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { greetingName } from "@feito/ui/client/greeting";
import { languages, loadLocale } from "@feito/ui/client/locale";
import { setQueryData } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { setDeviceSettings, useDeviceSettings, type DeviceSettings } from "../data/device-settings";
import { workspace } from "../data/workspace";
import { useStack, type SettingsSection } from "../navigation";
import zones from "../platform/time-zones.json";
import { useT } from "../ui/i18n";
import { NativeHost } from "../ui/native-host";
import { Page } from "../ui/page";
import { SettingsGroup, SettingsLinkRow, SettingsRow } from "../ui/settings-rows";
import { fonts, useColors } from "../ui/theme";
import { version } from "../../package.json";
import { refreshProjects } from "./project";

const SUPPORT_URL = "https://buymeacoffee.com/daniloalm";

/** Saves account preferences and puts the saved values in the cache, as `useSavePreferences` on the web. */
function useSavePreferences() {
  const app = useApp();
  const t = useT();
  return async (patch: Partial<Preferences>) => {
    const saved = await app.run(async () => {
      if (patch.locale) await loadLocale(patch.locale);
      return api.preferences(patch);
    }, {
      success: patch.timezone ? t("Fuso horário atualizado") : undefined,
      revalidate: patch.timezone ? (key) => key === "me" || refreshProjects(key) : undefined,
    });
    if (saved) {
      const changed = Object.fromEntries(Object.keys(patch).map((key) => [key, saved[key as keyof Preferences]]));
      setQueryData<Me>("me", (me) => me && { ...me, preferences: { ...me.preferences, ...changed } });
    }
  };
}

/**
 * Ajustes as the web shows them on a phone: a list of sections, each opening its own page of cards.
 * Only what works on this app is here; the theme and the greeting stay on this device.
 */
export function SettingsScreen({ route }: { route: { params?: { section?: SettingsSection } } }) {
  const section = route.params?.section;
  return (
    <Page>
      <View style={styles.page}>
        {section === "geral" ? <GeneralSettings />
          : section === "aparencia" ? <AppearanceSettings />
          : section === "ambiente" ? <AmbienceSettings />
          : section === "perfil" ? <ProfileSettings />
          : <SettingsIndex />}
      </View>
    </Page>
  );
}

function SettingsIndex() {
  const t = useT();
  const app = useApp();
  const stack = useStack();
  const colors = useColors();
  const { theme, greeting } = useDeviceSettings();
  const locale = app.me.preferences.locale ?? "pt-BR";
  const open = (section: SettingsSection) => stack.push("Settings", { section });
  const name = app.me.preferences.nickname || app.me.preferences.displayName;
  return (
    <>
      <SettingsGroup title={t("Preferências")}>
        <SettingsLinkRow first icon="person.crop.circle" label={t("Você")} value={name || undefined} onPress={() => open("perfil")} />
        <SettingsLinkRow icon="slider.horizontal.3" label={t("Geral")} value={languages.find((item) => item.value === locale)?.label}
          onPress={() => open("geral")} />
        <SettingsLinkRow icon="sun.max" label={t("Aparência")}
          value={theme === "system" ? t("Seguir o sistema") : theme === "light" ? t("Claro") : t("Escuro")} onPress={() => open("aparencia")} />
        <SettingsLinkRow icon="sofa" label={t("Ambiente")} value={greeting ? t("Saudação no Hoje") : undefined} onPress={() => open("ambiente")} />
      </SettingsGroup>
      <SettingsGroup>
        <SettingsLinkRow first external icon="cup.and.saucer" tone="brand" label={t("Apoie o Feito")} onPress={() => void Linking.openURL(SUPPORT_URL)} />
      </SettingsGroup>
      <Text style={[styles.version, { color: colors.text2 }]}>Feito · {t("Versão")} {version}</Text>
    </>
  );
}

/** Geral: idioma, data e hora, and where the tasks are kept. */
function GeneralSettings() {
  const t = useT();
  const app = useApp();
  const save = useSavePreferences();
  const status = useSyncExternalStore(workspace.subscribe, workspace.getStatus);
  const preferences = app.me.preferences;
  const deviceZone = getCalendars()[0]?.timeZone;
  const regions = [...new Set((zones as string[]).map((zone) => zone.split("/")[0]))];
  const space = status.space;
  return (
    <>
      <SettingsGroup title={t("Idioma")}>
        <SettingsRow first icon="globe" label={t("Idioma")} hint={t("Idioma da interface neste espaço.")} control={(
          <NativeHost matchContents>
            <Picker selection={preferences.locale ?? "pt-BR"} modifiers={[pickerStyle("menu")]}
              onSelectionChange={(locale: Locale) => void save({ locale })}>
              {languages.map((language) => <SwiftText key={language.value} modifiers={[tag(language.value)]}>{language.label}</SwiftText>)}
            </Picker>
          </NativeHost>
        )} />
      </SettingsGroup>
      <SettingsGroup title={t("Data e hora")}>
        <SettingsRow first icon="globe.americas" label={t("Fuso horário do perfil")} hint={t("Define o que é “Hoje” e quando uma tarefa fica atrasada.")}
          control={(
            <NativeHost matchContents>
              <Menu label={(
                <HStack spacing={4}>
                  <SwiftText>{preferences.timezone.split("/").pop()!.replace(/_/g, " ")}</SwiftText>
                  <Image systemName="chevron.up.chevron.down" size={12} />
                </HStack>
              )}>
                {deviceZone && deviceZone !== preferences.timezone && (
                  <Button label={deviceZone} systemImage="location"
                    onPress={() => void save({ timezone: deviceZone })} />
                )}
                {regions.map((region) => (
                  <Menu key={region} label={region}>
                    <Picker selection={preferences.timezone} onSelectionChange={(timezone: string) => void save({ timezone })}>
                      {(zones as string[]).filter((zone) => zone.split("/")[0] === region).map((zone) => (
                        <SwiftText key={zone} modifiers={[tag(zone)]}>{zone.slice(region.length + 1).replace(/_/g, " ") || zone}</SwiftText>
                      ))}
                    </Picker>
                  </Menu>
                ))}
              </Menu>
            </NativeHost>
          )} />
        <SettingsRow icon="clock" label={t("Formato de hora")} control={(
          <NativeHost matchContents>
            <Picker selection={preferences.timeFormat ?? "24h"} modifiers={[pickerStyle("menu")]}
              onSelectionChange={(timeFormat: TimeFormat) => void save({ timeFormat })}>
              <SwiftText modifiers={[tag("24h")]}>{`${t("24 horas")} (14:30)`}</SwiftText>
              <SwiftText modifiers={[tag("12h")]}>{`${t("12 horas")} (2:30 PM)`}</SwiftText>
            </Picker>
          </NativeHost>
        )} />
      </SettingsGroup>
      <SettingsGroup title={t("Espaço")} footer={t("As tarefas ficam neste aparelho, num banco cifrado.")}>
        <SettingsRow first icon="internaldrive" label={t("Espaço atual")}
          control={<Value>{space.kind === "local" ? t("Local") : space.kind === "account" ? space.user.email : "—"}</Value>} />
      </SettingsGroup>
    </>
  );
}

/** Aparência: the theme, on this device only, as on the web. */
function AppearanceSettings() {
  const t = useT();
  const { theme } = useDeviceSettings();
  const dark = useColorScheme() === "dark";
  const follow = theme === "system";
  return (
    <SettingsGroup title={t("Tema")} footer={t("Estas escolhas ficam só neste aparelho e não são sincronizadas, como o tema.")}>
      <SettingsRow first icon="circle.lefthalf.filled" label={t("Seguir o sistema")}
        hint={t("Usa um tema quando o sistema estiver claro e outro quando estiver escuro.")}
        control={<Toggle on={follow} label={t("Seguir o sistema")}
          onChange={(on) => setDeviceSettings({ theme: on ? "system" : dark ? "dark" : "light" })} />} />
      {!follow && (
        <SettingsRow icon="paintpalette" label={t("Tema")} control={(
          <NativeHost matchContents>
            <Picker selection={theme} modifiers={[pickerStyle("menu")]}
              onSelectionChange={(value: DeviceSettings["theme"]) => setDeviceSettings({ theme: value })}>
              <SwiftText modifiers={[tag("light")]}>{t("Claro")}</SwiftText>
              <SwiftText modifiers={[tag("dark")]}>{t("Escuro")}</SwiftText>
            </Picker>
          </NativeHost>
        )} />
      )}
    </SettingsGroup>
  );
}

/** Ambiente: what of the web's ambience the app shows, on this device only. */
function AmbienceSettings() {
  const t = useT();
  const { greeting } = useDeviceSettings();
  return (
    <SettingsGroup title={t("Estilo")} footer={t("Estas escolhas ficam só neste aparelho e não são sincronizadas, como o tema.")}>
      <SettingsRow first icon="moon" label={t("Saudação no Hoje")} hint={t("Cumprimenta pelo nome.")}
        control={<Toggle on={greeting} label={t("Saudação no Hoje")} onChange={(on) => setDeviceSettings({ greeting: on })} />} />
    </SettingsGroup>
  );
}

/** Você: the name and nickname the greeting uses. They go with the account, as on the web. */
function ProfileSettings() {
  const t = useT();
  const app = useApp();
  const save = useSavePreferences();
  const { displayName = "", nickname = "" } = app.me.preferences;
  return (
    <SettingsGroup title={t("Você")} footer={t("O perfil vai com a sua conta e aparece em todos os aparelhos.")}>
      <SettingsRow first icon="pencil" label={t("Nome")}
        extra={<ProfileField value={displayName} maxLength={80} label={t("Nome")} onSave={(value) => save({ displayName: value })} />} />
      <SettingsRow icon="sofa" label={t("Como prefere ser chamado")} hint={t("Opcional. Sem ele, usamos o primeiro nome.")}
        extra={<ProfileField value={nickname} maxLength={40} label={t("Como prefere ser chamado")}
          placeholder={greetingName({ displayName })} onSave={(value) => save({ nickname: value })} />} />
    </SettingsGroup>
  );
}

/** A text field that saves when it loses focus or on return, as `ProfileField` on the web. */
function ProfileField({ value, maxLength, label, placeholder, onSave }: {
  value: string; maxLength: number; label: string; placeholder?: string; onSave: (value: string) => Promise<unknown>;
}) {
  const colors = useColors();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = draft.trim();
    if (next !== value) void onSave(next);
    else if (draft !== value) setDraft(value);
  };
  return (
    <TextInput value={draft} onChangeText={setDraft} onBlur={commit} onSubmitEditing={commit} returnKeyType="done"
      maxLength={maxLength} placeholder={placeholder} placeholderTextColor={colors.text3} autoCorrect={false}
      accessibilityLabel={label}
      style={[styles.input, { color: colors.text, borderColor: colors.lineStrong, backgroundColor: colors.bg }]} />
  );
}

function Toggle({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  const colors = useColors();
  return <Switch value={on} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: colors.accent }} />;
}

function Value({ children }: { children: string }) {
  const colors = useColors();
  return <Text style={[styles.value, { color: colors.text2 }]} numberOfLines={1}>{children}</Text>;
}

const styles = StyleSheet.create({
  page: { gap: 28, paddingTop: 8, paddingBottom: 48 },
  version: { textAlign: "center", fontFamily: fonts.text, fontSize: 13 },
  value: { fontFamily: fonts.text, fontSize: 14, maxWidth: 180 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, height: 40, fontFamily: fonts.text, fontSize: 15 },
});
