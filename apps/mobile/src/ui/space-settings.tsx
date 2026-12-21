import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentRef } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ApiFailure, errorMessage } from "@feito/ui/client/api";
import { incompatibleServer } from "@feito/core/domain/protocol";
import { translateMessage } from "@feito/ui/client/locale";
import { pendingLabel } from "@feito/ui/client/queue-labels";
import { serverAddress, serverHost } from "@feito/ui/client/server-address";
import type { StoredAccount } from "@feito/core/sqlite/profile";
import { useSettingsStack, type SettingsRoutes } from "../routes";
import { probeServer } from "../data/server";
import { connectServer, disconnectServer, openAccount, openLocalSpace, storedAccounts, workspace } from "../data/workspace";
import { offerLocalSpace } from "./local-offer";
import { Field } from "./field";
import { useT } from "./i18n";
import { Page } from "./page";
import { confirm } from "./prompt";
import { PillButton, SettingsActionRow, SettingsGroup, SettingsLinkRow, SettingsRow } from "./settings-rows";
import { SYNC_LABELS } from "./sync-queue";
import { Text, TextInput } from "./text";
import { fonts, useColors } from "./theme";

/** The connection steps throw plain errors with the message to show; anything else gets the generic one. */
const failureText = (error: unknown) =>
  error instanceof Error && !(error instanceof ApiFailure) ? translateMessage(error.message) : errorMessage(error);

function useWorkspace() {
  const status = useSyncExternalStore(workspace.subscribe, workspace.getStatus);
  // The list follows the status: a sign-in, a switch or a sent change all publish one.
  const accounts = storedAccounts();
  const open = status.space.kind === "account" ? status.space.user.id : undefined;
  return { status, accounts, open };
}

/** What the open account's line says after the e-mail: the sync state and the queue. */
function useSyncLine() {
  const t = useT();
  const { status } = useWorkspace();
  const label = t(SYNC_LABELS[status.sync]);
  return status.pending ? `${label} · ${pendingLabel(status.pending)}` : label;
}

function Tile({ icon, brand }: { icon: "iphone" | "globe" | "plus"; brand?: boolean }) {
  const colors = useColors();
  return (
    <View style={[styles.tile, { backgroundColor: brand ? colors.accentSoft : colors.hover }]}>
      <SymbolView name={icon} size={17} weight={icon === "plus" ? "semibold" : "regular"} tintColor={brand ? colors.accentText : colors.text} />
    </View>
  );
}

function InUse() {
  const t = useT();
  const colors = useColors();
  return <Text style={[styles.inUse, { color: colors.accentText, backgroundColor: colors.accentSoft }]}>{t("Em uso")}</Text>;
}

/** Espaços de trabalho: the space on this iPhone and each server account, as the desktop's page of the same name. */
export function SpacesSettings() {
  const t = useT();
  const colors = useColors();
  const settings = useSettingsStack();
  const { status, accounts, open } = useWorkspace();
  const syncLine = useSyncLine();
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const local = status.space.kind === "local";

  const openLocal = async () => {
    setBusy(true);
    setFailure("");
    try { await openLocalSpace(); } catch (error) { setFailure(failureText(error)); } finally { setBusy(false); }
  };

  return (
    <>
      <Text style={[styles.lead, { color: colors.text2 }]}>{t("Cada espaço tem as suas tarefas. Troque quando quiser.")}</Text>
      <SettingsGroup title={t("Espaços de trabalho")} footer={failure || undefined}>
        <SettingsRow first label={t("Espaço local")} hint={t("Só neste iPhone")} leading={<Tile icon="iphone" brand={local} />}
          control={local ? <InUse /> : <PillButton label={t("Abrir")} busy={busy} accessibilityLabel={t("Abrir {0}", [t("Espaço local")])}
            onPress={() => void openLocal()} />} />
        {accounts.map((account) => (
          <AccountRow key={account.user.id} account={account} active={account.user.id === open} line={syncLine}
            onPress={() => settings.push("Server", { account: account.user.id, origin: account.origin })} />
        ))}
        <SettingsLinkRow label={accounts.length ? t("Conectar outro servidor") : t("Conectar a um servidor")} tone="brand"
          leading={<Tile icon="plus" brand />} onPress={() => settings.push("Connect")} />
      </SettingsGroup>
      <SettingsGroup title={t("Dados deste espaço")}>
        <SettingsLinkRow first label={t("Backup e importação")} onPress={() => settings.push("Section", { section: "dados" })} />
        {status.space.kind === "account" && (
          <SettingsLinkRow label={t("Armazenamento")} onPress={() => settings.push("Section", { section: "armazenamento" })} />
        )}
      </SettingsGroup>
    </>
  );
}

