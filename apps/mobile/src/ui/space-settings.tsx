import { Button, HStack } from "@expo/ui/swift-ui";
import { buttonStyle, disabled } from "@expo/ui/swift-ui/modifiers";
import { SymbolView } from "expo-symbols";
import { useState, useSyncExternalStore } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "./text";
import { errorMessage } from "@feito/ui/client/api";
import { pendingLabel } from "@feito/ui/client/queue-labels";
import { useSettingsStack } from "../routes";
import { getServerSession } from "../data/server";
import { connectServer, disconnectServer, workspace } from "../data/workspace";
import { useT } from "./i18n";
import { Field } from "./field";
import { NativeHost } from "./native-host";
import { PillButton, SettingsActionRow, SettingsGroup, SettingsLinkRow, SettingsRow } from "./settings-rows";
import { fonts, useColors } from "./theme";

export function SpaceSettings() {
  const t = useT();
  const colors = useColors();
  const settings = useSettingsStack();
  const status = useSyncExternalStore(workspace.subscribe, workspace.getStatus);
  const account = status.space.kind === "account" ? status.space.user : undefined;
  const server = getServerSession()?.origin;
  const [form, setForm] = useState(false);
  const [address, setAddress] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");

  function openForm() {
    setAddress(server ?? "");
    setEmail(account?.email ?? "");
    setPassword("");
    setFailure("");
    setForm(true);
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setFailure("");
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function submit() {
    void run(async () => {
      await connectServer(address, email, password);
      setPassword("");
      setForm(false);
    });
  }

  const syncLabel = status.sync === "syncing" ? t("Sincronizando…")
    : status.sync === "offline" ? t("Sem conexão com o servidor")
    : status.sync === "login" ? t("Desconectado") : status.pending ? t("{0} na fila", [status.pending]) : undefined;
  const issue = failure || (account ? status.error : undefined);

  const host = server ? server.replace(/^https?:\/\//, "") : undefined;
  const synced = status.sync === "current" && !status.pending;
  const busySync = status.sync === "syncing" || status.sync === "login" || busy;

  return (
    <>
      <SettingsGroup title={t("Espaço")}>
        <SettingsRow first label={account ? host ?? t("Servidor") : t("Neste iPhone")}
          hint={account ? account.email : t("As tarefas ficam só neste aparelho.")}
          leading={<View style={[styles.tile, { backgroundColor: colors.accentSoft }]}>
            <SymbolView name={account ? "server.rack" : "iphone"} size={18} tintColor={colors.accentText} />
          </View>} />
        {account && !form && (
          <SettingsRow label={synced ? t("Sincronizado") : syncLabel ?? t("Sincronizando…")}
            hint={synced ? t("Nenhuma alteração pendente.") : undefined}
            leading={<View style={styles.dotBox}><View style={[styles.dot, { backgroundColor: synced ? colors.accent : colors.warn }]} /></View>}
            control={<PillButton label={t("Sincronizar")} busy={status.sync === "syncing"} disabled={busySync}
              onPress={() => void workspace.sync({ force: true })} />} />
        )}
        {account && !form && (
          <SettingsLinkRow icon="arrow.triangle.2.circlepath" label={t("Alterações pendentes")}
            value={status.pending ? pendingLabel(status.pending) : undefined}
            onPress={() => settings.push("Section", { section: "sincronizacao" })} />
        )}
        {!form && (!account || status.sync === "login") && (
          <SettingsLinkRow icon="server.rack" label={account ? t("Entrar") : t("Conectar a um servidor")} onPress={openForm} />
        )}
        {form && <View style={[styles.form, { borderTopColor: colors.line }]}>
          <Field icon="server.rack" value={address} onChangeText={setAddress} accessibilityLabel={t("Servidor")}
            placeholder={t("https://feito.exemplo.com")}
            keyboardType="url" autoCapitalize="none" autoCorrect={false} editable={!busy && !account} />
          <Field icon="envelope" value={email} onChangeText={setEmail} accessibilityLabel={t("E-mail")}
            placeholder={t("E-mail")} keyboardType="email-address"
            textContentType="username" autoCapitalize="none" autoCorrect={false} editable={!busy && !account} />
          <Field icon="lock" value={password} onChangeText={setPassword} accessibilityLabel={t("Senha")}
            placeholder={t("Senha")} textContentType="password"
            secureTextEntry editable={!busy} onSubmitEditing={() => { if (address.trim() && email.trim() && password) submit(); }} />
          <NativeHost matchContents={{ vertical: true }}>
            <HStack spacing={8}>
              <Button label={t("Cancelar")} onPress={() => { setForm(false); setPassword(""); setFailure(""); }}
                modifiers={[disabled(busy)]} />
              <Button label={busy ? t("Conectando…") : t("Conectar")} onPress={submit}
                modifiers={[buttonStyle("borderedProminent"), disabled(busy || !address.trim() || !email.trim() || !password)]} />
            </HStack>
          </NativeHost>
        </View>}
        {!!issue && <Text accessibilityRole="alert" style={[styles.error, { color: colors.late }]}>{issue}</Text>}
      </SettingsGroup>
      {account && (
        <SettingsGroup>
          <SettingsActionRow first tone="danger" label={t("Sair da conta")} busy={busy} onPress={() => void run(disconnectServer)} />
        </SettingsGroup>
      )}
    </>
  );

}

const styles = StyleSheet.create({
  tile: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  dotBox: { width: 32, alignItems: "center" },
  dot: { width: 10, height: 10, borderRadius: 5 },
  form: { gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1 },
  error: { paddingHorizontal: 16, paddingBottom: 12, fontFamily: fonts.text, fontSize: 13 },
});
