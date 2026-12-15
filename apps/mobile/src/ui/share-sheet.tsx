import * as Clipboard from "expo-clipboard";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ProjectShare } from "@feito/core/types";
import { api, ApiFailure, errorMessage } from "@feito/ui/client/api";
import { useQuery } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { getServerSession } from "../data/server";
import { workspace } from "../data/workspace";
import { useT } from "./i18n";
import { PillButton, SettingsGroup, SettingsRow, Toggle } from "./settings-rows";
import { Text } from "./text";
import { fonts, useColors } from "./theme";

/** The public page of a shared project, on the server (`publicProjectPath` on the web). */
const publicUrl = (origin: string, token: string) => `${origin}/shared/${encodeURIComponent(token)}`;

/**
 * Compartilhar, as the web's `ShareMenu` on a phone: the project's public read-only link, turned on and
 * off here, with the link to copy or send. Only a server account can share; the local space says so.
 */
export function ShareSheet({ projectId, archived, open, onClose }: { projectId: string; archived: boolean; open: boolean; onClose: () => void }) {
  return (
    <Modal visible={open} presentationStyle="formSheet" animationType="slide" onRequestClose={onClose}>
      {open && <ShareBody projectId={projectId} archived={archived} onClose={onClose} />}
    </Modal>
  );
}