function AccountRow({ account, active, line, onPress }: { account: StoredAccount; active: boolean; line: string; onPress: () => void }) {
  const t = useT();
  const colors = useColors();
  const hint = active ? `${account.user.email} · ${line}`
    : account.pending ? `${account.user.email} · ${pendingLabel(account.pending)}` : account.user.email;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityHint={active ? t("Em uso") : undefined}
      style={({ pressed }) => [styles.accountRow, { borderTopColor: colors.line }, pressed && { backgroundColor: colors.hover }]}>
      <Tile icon="globe" brand={active} />
      <View style={styles.accountText}>
        <Text style={[styles.accountName, { color: colors.text }]} numberOfLines={1}>{serverHost(account.origin)}</Text>
        <Text style={[styles.hint, { color: colors.text2 }]} numberOfLines={2}>{hint}</Text>
      </View>
      {active && <InUse />}
      <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={colors.text2} />
    </Pressable>
  );
}

/** A server's page, as the desktop's: whether it is open, its sync, its connection and signing out. */
export function ServerScreen({ route, navigation }: NativeStackScreenProps<SettingsRoutes, "Server">) {
  const t = useT();
  const colors = useColors();
  const settings = useSettingsStack();
  const { status, accounts, open } = useWorkspace();
  const syncLine = useSyncLine();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const account = accounts.find((item) => item.user.id === route.params.account);
  // The bar keeps the address the page opened with until this follows a move.
  useEffect(() => {
    if (account && account.origin !== route.params.origin) navigation.setParams({ origin: account.origin });
  }, [account, navigation, route.params.origin]);
  if (!account) return <Page withoutAmbience><View style={styles.page} /></Page>;
  const active = account.user.id === open;
  const host = serverHost(account.origin);
  const outdated = status.server?.compatibility.status === "compatible" ? undefined : status.server;
  const incompatible = outdated && incompatibleServer(outdated);
  const edit = () => settings.push("Connect", { origin: account.origin, email: account.user.email, account: account.user.id });

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setFailure("");
    try { await action(); } catch (error) { setFailure(failureText(error)); } finally { setBusy(false); }
  };
  const openHere = () => void run(async () => {
    // Without this server's session, opening it is signing in again.
    if (!await openAccount(account.user, account.origin)) edit();
  });
  const signOut = () => void run(async () => {
    const pending = await disconnectServer();
    if (!pending) return settings.goBack();
    const discard = await confirm(t("Sair com alterações na fila?"),
      t("{0} ainda não chegaram a {1}. Ao sair, elas e a cópia desta conta saem deste iPhone.", [pendingLabel(pending), host]),
      t("Sair e descartar"), true);
    if (discard && !await disconnectServer(true)) settings.goBack();
  });

  return (
    <Page withoutAmbience>
      <View style={styles.page}>
        <SettingsGroup footer={failure || undefined}>
          <SettingsRow first label={account.user.email} hint={active ? syncLine : account.pending ? pendingLabel(account.pending) : t("Não está aberto")}
            leading={<Tile icon="globe" brand={active} />}
            control={active ? <InUse /> : <PillButton label={t("Abrir espaço")} busy={busy} onPress={openHere} />} />
        </SettingsGroup>

        {active && status.sync === "offline" && (
          <View style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            <View style={styles.noticeHead}>
              <View style={[styles.dot, { backgroundColor: colors.warn }]} />
              <Text style={[styles.noticeTitle, { color: colors.text }]}>{t("Sem resposta de {0}", [host])}</Text>
            </View>
            <Text style={[styles.hint, { color: colors.text2 }]}>
              {t("Suas tarefas seguem aqui e a fila espera. Se o servidor mudou de endereço, aponte o novo: a fila vai junto.")}
            </Text>
            <View style={styles.noticeActions}>
              <PillButton label={t("Trocar endereço")} onPress={edit} />
              <PillButton label={t("Tentar de novo")} onPress={() => void workspace.sync({ force: true })} />
            </View>
          </View>
        )}

        {active && outdated && (
          <View style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            <View style={styles.noticeHead}>
              <View style={[styles.dot, { backgroundColor: incompatible ? colors.late : colors.warn }]} />
              <Text style={[styles.noticeTitle, { color: colors.text }]}>{incompatible ? t("Versão incompatível") : t("Servidor desatualizado")}</Text>
            </View>
            <Text style={[styles.hint, { color: colors.text2 }]}>
              {incompatible ? translateMessage(incompatible)
                : t("O servidor ainda não tem tudo o que este app usa. Alguns recursos podem não funcionar até você atualizar o Feito no servidor.")}
            </Text>
            <Text style={[styles.hint, { color: colors.text2 }]}>{t("Servidor {0} · este app {1}", [outdated.server ?? t("versão desconhecida"), outdated.app])}</Text>
          </View>
        )}

        <SettingsGroup>
          {active && (
            <SettingsRow first label={t("Sincronizar")} hint={t("Acontece enquanto este espaço está aberto.")}
              control={<PillButton label={t("Agora")} accessibilityLabel={t("Sincronizar agora")} busy={status.sync === "syncing"}
                disabled={status.sync === "login" || busy} onPress={() => void workspace.sync({ force: true })} />} />
          )}
          {active && (
            <SettingsLinkRow label={t("Alterações pendentes")} value={status.pending ? pendingLabel(status.pending) : t("Nenhuma")}
              onPress={() => settings.push("Section", { section: "sincronizacao" })} />
          )}
          <SettingsLinkRow first={!active} label={t("Conexão")} hint={t("Endereço, e-mail e senha")} onPress={edit} />
        </SettingsGroup>

        {active && (
          <SettingsGroup footer={t("A cópia desta conta sai deste iPhone. No servidor, nada muda.")}>
            <SettingsActionRow first tone="danger" label={t("Sair da conta")} busy={busy} onPress={signOut} />
          </SettingsGroup>
        )}
      </View>
    </Page>
  );
}

