import { Button, Image, Menu } from "@expo/ui/swift-ui";
import { background, buttonStyle, foregroundStyle, frame, shapes } from "@expo/ui/swift-ui/modifiers";
import * as Clipboard from "expo-clipboard";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { Text } from "./text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { CreatedMcpKey, McpKey } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { commentTimeLabel } from "@feito/ui/client/dates";
import {
  AGENTS, agentName, KEY_AGENTS, keyAgent, mcpErrorMessage, mcpKeysQuery, recipe, type KeyAgent, type McpAgentId,
} from "@feito/ui/client/mcp-agents";
import { translateMessage } from "@feito/ui/client/locale";
import { invalidate, useQuery } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { getServerSession } from "../data/server";
import { Field } from "./field";
import { useT } from "./i18n";
import { NativeHost } from "./native-host";
import { confirm } from "./prompt";
import { PillButton, Segmented, SettingsGroup, SettingsRow } from "./settings-rows";
import { fonts, useColors, useProjectColor } from "./theme";

const NAME_MAX = 80;
const SUGGESTIONS = ["iPhone", "Notebook pessoal", "Servidor"];

/** Assistentes: the MCP address and the account's keys, for assistants on any computer, as on the web. */
export function AssistantSettings() {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const keys = useQuery<{ keys: McpKey[] }>(mcpKeysQuery, api.mcpKeys.list);
  const [creating, setCreating] = useState(false);
  const origin = getServerSession()?.origin ?? "";
  const address = `${origin}/api/mcp`;
  const copy = async (text: string) => {
    await Clipboard.setStringAsync(text);
    app.toast(t("Copiado"));
  };
  return (
    <>
      <SettingsGroup title={t("Endereço do servidor MCP")} footer={t("Use o endereço e uma chave em qualquer computador. Cada assistente recebe a sua.")}>
        <SettingsRow first label={address} control={<PillButton label={t("Copiar")} onPress={() => void copy(address)} />} />
      </SettingsGroup>
      {keys.data ? (
        <SettingsGroup title={t("Chaves ativas")}
          footer={t("Revogar pede confirmação. O assistente perde o acesso na hora. Uma chave vale até você revogá-la ou trocar a senha.")}>
          {keys.data.keys.length ? keys.data.keys.map((item, index) => <KeyRow key={item.id} item={item} first={index === 0} />) : (
            <SettingsRow first label={t("Nenhuma chave ainda")} hint={t("Crie uma para cada assistente que vai usar o Feito.")} />
          )}
        </SettingsGroup>
      ) : keys.error ? (
        <Text style={[styles.hint, { color: colors.late }]}>{translateMessage(mcpErrorMessage(keys.error))}</Text>
      ) : <ActivityIndicator color={colors.text2} style={styles.loading} />}
      <Pressable onPress={() => setCreating(true)} disabled={!keys.data} accessibilityRole="button"
        style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent, opacity: !keys.data ? 0.45 : pressed ? 0.85 : 1 }]}>
        <SymbolView name="plus" size={15} weight="semibold" tintColor={colors.onAccent} />
        <Text style={[styles.primaryLabel, { color: colors.onAccent }]}>{t("Nova chave")}</Text>
      </Pressable>
      <Modal visible={creating} presentationStyle="formSheet" animationType="slide" onRequestClose={() => setCreating(false)}>
        {creating && <NewKeySheet address={address} onClose={() => setCreating(false)} />}
      </Modal>
    </>
  );
}

/** The assistant's initials on its color, in place of a logo, as `AgentMark` on the web. */
function AgentMark({ agent }: { agent: McpAgentId }) {
  const colors = useColors();
  const projectColor = useProjectColor();
  const known = agent !== "other" ? AGENTS[agent] : undefined;
  return (
    <View style={[styles.mark, { backgroundColor: known ? projectColor(known.tone, 0) : colors.surfaceSunken }]}>
      <Text style={[styles.markText, { color: known ? "#FFFFFF" : colors.text2 }]}>{known ? known.mark : "{ }"}</Text>
    </View>
  );
}