function ShareBody({ projectId, archived, onClose }: { projectId: string; archived: boolean; onClose: () => void }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const status = useSyncExternalStore(workspace.subscribe, workspace.getStatus);
  const origin = getServerSession()?.origin;
  const account = status.space.kind === "account";
  const unavailable = !account ? t("Conecte-se a um servidor para compartilhar este projeto.")
    : status.sync === "login" || !origin ? t("Entre novamente no servidor para compartilhar este projeto.") : undefined;
  const share = useQuery<ProjectShare>(unavailable ? null : `share:${origin}:${projectId}`, () => api.projects.share(projectId));
  const [busy, setBusy] = useState(false);
  const token = !archived && share.data?.enabled ? share.data.token : null;
  const shared = !!token;
  const url = token && origin ? publicUrl(origin, token) : "";

  const toggle = async () => {
    if (busy || archived || !share.data) return;
    setBusy(true);
    try {
      if (shared) {
        await api.projects.disableShare(projectId);
        share.mutate(() => ({ enabled: false, token: null }));
        app.toast(t("Link desativado. Quem tinha o link perde o acesso."));
      } else {
        const next = await api.projects.enableShare(projectId);
        share.mutate(() => next);
        app.toast(t("Link público ativado"));
      }
    } catch (error) {
      app.toast(error instanceof ApiFailure && error.code === "PROJECT_ARCHIVED"
        ? t("Projetos arquivados não podem ser compartilhados.") : errorMessage(error), { bad: true });
      void share.reload();
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    await Clipboard.setStringAsync(url);
    app.toast(t("Copiado"));
  };

  const pending = !unavailable && !archived && !share.data && (!share.error || share.loading);
  const statusText = unavailable ?? (archived ? t("Reative o projeto para compartilhar.")
    : share.error && !share.data ? errorMessage(share.error)
      : shared ? t("Ativado. Qualquer pessoa com o link pode ver este projeto.") : t("Desativado. Só você vê este projeto."));

  return (
    <View style={[styles.sheet, { backgroundColor: colors.bg, paddingBottom: insets.bottom }]}>
      <View style={styles.header}>
        <View style={styles.headerButton} />
        <Text accessibilityRole="header" style={[styles.headerTitle, { color: colors.text }]}>{t("Compartilhar")}</Text>
        <Pressable onPress={onClose} accessibilityRole="button" hitSlop={8} style={[styles.headerButton, styles.headerEnd]}>
          <Text style={[styles.headerAction, { color: colors.accentText }]}>{t("Concluir")}</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <SettingsGroup>
          <SettingsRow first label={t("Link público")} hint={pending ? undefined : statusText}
            leading={<View style={[styles.tile, { backgroundColor: shared ? colors.accentSoft : colors.surfaceSunken }]}>
              <SymbolView name="globe" size={18} tintColor={shared ? colors.accentText : colors.text2} />
            </View>}
            control={pending ? <ActivityIndicator color={colors.text2} />
              : !unavailable && <Toggle on={shared} label={t("Link público")} onChange={() => void toggle()}
                disabled={busy || archived || !share.data || share.loading || !!share.error} />} />
          {!unavailable && !archived && !!share.error && !share.loading && (
            <SettingsRow label={t("Não foi possível carregar.")} control={<PillButton label={t("Tentar de novo")} onPress={() => void share.reload()} />} />
          )}
        </SettingsGroup>

        {shared && (
          <View style={styles.link}>
            <View style={[styles.url, { backgroundColor: colors.surface, borderColor: colors.line }]}>
              <Text selectable numberOfLines={2} style={[styles.urlText, { color: colors.text }]} accessibilityLabel={t("Link do projeto")}>{url}</Text>
            </View>
            <View style={styles.actions}>
              <Action icon="square.and.arrow.up" label={t("Enviar…")} onPress={() => void Share.share({ url }).catch(() => undefined)} />
              <Action icon="doc.on.doc" label={t("Copiar link")} primary onPress={() => void copy()} />
            </View>
            <Pressable onPress={() => void Linking.openURL(url).catch(() =>
              app.toast(t("Não foi possível abrir a página pública no navegador."), { bad: true }))}
              accessibilityRole="link" style={styles.open}>
              <Text style={[styles.openText, { color: colors.accentText }]}>{t("Abrir página pública")}</Text>
              <SymbolView name="arrow.up.right" size={13} weight="semibold" tintColor={colors.accentText} />
            </Pressable>
          </View>
        )}

        <View style={styles.notes}>
          <Note icon="eye" text={t("Só leitura: quem abre vê seções, tarefas, descrições e etiquetas, sem entrar na sua conta.")} />
          <Note icon="link" text={t("Desativar invalida o link na hora. Ao ativar de novo, um link novo é gerado. Arquivar o projeto também desativa.")} />
        </View>
      </ScrollView>
    </View>
  );
}

function Action({ icon, label, primary, onPress }: { icon: SFSymbol; label: string; primary?: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      style={({ pressed }) => [styles.action, { backgroundColor: primary ? colors.accent : colors.surface, borderColor: primary ? colors.accent : colors.line,
        opacity: pressed ? 0.7 : 1 }]}>
      <SymbolView name={icon} size={17} tintColor={primary ? colors.onAccent : colors.text} />
      <Text style={[styles.actionText, { color: primary ? colors.onAccent : colors.text }]}>{label}</Text>
    </Pressable>
  );
}

function Note({ icon, text }: { icon: SFSymbol; text: string }) {
  const colors = useColors();
  return (
    <View style={styles.note}>
      <SymbolView name={icon} size={16} tintColor={colors.text2} style={styles.noteIcon} />
      <Text style={[styles.noteText, { color: colors.text2 }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 },
  headerButton: { minWidth: 80 },
  headerEnd: { alignItems: "flex-end" },
  headerTitle: { flex: 1, textAlign: "center", fontFamily: fonts.semibold, fontSize: 17 },
  headerAction: { fontFamily: fonts.semibold, fontSize: 17 },
  body: { padding: 16, gap: 20 },
  tile: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  link: { gap: 12 },
  url: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 },
  urlText: { fontFamily: fonts.text, fontSize: 14 },
  actions: { flexDirection: "row", gap: 10 },
  action: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 48, borderRadius: 24, borderWidth: 1 },
  actionText: { fontFamily: fonts.semibold, fontSize: 15 },
  open: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 6 },
  openText: { fontFamily: fonts.semibold, fontSize: 15 },
  notes: { gap: 12, paddingHorizontal: 4 },
  note: { flexDirection: "row", gap: 10 },
  noteIcon: { width: 18, height: 18, marginTop: 1 },
  noteText: { flex: 1, fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
});
