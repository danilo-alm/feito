import { Button, DatePicker, HStack, Image, Menu, Picker, Text as SwiftText } from "@expo/ui/swift-ui";
import { datePickerStyle, disabled as disableControl, labelsHidden, pickerStyle, tag, tint } from "@expo/ui/swift-ui/modifiers";
import { getCalendars } from "expo-localization";
import { SymbolView } from "expo-symbols";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../ui/text";
import type { Avatar, Locale, McpKey, Me, Preferences, TimeFormat } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { DEFAULT_AVATAR, ICON_AVATARS, ICONS } from "@feito/ui/client/avatar-art";
import { MASCOTS } from "@feito/ui/client/ambience";
import { greetingName } from "@feito/ui/client/greeting";
import { languages, loadLocale } from "@feito/ui/client/locale";
import { MASCOT_NAMES } from "@feito/ui/client/mascot-art";
import { mcpKeysQuery } from "@feito/ui/client/mcp-agents";
import { setQueryData, useQuery } from "@feito/ui/client/store";
import { themeName } from "@feito/ui/client/themes";
import { useApp } from "../app-context";
import { useAmbience } from "../data/ambience";
import { allowNotifications } from "../data/daily-summary";
import { setDeviceSettings, useDeviceSettings } from "../data/device-settings";
import { workspace } from "../data/workspace";
import { useSettingsStack, type SettingsSection } from "../routes";
import zones from "../platform/time-zones.json";
import { AmbienceSettings } from "../ui/ambience-settings";
import { AppearanceSettings, ThemePage } from "../ui/appearance-settings";
import { ArchivedProjects } from "../ui/archived-settings";
import { AssistantSettings } from "../ui/assistant-keys";
import { AvatarImage } from "../ui/avatar";
import { Field } from "../ui/field";
import { DataSettings } from "../ui/data-settings";
import { Licenses } from "../ui/licenses";
import { SyncQueue } from "../ui/sync-queue";
import { useT } from "../ui/i18n";
import { NativeHost } from "../ui/native-host";
import { Page } from "../ui/page";
import { confirm } from "../ui/prompt";
import { Carousel, Segmented, SettingsGroup, SettingsLinkRow, SettingsRow, Toggle } from "../ui/settings-rows";
import { SpacesSettings } from "../ui/space-settings";
import { SYNC_LABELS } from "../ui/sync-queue";
import { getServerSession } from "../data/server";
import { pendingLabel } from "@feito/ui/client/queue-labels";
import { StorageSettings } from "../ui/storage-settings";
import { fonts, useColors, useThemeName } from "../ui/theme";
import { version } from "../../package.json";
import { refreshProjects } from "./project";

const SUPPORT_URL = "https://buymeacoffee.com/daniloalm";

/** Saves account preferences and puts the saved values in the cache, as `useSavePreferences` on the web. */
export function useSavePreferences() {
  const app = useApp();
  const t = useT();
  return async (patch: Partial<Preferences>): Promise<boolean> => {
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
    return !!saved;
  };
}

/** The workspace status, and whether a server account is open: storage and assistants need one. */
export function useWorkspaceStatus() {
  const status = useSyncExternalStore(workspace.subscribe, workspace.getStatus);
  return { status, account: status.space.kind === "account" ? status.space.user : undefined };
}

/**
 * Ajustes as the web shows them on a phone: a list of sections, each opening its own page of cards.
 * Appearance and ambience choices stay on this device.
 */
export function SettingsScreen({ route }: { route: { params?: { section?: SettingsSection } } }) {
  const section = route.params?.section;
  // A long list of its own, which draws only what is on screen.
  if (section === "licencas") return <Licenses />;
  return (
    <Page withoutAmbience>
      <View style={[styles.page, section && styles.panel]}>
        {section === "geral" ? <GeneralSettings />
          : section === "aparencia" ? <AppearanceSettings />
          : section === "tema-claro" ? <ThemePage mode="light" />
          : section === "tema-escuro" ? <ThemePage mode="dark" />
          : section === "tema" ? <ThemePage />
          : section === "ambiente" ? <AmbienceSettings />
          : section === "perfil" ? <ProfileSettings />
          : section === "arquivados" ? <ArchivedProjects />
          : section === "dados" ? <DataSettings />
          : section === "armazenamento" ? <StorageSettings />
          : section === "assistentes" ? <AssistantSettings />
          : section === "sincronizacao" ? <SyncQueue />
          : section === "espacos" ? <SpacesSettings />
          : <SettingsIndex />}
      </View>
    </Page>
  );
}