type Checked = { origin: string; version?: string };

/**
 * Connecting in two steps, each with its fields at the top so the keyboard never covers them: first the
 * address, checked before anything else; then the account. With `account`, it changes where that account syncs.
 */
export function ConnectScreen({ route }: NativeStackScreenProps<SettingsRoutes, "Connect">) {
  const t = useT();
  const colors = useColors();
  const settings = useSettingsStack();
  const editing = route.params?.account;
  const [address, setAddress] = useState(route.params?.origin ? serverHost(route.params.origin) : "");
  const [email, setEmail] = useState(route.params?.email ?? "");
  const [password, setPassword] = useState("");
  const [checked, setChecked] = useState<Checked>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const passwordField = useRef<ComponentRef<typeof TextInput>>(null);

  // Return can fire before the last keystroke reaches state, so the keyboard's submit passes the field's own text.
  const check = async (text = address) => {
    if (busy) return;
    setFailure("");
    setBusy(true);
    try {
      setChecked(await probeServer(serverAddress(text)));
    } catch (error) {
      setFailure(failureText(error));
    } finally {
      setBusy(false);
    }
  };
  const signIn = async (secret = password) => {
    if (busy || !checked || !email.trim() || !secret) return;
    setFailure("");
    setBusy(true);
    try {
      const offered = await connectServer(checked.origin, email, secret, editing);
      setPassword("");
      // The account opens in a new shell, so the question about the local space lives above it.
      if (offered) offerLocalSpace(offered, checked.origin, email.trim());
      // Back to where the person came from: the server's page, or the list of spaces.
      settings.goBack();
    } catch (error) {
      setFailure(failureText(error));
    } finally {
      setBusy(false);
    }
  };
  const host = checked ? serverHost(checked.origin) : "";
  const moved = editing && checked && route.params?.origin && checked.origin !== route.params.origin;
  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={styles.connect} keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic">
      <Text style={[styles.step, { color: colors.text2 }]}>{t("Passo {0} de 2", [checked ? 2 : 1])}</Text>
      {!checked ? <>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {editing ? t("Para onde o servidor foi?") : t("Onde está o seu Feito?")}
        </Text>
        <Field icon="globe" value={address} onChangeText={(value) => { setAddress(value); setFailure(""); }}
          accessibilityLabel={t("Endereço do servidor")} placeholder="feito.exemplo.com" autoFocus
          keyboardType="url" autoCapitalize="none" autoCorrect={false} textContentType="URL" returnKeyType="go"
          editable={!busy} onSubmitEditing={(event) => void check(event.nativeEvent.text)} />
        {!!failure && <Text accessibilityRole="alert" style={[styles.error, { color: colors.late }]}>{failure}</Text>}
        <Primary label={busy ? t("Procurando…") : t("Continuar")} busy={busy} disabled={!address.trim()} onPress={() => void check()} />
      </> : <>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{t("Entrar em {0}", [host])}</Text>
        <View style={[styles.found, { backgroundColor: colors.accentSoft }]}>
          <SymbolView name="checkmark" size={14} weight="semibold" tintColor={colors.accentText} />
          <Text style={[styles.foundText, { color: colors.accentText }]}>
            {checked.version ? t("Feito {0} encontrado neste endereço", [checked.version]) : t("Feito encontrado neste endereço")}
          </Text>
        </View>
        {moved && <Text style={[styles.hint, { color: colors.text2 }]}>
          {t("Entre com a mesma conta. A cópia e a fila deste iPhone passam a sincronizar com o novo endereço.")}
        </Text>}
        <Field icon="envelope" value={email} onChangeText={(value) => { setEmail(value); setFailure(""); }}
          accessibilityLabel={t("E-mail")} placeholder={t("E-mail")} autoFocus={!email} keyboardType="email-address"
          textContentType="username" autoComplete="email" autoCapitalize="none" autoCorrect={false} returnKeyType="next"
          editable={!busy} submitBehavior="submit" onSubmitEditing={() => passwordField.current?.focus()} />
        <Field ref={passwordField} icon="lock" value={password} onChangeText={(value) => { setPassword(value); setFailure(""); }}
          accessibilityLabel={t("Senha")} placeholder={t("Senha")} autoFocus={!!email} textContentType="password"
          secureTextEntry returnKeyType="go" editable={!busy} onSubmitEditing={(event) => void signIn(event.nativeEvent.text)} />
        {!!failure && <Text accessibilityRole="alert" style={[styles.error, { color: colors.late }]}>{failure}</Text>}
        <Primary label={busy ? t("Conectando…") : t("Entrar")} busy={busy} disabled={!email.trim() || !password} onPress={() => void signIn()} />
        <Pressable onPress={() => { setChecked(undefined); setPassword(""); setFailure(""); }} disabled={busy} accessibilityRole="button"
          hitSlop={8} style={styles.backStep}>
          <Text style={[styles.backStepText, { color: colors.accentText }]}>{t("Trocar endereço")}</Text>
        </Pressable>
      </>}
    </ScrollView>
  );
}

