import { Form, LabeledContent, Picker, Section, Text } from "@expo/ui/swift-ui";
import { scrollContentBackground, tag } from "@expo/ui/swift-ui/modifiers";
import { useSyncExternalStore } from "react";
import type { Locale, Me, Preferences, TimeFormat } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { languages, loadLocale } from "@feito/ui/client/locale";
import { setQueryData } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { workspace } from "../data/workspace";
import { NativeHost } from "../ui/native-host";
import { useT } from "../ui/i18n";
import { version } from "../../package.json";
import { refreshProjects } from "./project";

/** The account's preferences in a system grouped form. */
export function SettingsScreen() {
  const app = useApp();
  const t = useT();
  const status = useSyncExternalStore(workspace.subscribe, workspace.getStatus);
  const preferences = app.me.preferences;

  async function save(patch: Partial<Preferences>) {
    const saved = await app.run(async () => {
      if (patch.locale) await loadLocale(patch.locale);
      return api.preferences(patch);
    }, { revalidate: patch.timezone ? (key) => key === "me" || refreshProjects(key) : undefined });
    if (saved) {
      const changed = Object.fromEntries(Object.keys(patch).map((key) => [key, saved[key as keyof Preferences]]));
      setQueryData<Me>("me", (me) => me && { ...me, preferences: { ...me.preferences, ...changed } });
    }
  }

  const space = status.space;
  return (
    <NativeHost style={{ flex: 1 }} useViewportSizeMeasurement>
      <Form modifiers={[scrollContentBackground("hidden")]}>
        <Section title={t("Preferências")}>
          <Picker label={t("Idioma")} systemImage="globe" selection={preferences.locale ?? "pt-BR"}
            onSelectionChange={(locale: Locale) => void save({ locale })}>
            {languages.map((language) => <Text key={language.value} modifiers={[tag(language.value)]}>{language.label}</Text>)}
          </Picker>
          <Picker label={t("Formato de hora")} systemImage="clock" selection={preferences.timeFormat ?? "24h"}
            onSelectionChange={(timeFormat: TimeFormat) => void save({ timeFormat })}>
            <Text modifiers={[tag("24h")]}>{t("24 horas")}</Text>
            <Text modifiers={[tag("12h")]}>{t("12 horas")}</Text>
          </Picker>
          <LabeledContent label={t("Fuso horário")}>
            <Text>{preferences.timezone}</Text>
          </LabeledContent>
        </Section>
        <Section title={t("Espaço")} footer={<Text>{t("As tarefas ficam neste aparelho, num banco cifrado.")}</Text>}>
          <LabeledContent label={t("Espaço atual")}>
            <Text>{space.kind === "local" ? t("Local") : space.kind === "account" ? space.user.email : "—"}</Text>
          </LabeledContent>
        </Section>
        <Section title={t("Sobre")}>
          <LabeledContent label={t("Versão")}>
            <Text>{version}</Text>
          </LabeledContent>
        </Section>
      </Form>
    </NativeHost>
  );
}
