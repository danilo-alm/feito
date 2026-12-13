import { Button, HStack } from "@expo/ui/swift-ui";
import { buttonStyle, disabled } from "@expo/ui/swift-ui/modifiers";
import { useState, useSyncExternalStore } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { errorMessage } from "@feito/ui/client/api";
import { getServerSession } from "../data/server";
import { connectServer, disconnectServer, workspace } from "../data/workspace";
import { useT } from "./i18n";
import { NativeHost } from "./native-host";
import { SettingsGroup, SettingsLinkRow, SettingsRow } from "./settings-rows";
import { fonts, useColors } from "./theme";

export function SpaceSettings() {
  const t = useT();
  const colors = useColors();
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
  const field = [styles.field, { color: colors.text, backgroundColor: colors.bg, borderColor: colors.lineStrong }];
  const issue = failure || (account ? status.error : undefined);

  return (
    <SettingsGroup title={t("Espaço")}>
      <SettingsRow first label={t("Espaço atual")} hint={account ? server : undefined}
        control={<Text numberOfLines={1} style={[styles.value, { color: colors.text2 }]}>{account?.email ?? t("Local")}</Text>} />
      {!form && (!account || status.sync === "login") && (
        <SettingsLinkRow icon="server.rack" label={account ? t("Entrar") : t("Conectar a um servidor")} onPress={openForm} />
      )}
      {form && <View style={styles.form}>
        <TextInput style={field} value={address} onChangeText={setAddress} accessibilityLabel={t("Servidor")}
          placeholder={t("https://feito.exemplo.com")} placeholderTextColor={colors.text3}
          keyboardType="url" autoCapitalize="none" autoCorrect={false} editable={!busy && !account} />
        <TextInput style={field} value={email} onChangeText={setEmail} accessibilityLabel={t("E-mail")}
          placeholder={t("E-mail")} placeholderTextColor={colors.text3} keyboardType="email-address"
          textContentType="username" autoCapitalize="none" autoCorrect={false} editable={!busy && !account} />
        <TextInput style={field} value={password} onChangeText={setPassword} accessibilityLabel={t("Senha")}
          placeholder={t("Senha")} placeholderTextColor={colors.text3} textContentType="password"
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
      {account && !form && (
        <>
          <SettingsRow label={t("Sincronização")} hint={syncLabel ?? t("Nenhuma alteração pendente.")}
            control={<NativeHost matchContents>
              <Button label={t("Sincronizar agora")} onPress={() => void workspace.sync({ force: true })}
                modifiers={[disabled(status.sync === "syncing" || status.sync === "login" || busy)]} />
            </NativeHost>} />
          <SettingsRow label={t("Sessão")} control={<NativeHost matchContents>
            <Button label={t("Sair da conta")} onPress={() => void run(disconnectServer)} modifiers={[disabled(busy)]} />
          </NativeHost>} />
        </>
      )}
      {!!issue && <Text accessibilityRole="alert" style={[styles.error, { color: colors.late }]}>{issue}</Text>}
    </SettingsGroup>
  );
}

const styles = StyleSheet.create({
  value: { fontFamily: fonts.text, fontSize: 14, maxWidth: 180 },
  form: { gap: 10, paddingHorizontal: 16, paddingBottom: 12 },
  field: { minHeight: 44, borderWidth: 1, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 8,
    fontFamily: fonts.text, fontSize: 15 },
  error: { paddingHorizontal: 16, paddingBottom: 12, fontFamily: fonts.text, fontSize: 13 },
});
