import { Button, HStack, Image, Menu, Picker, Text as SwiftText } from "@expo/ui/swift-ui";
import { background, buttonStyle, font, foregroundStyle, frame, padding, pickerStyle, shapes, tag, tint } from "@expo/ui/swift-ui/modifiers";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./text";
import { ATTACHMENT_RETENTION_DAYS, type AttachmentRetentionDays, type AttachmentStorage, type StoredAttachment, type TaskAttachment } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { formatBytes } from "@feito/ui/client/attachments";
import { useQuery } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { openAttachment } from "../data/attachments";
import { refreshProjects } from "../screens/project";
import { useT } from "./i18n";
import { NativeHost } from "./native-host";
import { confirm } from "./prompt";
import { SettingsGroup, SettingsRow } from "./settings-rows";
import { fonts, useColors } from "./theme";

type T = ReturnType<typeof useT>;
const attachmentsLabel = (t: T, count: number) => count === 1 ? t("1 anexo") : t("{0} anexos", [count]);
const tasksLabel = (t: T, count: number) => count === 1 ? t("1 tarefa") : t("{0} tarefas", [count]);
const periodLabel = (t: T, days: AttachmentRetentionDays) => days === 365 ? t("1 ano") : t("{0} dias", [days]);
const ruleLabel = (t: T, days: AttachmentRetentionDays | null) =>
  days === null ? t("Nunca") : days === 365 ? t("1 ano após concluir") : t("{0} dias após concluir", [days]);

/** Armazenamento: the space the attachments take, the manual cleanup and the rule the server applies by itself. */
export function StorageSettings() {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const storage = useQuery<AttachmentStorage>("storage", api.storage.read);
  const [busy, setBusy] = useState(false);
  const data = storage.data;

  const setRule = async (days: AttachmentRetentionDays | null) => {
    if (busy || !data || days === data.retentionDays) return;
    setBusy(true);
    try {
      if (days !== null) {
        const due = await app.run(() => api.storage.previewRemoval(days));
        if (!due) return;
        if (due.count && !await confirm(t("Remover sozinho após {0}?", [periodLabel(t, days)]),
          t("{0} ({1}) já passaram do prazo e saem na próxima limpeza, em até uma hora. Não dá para desfazer.",
            [attachmentsLabel(t, due.count), formatBytes(due.bytes)]), t("Ativar"), true)) return;
      }
      await app.run(() => api.storage.setRetention(days));
      await storage.reload();
    } finally {
      setBusy(false);
    }
  };

  const free = async (days: AttachmentRetentionDays) => {
    if (busy) return;
    setBusy(true);
    try {
      const due = await app.run(() => api.storage.previewRemoval(days));
      if (!due) return;
      if (!due.count) { app.toast(t("Nenhum anexo neste prazo.")); return; }
      if (!await confirm(t("Remover {0}?", [attachmentsLabel(t, due.count)]),
        t("{0} de {1}, {2}. As tarefas, os comentários e o histórico ficam. Não dá para desfazer.",
          [attachmentsLabel(t, due.count), tasksLabel(t, due.taskCount), formatBytes(due.bytes)]), t("Remover"), true)) return;
      const removed = await app.run(() => api.storage.remove(days), { revalidate: refreshProjects });
      if (!removed) return;
      app.toast(removed.count ? t("{0} removidos, {1} liberados", [attachmentsLabel(t, removed.count), formatBytes(removed.bytes)])
        : t("Nada mais estava no prazo."));
      await storage.reload();
    } finally {
      setBusy(false);
    }
  };

  if (!data) {
    return storage.error
      ? <Text style={[styles.hint, { color: colors.late }]}>{t("Não foi possível medir os anexos.")}</Text>
      : <ActivityIndicator color={colors.text2} style={styles.loading} />;
  }
  return (
    <>
      <Summary data={data} />
      <SettingsGroup title={t("Limpeza")}
        footer={t("Uma vez por dia. Reabrir a tarefa antes disso mantém os anexos. Recorrentes e arquivados ficam de fora.")}>
        <SettingsRow first label={t("Liberar espaço")} hint={t("Remove anexos de tarefas concluídas. Você vê o que sai antes.")}
          control={(
            <NativeHost matchContents>
              <Menu modifiers={[buttonStyle("plain")]} label={(
                <HStack modifiers={[padding({ horizontal: 14 }), frame({ height: 34 }), background(colors.accentSoft, shapes.capsule())]}>
                  <SwiftText modifiers={[font({ family: "Inter", weight: "semibold", size: 14 }), foregroundStyle(colors.accentText)]}>{t("Revisar…")}</SwiftText>
                </HStack>
              )}>
                {ATTACHMENT_RETENTION_DAYS.map((days) => (
                  <Button key={days} label={t("Concluídas há mais de {0}", [periodLabel(t, days)])} onPress={() => void free(days)} />
                ))}
              </Menu>
            </NativeHost>
          )} />
        <SettingsRow label={t("Remover sozinho")} control={(
          <NativeHost matchContents>
            <Picker selection={data.retentionDays === null ? "never" : String(data.retentionDays)} modifiers={[pickerStyle("menu"), tint(colors.text2)]}
              onSelectionChange={(value: string) => void setRule(value === "never" ? null : Number(value) as AttachmentRetentionDays)}>
              {[null, ...ATTACHMENT_RETENTION_DAYS].map((days) => (
                <SwiftText key={String(days)} modifiers={[tag(days === null ? "never" : String(days))]}>{ruleLabel(t, days)}</SwiftText>
              ))}
            </Picker>
          </NativeHost>
        )} />
      </SettingsGroup>
      {data.largest.length > 0 && (
        <SettingsGroup title={t("Maiores anexos")} footer={t("Toque para abrir com Quick Look.")}>
          {data.largest.map((item, index) => <LargeAttachment key={item.id} item={item} first={index === 0} />)}
        </SettingsGroup>
      )}
    </>
  );
}