function KeyRow({ item, first }: { item: McpKey; first: boolean }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const when = (instant: string) => commentTimeLabel(instant, app.reference, app.me.preferences.timezone, app.timeFormat);
  const revoke = async () => {
    if (!await confirm(t("Revogar “{0}”?", [item.name]), t("O assistente que usa esta chave perde o acesso na hora."), t("Revogar"), true)) return;
    await app.run(() => api.mcpKeys.revoke(item.id), { success: t("Chave revogada"), revalidate: (key) => key === mcpKeysQuery });
  };
  return (
    <SettingsRow first={first} label={item.name} leading={<AgentMark agent={keyAgent(item.name)} />}
      hint={item.lastUsedAt ? t("Último uso: {0}", [when(item.lastUsedAt)]) : t("Criada: {0}. Ainda não foi usada.", [when(item.createdAt)])}
      control={(
        <NativeHost matchContents>
          <Menu modifiers={[buttonStyle("plain")]} label={(
            <Image systemName="ellipsis" size={15} modifiers={[frame({ width: 36, height: 36 }), foregroundStyle(colors.text),
              background(colors.surfaceSunken, shapes.circle())]} />
          )}>
            <Button label={t("Revogar")} systemImage="trash" role="destructive" onPress={() => void revoke()} />
          </Menu>
        </NativeHost>
      )} />
  );
}