function SettingsIndex() {
  const t = useT();
  const app = useApp();
  const stack = useSettingsStack();
  const colors = useColors();
  const { status, account } = useWorkspaceStatus();
  const host = account ? getServerSession()?.origin.replace(/^https:\/\//, "") : undefined;
  const theme = themeName(useThemeName(), t);
  const { face } = useAmbience();
  const locale = app.me.preferences.locale ?? "pt-BR";
  const keys = useQuery<{ keys: McpKey[] }>(account ? mcpKeysQuery : null, api.mcpKeys.list);
  const open = (section: SettingsSection) => stack.push("Section", { section });
  const archived = app.nav?.archivedCount ?? 0;
  const keyCount = keys.data?.keys.length;
  return (
    <>
      <ProfileCard onPress={() => open("perfil")} />
      {/* The account menu of the desktop, in the same order: the space in use, its queue, archived projects. */}
      <SettingsGroup>
        <SettingsLinkRow first icon={account ? "globe" : "iphone"} label={t("Espaço de trabalho")}
          value={host ?? t("Espaço local")} onPress={() => open("espacos")} />
        {account && (
          <SettingsLinkRow icon="arrow.triangle.2.circlepath" label={t("Alterações pendentes")}
            value={status.pending ? pendingLabel(status.pending) : t(SYNC_LABELS[status.sync])} onPress={() => open("sincronizacao")} />
        )}
        <SettingsLinkRow icon="archivebox" label={t("Projetos arquivados")} value={archived ? String(archived) : undefined}
          onPress={() => open("arquivados")} />
      </SettingsGroup>
      <SettingsGroup title={t("Preferências")}>
        <SettingsLinkRow first icon="slider.horizontal.3" label={t("Geral")} value={languages.find((item) => item.value === locale)?.label}
          onPress={() => open("geral")} />
        <SettingsLinkRow icon="sun.max" label={t("Aparência")} value={theme} onPress={() => open("aparencia")} />
        <SettingsLinkRow icon="sofa" label={t("Ambiente")} value={face === "classic" ? t("Clássica") : t("Aconchegante")}
          onPress={() => open("ambiente")} />
        {account && (
          <SettingsLinkRow icon="link" label={t("Assistentes (MCP)")}
            value={keyCount === undefined ? undefined : keyCount === 1 ? t("1 chave") : t("{0} chaves", [keyCount])}
            onPress={() => open("assistentes")} />
        )}
      </SettingsGroup>
      <SettingsGroup>
        <SettingsLinkRow first external icon="cup.and.saucer" tone="brand" label={t("Apoie o Feito")} onPress={() => void Linking.openURL(SUPPORT_URL)} />
      </SettingsGroup>
      <Text style={[styles.version, { color: colors.text2 }]}>
        Feito · {t("Versão")} {version} · <Text accessibilityRole="link" onPress={() => open("licencas")}
          style={{ color: colors.accentText }}>{t("Licenças")}</Text>
      </Text>
    </>
  );
}

/** The account at the top of Ajustes, as the web's account menu: avatar, name and where the tasks live. */
function ProfileCard({ onPress }: { onPress: () => void }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const { status, account } = useWorkspaceStatus();
  const { displayName, nickname, avatar = DEFAULT_AVATAR } = app.me.preferences;
  const name = displayName?.trim() || nickname?.trim() || t("Você");
  const synced = status.sync === "current" && !status.pending;
  const where = account
    ? `${account.email} · ${synced ? t("sincronizado") : status.sync === "offline" ? t("sem conexão") : t("sincronizando")}`
    : t("Neste iPhone");
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${name}, ${where}`}
      style={({ pressed }) => [styles.profile, { backgroundColor: pressed ? colors.hover : colors.surface, borderColor: colors.line }]}>
      <AvatarImage avatar={avatar} size={60} />
      <View style={styles.profileText}>
        <Text style={[styles.profileName, { color: colors.text }]} numberOfLines={1}>{name}</Text>
        <View style={styles.profileStatus}>
          <View style={[styles.dot, { backgroundColor: account && !synced ? colors.warn : colors.accent }]} />
          <Text style={[styles.hint, { color: colors.text2 }]} numberOfLines={1}>{where}</Text>
        </View>
      </View>
      <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={colors.text2} />
    </Pressable>
  );
}

/** Geral: idioma, data e hora, the daily summary and this device's spell checker. */
function GeneralSettings() {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const save = useSavePreferences();
  const device = useDeviceSettings();
  const preferences = app.me.preferences;
  const summaryTime = new Date();
  summaryTime.setHours(device.dailySummaryHour, 0, 0, 0);

  const enableSummary = async (on: boolean) => {
    if (on && !await allowNotifications()) {
      const settings = await confirm(t("Notificações desligadas"),
        t("Para receber o resumo, permita as notificações do Feito nos Ajustes do iPhone."), t("Abrir Ajustes"));
      if (settings) void Linking.openSettings();
      return;
    }
    void setDeviceSettings({ ...device, dailySummary: on });
  };

  return (
    <>
      <SettingsGroup title={t("Idioma")} footer={t("Idioma da interface neste espaço.")}>
        <SettingsRow first label={t("Idioma")} control={(
          <NativeHost matchContents>
            <Picker selection={preferences.locale ?? "pt-BR"} modifiers={[pickerStyle("menu"), tint(colors.text2)]}
              onSelectionChange={(locale: Locale) => void save({ locale })}>
              {languages.map((language) => <SwiftText key={language.value} modifiers={[tag(language.value)]}>{language.label}</SwiftText>)}
            </Picker>
          </NativeHost>
        )} />
      </SettingsGroup>
      <SettingsGroup title={t("Data e hora")} footer={t("O fuso define o que é “Hoje” e quando uma tarefa fica atrasada.")}>
        <SettingsRow first label={t("Fuso horário")}
          control={<TimezoneMenu value={preferences.timezone} onChange={(timezone) => void save({ timezone })} />} />
        <SettingsRow label={t("Formato de hora")} control={(
          <Segmented<TimeFormat> width={150} label={t("Formato de hora")} value={preferences.timeFormat ?? "24h"}
            options={[{ value: "24h", label: "14:30" }, { value: "12h", label: "2:30 PM" }]}
            onChange={(timeFormat) => void save({ timeFormat })} />
        )} />
      </SettingsGroup>
      <SettingsGroup title={t("Notificações")}
        footer={t("Chega mesmo com o Feito fechado. Se as notificações estiverem desligadas no iOS, o Feito leva você até os Ajustes do sistema.")}>
        <SettingsRow first label={t("Resumo do dia")} hint={t("Prazos, atrasadas e as tarefas de hoje, numa notificação.")}
          control={<Toggle on={device.dailySummary} label={t("Resumo do dia")} onChange={(on) => void enableSummary(on)} />} />
        <SettingsRow label={t("Horário")} control={(
          <NativeHost matchContents>
            <DatePicker selection={summaryTime} displayedComponents={["hourAndMinute"]}
              modifiers={[datePickerStyle("compact"), labelsHidden(), tint(colors.accent), disableControl(!device.dailySummary)]}
              onDateChange={(date) => void setDeviceSettings({ ...device, dailySummaryHour: date.getHours() })} />
          </NativeHost>
        )} />
      </SettingsGroup>
      <SettingsGroup title={t("Neste iPhone")}>
        <SettingsRow first label={t("Corretor ortográfico")} hint={t("No título, na descrição e nos comentários.")}
          control={<Toggle on={device.spellcheck} label={t("Corretor ortográfico")}
            onChange={(spellcheck) => void setDeviceSettings({ ...device, spellcheck })} />} />
      </SettingsGroup>
    </>
  );
}

const regions = [...new Set((zones as string[]).map((zone) => zone.split("/")[0]!))];
export const zoneName = (zone: string) => zone.split("/").pop()!.replace(/_/g, " ");

/** The time zone as a system menu: this device's zone first, then the zones of each region. */
export function TimezoneMenu({ value, onChange }: { value: string; onChange: (zone: string) => void }) {
  const colors = useColors();
  const deviceZone = getCalendars()[0]?.timeZone;
  return (
    <NativeHost matchContents>
      <Menu label={(
        <HStack spacing={4}>
          <SwiftText>{zoneName(value)}</SwiftText>
          <Image systemName="chevron.up.chevron.down" size={12} />
        </HStack>
      )} modifiers={[tint(colors.text2)]}>
        {deviceZone && deviceZone !== value && (
          <Button label={deviceZone} systemImage="location" onPress={() => onChange(deviceZone)} />
        )}
        {regions.map((region) => (
          <Menu key={region} label={region}>
            <Picker selection={value} onSelectionChange={(zone: string) => onChange(zone)}>
              {(zones as string[]).filter((zone) => zone.split("/")[0] === region).map((zone) => (
                <SwiftText key={zone} modifiers={[tag(zone)]}>{zone.slice(region.length + 1).replace(/_/g, " ") || zone}</SwiftText>
              ))}
            </Picker>
          </Menu>
        ))}
      </Menu>
    </NativeHost>
  );
}

/** Você: avatar, name and nickname. They go with the account, as on the web. */
function ProfileSettings() {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const save = useSavePreferences();
  const { displayName = "", nickname = "", avatar = DEFAULT_AVATAR } = app.me.preferences;
  const name = greetingName({ displayName, nickname });
  const choose = (next: Avatar) => { if (next !== avatar) void save({ avatar: next }); };
  return (
    <>
      <View style={styles.hero}>
        <AvatarImage avatar={avatar} size={96} />
        <Text style={[styles.heroTitle, { color: colors.text }]}>{name ? t("Oi, {0}", [name]) : t("Oi")}</Text>
        <Text style={[styles.hint, { color: colors.text2 }]}>{t("É assim que o Feito vai te cumprimentar.")}</Text>
      </View>
      <SettingsGroup title={t("Avatar")}>
        <Text style={[styles.subhead, { color: colors.text2 }]}>{t("Mascotes")}</Text>
        <Carousel label={t("Mascotes")}>
          {MASCOTS.map((mascot) => (
            <AvatarChoice key={mascot} avatar={mascot} label={MASCOT_NAMES[mascot]} selected={avatar === mascot} onPress={() => choose(mascot)} />
          ))}
        </Carousel>
        <Text style={[styles.subhead, styles.subheadNext, { color: colors.text2, borderTopColor: colors.line }]}>{t("Ícones")}</Text>
        <Carousel label={t("Ícones")}>
          {ICON_AVATARS.map((icon) => (
            <AvatarChoice key={icon} avatar={icon} label={t(ICONS[icon].label)} selected={avatar === icon} onPress={() => choose(icon)} />
          ))}
        </Carousel>
      </SettingsGroup>
      <SettingsGroup title={t("Nome")} footer={t("O perfil vai com a sua conta e aparece em todos os aparelhos.")}>
        <SettingsRow first label={t("Nome")}
          extra={<ProfileField value={displayName} maxLength={80} label={t("Nome")} onSave={(value) => save({ displayName: value })} />} />
        <SettingsRow label={t("Como prefere ser chamado")} hint={t("Opcional. Sem ele, usamos o primeiro nome.")}
          extra={<ProfileField value={nickname} maxLength={40} label={t("Como prefere ser chamado")}
            placeholder={greetingName({ displayName })} onSave={(value) => save({ nickname: value })} />} />
      </SettingsGroup>
    </>
  );
}

export function AvatarChoice({ avatar, label, selected, onPress }: { avatar: Avatar; label: string; selected: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ selected }}
      style={[styles.choice, { borderColor: selected ? colors.accent : "transparent" }]}>
      <AvatarImage avatar={avatar} size={48} />
    </Pressable>
  );
}

/** A text field that saves when it loses focus or on return, as `ProfileField` on the web. */
function ProfileField({ value, maxLength, label, placeholder, onSave }: {
  value: string; maxLength: number; label: string; placeholder?: string; onSave: (value: string) => Promise<unknown>;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = draft.trim();
    if (next !== value) void onSave(next);
    else if (draft !== value) setDraft(value);
  };
  return (
    <Field value={draft} onChangeText={setDraft} onBlur={commit} onSubmitEditing={commit} returnKeyType="done"
      maxLength={maxLength} placeholder={placeholder} autoCorrect={false} accessibilityLabel={label} style={styles.input} />
  );
}

const styles = StyleSheet.create({
  page: { gap: 28, paddingTop: 8, paddingBottom: 48 },
  panel: { gap: 24 },
  version: { textAlign: "center", fontFamily: fonts.text, fontSize: 13 },
  profile: { flexDirection: "row", alignItems: "center", gap: 14, padding: 14, borderRadius: 12, borderWidth: 1 },
  profileText: { flex: 1, gap: 3 },
  profileName: { fontFamily: fonts.title, fontSize: 20 },
  profileStatus: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  hint: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18, flexShrink: 1 },
  hero: { alignItems: "center", gap: 6, paddingTop: 4 },
  heroTitle: { fontFamily: fonts.title, fontSize: 24, marginTop: 6 },
  subhead: { fontFamily: fonts.medium, fontSize: 13, paddingHorizontal: 14, paddingTop: 12, marginBottom: -6 },
  subheadNext: { borderTopWidth: 1 },
  choice: { width: 56, height: 56, borderRadius: 28, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  input: { marginTop: 8 },
});