function Summary({ data }: { data: AttachmentStorage }) {
  const t = useT();
  const colors = useColors();
  const parts = [
    { key: "open", label: t("Tarefas abertas"), bytes: data.open, color: colors.accent },
    { key: "completed", label: t("Tarefas concluídas"), bytes: data.completed, color: colors.warn },
    { key: "archived", label: t("Projetos arquivados"), bytes: data.archived, color: colors.text3 },
  ];
  const description = parts.map(({ label, bytes }) => t("{0}: {1}", [label, formatBytes(bytes)])).join(", ");
  return (
    <View style={[styles.summary, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <View style={styles.total}>
        <Text style={[styles.totalValue, { color: colors.text }]}>{formatBytes(data.bytes)}</Text>
        <Text style={[styles.hint, { color: colors.text2 }]}>
          {data.count ? t("{0} em {1}", [attachmentsLabel(t, data.count), tasksLabel(t, data.taskCount)]) : t("Nenhum anexo nesta conta.")}
        </Text>
      </View>
      {data.bytes > 0 && (
        <View style={styles.bar} accessibilityRole="image" accessibilityLabel={description}>
          {parts.filter((part) => part.bytes > 0).map((part) => (
            <View key={part.key} style={{ flex: part.bytes, backgroundColor: part.color }} />
          ))}
        </View>
      )}
      <View style={styles.legend}>
        {parts.map((part) => (
          <View key={part.key} style={styles.legendRow}>
            <View style={[styles.legendDot, { backgroundColor: part.color }]} />
            <Text style={[styles.legendLabel, { color: colors.text }]}>{part.label}</Text>
            <Text style={[styles.legendValue, { color: colors.text }]}>{formatBytes(part.bytes)}</Text>
          </View>
        ))}
      </View>
      {data.measuring > 0 && (
        <Text style={[styles.hint, { color: colors.text2 }]}>
          {t("Ainda medindo {0}. Os totais mudam em alguns minutos.", [attachmentsLabel(t, data.measuring)])}
        </Text>
      )}
    </View>
  );
}

const KIND_ICONS: [RegExp, SFSymbol][] = [
  [/\.(jpe?g|png|gif|heic|webp|svg)$/i, "photo"],
  [/\.(m4a|mp3|wav|aac|ogg|caf)$/i, "waveform"],
  [/\.(mp4|mov|m4v|webm)$/i, "film"],
];

function LargeAttachment({ item, first }: { item: StoredAttachment; first: boolean }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const icon = KIND_ICONS.find(([pattern]) => pattern.test(item.name))?.[1] ?? "doc";
  // Quick Look reads the file; the storage list has what the cache needs to fetch it.
  const open = () => void app.run(() => openAttachment({ id: item.id, taskId: item.taskId, name: item.name, size: item.size } as TaskAttachment));
  return (
    <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={`${item.name}, ${formatBytes(item.size)}`}
      style={({ pressed }) => [styles.file, !first && { borderTopWidth: 1, borderTopColor: colors.line }, pressed && { backgroundColor: colors.hover }]}>
      <View style={[styles.fileIcon, { backgroundColor: colors.surfaceSunken }]}>
        <SymbolView name={icon} size={18} tintColor={colors.text2} />
      </View>
      <View style={styles.fileText}>
        <Text style={[styles.fileName, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
        <Text style={[styles.hint, { color: colors.text2 }]} numberOfLines={1}>
          {item.completedAt ? t("{0} (concluída)", [item.taskTitle]) : item.taskTitle}
        </Text>
      </View>
      <Text style={[styles.size, { color: colors.text2 }]}>{formatBytes(item.size)}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: 32 },
  summary: { padding: 16, gap: 12, borderRadius: 12, borderWidth: 1 },
  total: { flexDirection: "row", alignItems: "baseline", gap: 8, flexWrap: "wrap" },
  totalValue: { fontFamily: fonts.title, fontSize: 30 },
  hint: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
  bar: { flexDirection: "row", height: 10, borderRadius: 5, overflow: "hidden", gap: 2 },
  legend: { gap: 6 },
  legendRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  legendDot: { width: 10, height: 10, borderRadius: 3 },
  legendLabel: { flex: 1, fontFamily: fonts.text, fontSize: 13 },
  legendValue: { fontFamily: fonts.semibold, fontSize: 13 },
  file: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10, minHeight: 56 },
  fileIcon: { width: 36, height: 36, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  fileText: { flex: 1, gap: 1 },
  fileName: { fontFamily: fonts.semibold, fontSize: 14 },
  size: { fontFamily: fonts.text, fontSize: 14 },
});