/** Nova chave: the assistant, an optional name, and then the snippet with the key, shown only once. */
function NewKeySheet({ address, onClose }: { address: string; onClose: () => void }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [agent, setAgent] = useState<KeyAgent>("claude-code");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ key: CreatedMcpKey; agent: KeyAgent }>();

  const create = async () => {
    const extra = label.trim();
    const name = agent === "other" ? extra || agentName("other") : extra ? `${agentName(agent)} · ${extra}` : agentName(agent);
    setBusy(true);
    const key = await app.run(() => api.mcpKeys.create(name));
    setBusy(false);
    if (!key) return;
    setCreated({ key, agent });
    void invalidate((query) => query === mcpKeysQuery);
  };
  const done = created && recipe(created.agent, address, created.key.secret);
  const copy = async (text: string) => {
    await Clipboard.setStringAsync(text);
    app.toast(t("Copiado"));
  };

  return (
    <View style={[styles.sheet, { backgroundColor: colors.bg, paddingBottom: insets.bottom }]}>
      <View style={styles.header}>
        <Pressable onPress={onClose} accessibilityRole="button" hitSlop={8} style={styles.headerButton}>
          <Text style={[styles.headerAction, { color: colors.text }]}>{created ? "" : t("Cancelar")}</Text>
        </Pressable>
        <Text accessibilityRole="header" style={[styles.headerTitle, { color: colors.text }]}>
          {created ? t("Chave criada") : t("Nova chave")}
        </Text>
        <Pressable onPress={() => created ? onClose() : void create()} disabled={busy} accessibilityRole="button" hitSlop={8}
          style={[styles.headerButton, styles.headerEnd]}>
          {busy ? <ActivityIndicator color={colors.accentText} />
            : <Text style={[styles.headerAction, styles.headerStrong, { color: colors.accentText }]}>{created ? t("Concluir") : t("Criar")}</Text>}
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {created && done ? (
          <>
            <Warning text={t("Copie agora. Depois de fechar, a chave não aparece de novo.")} />
            <Text style={[styles.body15, { color: colors.text }]}>{done.step}</Text>
            <View style={[styles.code, { backgroundColor: colors.surface, borderColor: colors.line }]}>
              <Text selectable style={[styles.mono, { color: colors.text }]}>{done.text}</Text>
            </View>
            <View style={styles.row}>
              <PillButton label={t("Copiar")} onPress={() => void copy(done.text)} />
              <PillButton label={t("Compartilhar")} onPress={() => void Share.share({ message: done.text })} />
              <PillButton label={t("Copiar só a chave")} onPress={() => void copy(created.key.secret)} />
            </View>
          </>
        ) : (
          <>
            <View style={styles.section}>
              <Text style={[styles.heading, { color: colors.text2 }]}>{t("Para qual assistente?").toUpperCase()}</Text>
              <Segmented<KeyAgent> label={t("Assistente")} value={agent} onChange={setAgent}
                options={KEY_AGENTS.map((id) => ({ value: id, label: id === "other" ? t("Outro") : agentName(id) }))} />
              <Text style={[styles.hint, { color: colors.text2 }]}>{t("O Feito mostra só o trecho de configuração desse assistente.")}</Text>
            </View>
            <View style={styles.section}>
              <Text style={[styles.heading, { color: colors.text2 }]}>
                {t("Nome da chave").toUpperCase()}<Text style={[styles.optional, { color: colors.text3 }]}>{`  ${t("opcional")}`}</Text>
              </Text>
              <Field icon="key" value={label} onChangeText={setLabel} maxLength={NAME_MAX} placeholder={t("notebook do trabalho")}
                accessibilityLabel={t("Nome da chave")} returnKeyType="done" onSubmitEditing={() => void create()} autoCorrect={false} />
              <View style={styles.hintRow}>
                <Text style={[styles.hint, styles.flex, { color: colors.text2 }]}>
                  {t("Ajuda a reconhecer a chave quando o mesmo assistente roda em mais de um computador.")}
                </Text>
                <Text style={[styles.counter, { color: colors.text3 }]}>{`${label.length}/${NAME_MAX}`}</Text>
              </View>
              <View style={styles.row} accessibilityLabel={t("Sugestões")}>
                {SUGGESTIONS.map((suggestion) => (
                  <Pressable key={suggestion} onPress={() => setLabel(t(suggestion))} accessibilityRole="button"
                    style={[styles.chip, { backgroundColor: colors.surfaceSunken }]}>
                    <Text style={[styles.chipLabel, { color: colors.text }]}>{t(suggestion)}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
            <Warning text={t("Depois de criar, copie o trecho na hora: a chave não aparece de novo. No iPhone, “Compartilhar” manda o trecho para o computador.")} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Warning({ text }: { text: string }) {
  const colors = useColors();
  return (
    <View style={[styles.warning, { borderColor: colors.warn + "55", backgroundColor: colors.warn + "14" }]} accessibilityRole="alert">
      <SymbolView name="exclamationmark.triangle" size={17} tintColor={colors.warn} />
      <Text style={[styles.hint, styles.flex, { color: colors.text }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: 24 },
  hint: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
  flex: { flex: 1 },
  primary: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 50, borderRadius: 25 },
  primaryLabel: { fontFamily: fonts.semibold, fontSize: 16 },
  mark: { width: 36, height: 36, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  markText: { fontFamily: fonts.bold, fontSize: 13 },
  sheet: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", height: 56, paddingHorizontal: 16 },
  headerButton: { flex: 1, height: 44, justifyContent: "center" },
  headerEnd: { alignItems: "flex-end" },
  headerTitle: { fontFamily: fonts.semibold, fontSize: 17 },
  headerAction: { fontFamily: fonts.medium, fontSize: 16 },
  headerStrong: { fontFamily: fonts.semibold },
  body: { padding: 20, paddingTop: 8, gap: 20 },
  body15: { fontFamily: fonts.text, fontSize: 15, lineHeight: 21 },
  section: { gap: 8 },
  heading: { paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: 12, letterSpacing: 0.6 },
  optional: { fontFamily: fonts.medium, letterSpacing: 0 },
  hintRow: { flexDirection: "row", gap: 12, paddingHorizontal: 4 },
  counter: { fontFamily: fonts.text, fontSize: 12, fontVariant: ["tabular-nums"], paddingTop: 2 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { height: 30, paddingHorizontal: 12, borderRadius: 15, justifyContent: "center" },
  chipLabel: { fontFamily: fonts.medium, fontSize: 13 },
  warning: { flexDirection: "row", gap: 10, padding: 12, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1 },
  code: { padding: 12, borderRadius: 12, borderWidth: 1 },
  mono: { fontFamily: "Menlo", fontSize: 12, lineHeight: 17 },
});