export function Primary({ label, busy, disabled, onPress }: { label: string; busy: boolean; disabled: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} disabled={busy || disabled} accessibilityRole="button" accessibilityState={{ busy, disabled: busy || disabled }}
      style={({ pressed }) => [styles.primary, { backgroundColor: colors.accent, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }]}>
      {busy && <ActivityIndicator color={colors.onAccent} />}
      <Text style={[styles.primaryText, { color: colors.onAccent }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { gap: 24, paddingTop: 8, paddingBottom: 48 },
  lead: { paddingHorizontal: 4, fontFamily: fonts.text, fontSize: 14, lineHeight: 20 },
  tile: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  inUse: { fontFamily: fonts.semibold, fontSize: 12, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10, overflow: "hidden" },
  accountRow: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 12, minHeight: 56, borderTopWidth: 1 },
  accountText: { flex: 1, minWidth: 0, gap: 2 },
  accountName: { fontFamily: fonts.medium, fontSize: 16 },
  hint: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
  notice: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 10 },
  noticeHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  noticeTitle: { flex: 1, fontFamily: fonts.semibold, fontSize: 15 },
  noticeActions: { flexDirection: "row", flexWrap: "wrap", gap: 10, paddingTop: 2 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  connect: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 32, gap: 14 },
  step: { fontFamily: fonts.medium, fontSize: 13 },
  title: { fontFamily: fonts.title, fontSize: 26, lineHeight: 32 },
  found: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12 },
  foundText: { flex: 1, fontFamily: fonts.medium, fontSize: 14 },
  error: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
  primary: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", minHeight: 48, borderRadius: 24, marginTop: 4 },
  primaryText: { fontFamily: fonts.semibold, fontSize: 16 },
  backStep: { alignSelf: "center", minHeight: 44, justifyContent: "center" },
  backStepText: { fontFamily: fonts.medium, fontSize: 15 },
});
