import { Button, HStack, Image, Menu, Text as SwiftText } from "@expo/ui/swift-ui";
import { background, buttonStyle, disabled, font, foregroundStyle, frame, padding, shapes } from "@expo/ui/swift-ui/modifiers";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "./text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type {
  ImportCounts, ImportPreview, RestoreDestination, RestoreMode, RestorePreferences, SourceImportPreview,
} from "@feito/core/types";
import { importSources, type ImportSource } from "@feito/core/domain/import-sources";
import { api, ApiFailure, errorMessage } from "@feito/ui/client/api";
import { translateMessage } from "@feito/ui/client/locale";
import { invalidate } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { pickFiles, shareBackup, type PickedFile } from "../data/portability";
import { useT } from "./i18n";
import { NativeHost } from "./native-host";
import { PillButton, Segmented, SettingsGroup, SettingsRow } from "./settings-rows";
import { fonts, useColors } from "./theme";

type T = ReturnType<typeof useT>;

/** Backup e importação: what the space holds, the backup out and back in, and imports from other apps. */
export function DataSettings() {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const [exporting, setExporting] = useState(false);
  const [restore, setRestore] = useState<PickedFile | null>(null);
  const [source, setSource] = useState<{ source: ImportSource; files: PickedFile[] } | null>(null);
  const nav = app.nav;
  const projects = nav?.projects.length ?? 0;
  const tasks = (nav?.inbox.activeCount ?? 0) + (nav?.projects.reduce((sum, project) => sum + project.activeCount, 0) ?? 0);
  const labels = nav?.labels.length ?? 0;

  const exportBackup = async () => {
    setExporting(true);
    await app.run(shareBackup, { success: (name) => name ? t("Backup “{0}” compartilhado", [name]) : "" });
    setExporting(false);
  };
  const chooseBackup = async () => {
    const [file] = await app.run(() => pickFiles(["application/json", "application/zip"])) ?? [];
    if (file) setRestore(file);
  };
  const chooseSource = async (picked: ImportSource) => {
    const files = await app.run(() => pickFiles(["text/csv", "text/comma-separated-values", "public.comma-separated-values-text"], true)) ?? [];
    if (files.length) setSource({ source: picked, files });
  };

  return (
    <>
      <SettingsGroup title={t("Dados deste espaço")}
        footer={nav?.archivedCount ? (nav.archivedCount === 1 ? t("E 1 projeto arquivado.") : t("E {0} projetos arquivados.", [nav.archivedCount])) : undefined}>
        <View style={styles.stats}>
          <Stat value={projects} label={projects === 1 ? t("projeto") : t("projetos")} />
          <Stat value={tasks} label={tasks === 1 ? t("tarefa aberta") : t("tarefas abertas")} divider />
          <Stat value={labels} label={labels === 1 ? t("etiqueta") : t("etiquetas")} divider />
        </View>
      </SettingsGroup>
      <SettingsGroup title={t("Backup")}
        footer={t("Exportar abre a folha de compartilhamento do iOS (Salvar em Arquivos, AirDrop…). Escolher abre o app Arquivos. Guarde em local privado.")}>
        <SettingsRow first icon="square.and.arrow.up" label={t("Exportar backup")} hint={t("As tarefas num arquivo do Feito.")}
          control={<PillButton label={t("Exportar")} busy={exporting} onPress={() => void exportBackup()} />} />
        <SettingsRow icon="square.and.arrow.down" label={t("Restaurar backup")}
          hint={t("Junta um arquivo do Feito a este espaço ou substitui o que há nele.")}
          control={<PillButton label={t("Escolher")} onPress={() => void chooseBackup()} />} />
      </SettingsGroup>
      <SettingsGroup title={t("De outro app")} footer={t("O botão mostra os apps que o Feito sabe ler.")}>
        <SettingsRow first icon="arrow.triangle.2.circlepath" label={t("Importar de outro app")}
          hint={t("Os projetos do arquivo entram como projetos novos.")}
          control={(
            <NativeHost matchContents>
              <Menu modifiers={[buttonStyle("plain")]} label={(
                <HStack spacing={4} modifiers={[padding({ horizontal: 14 }), frame({ height: 34 }), background(colors.accentSoft, shapes.capsule())]}>
                  <SwiftText modifiers={[font({ family: "Inter", weight: "semibold", size: 14 }), foregroundStyle(colors.accentText)]}>{t("Escolher app")}</SwiftText>
                  <Image systemName="chevron.up.chevron.down" size={11} modifiers={[foregroundStyle(colors.accentText)]} />
                </HStack>
              )}>
                {importSources.map((item) => (
                  <Button key={item.id} label={`${item.name} · ${t(item.fileKind)}`} onPress={() => void chooseSource(item)} />
                ))}
                <Button label={t("Outros apps em breve")} modifiers={[disabled(true)]} onPress={() => undefined} />
              </Menu>
            </NativeHost>
          )} />
      </SettingsGroup>
      <Modal visible={!!restore} presentationStyle="formSheet" animationType="slide" onRequestClose={() => setRestore(null)}>
        {restore && <RestoreSheet file={restore} onClose={() => setRestore(null)} />}
      </Modal>
      <Modal visible={!!source} presentationStyle="formSheet" animationType="slide" onRequestClose={() => setSource(null)}>
        {source && <SourceSheet source={source.source} files={source.files} onClose={() => setSource(null)} />}
      </Modal>
    </>
  );
}

function Stat({ value, label, divider }: { value: number; label: string; divider?: boolean }) {
  const colors = useColors();
  return (
    <View style={[styles.stat, divider && { borderLeftWidth: 1, borderLeftColor: colors.line }]}>
      <Text style={[styles.statValue, { color: colors.text }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: colors.text2 }]}>{label}</Text>
    </View>
  );
}

function countsLine(counts: ImportCounts, t: T) {
  return [
    counts.projects === 1 ? t("1 projeto") : t("{0} projetos", [counts.projects]),
    counts.tasks === 1 ? t("1 tarefa") : t("{0} tarefas", [counts.tasks]),
    counts.labels === 1 ? t("1 etiqueta") : t("{0} etiquetas", [counts.labels]),
  ].join(" · ");
}

/** What replacing removes, in a sentence, as `replaceLoss` on the web. */
function replaceLoss({ projects, tasks, attachments, sharedProjects }: RestoreDestination, t: T) {
  const parts = [t("Apaga {0} projetos e {1} tarefas deste espaço, com comentários e histórico.", [projects, tasks])];
  if (attachments) parts.push(t("Os {0} anexos também são apagados.", [attachments]));
  if (sharedProjects) parts.push(t("Os links públicos de {0} projetos param de funcionar.", [sharedProjects]));
  parts.push(t("Não dá para desfazer."));
  return parts.join(" ");
}

/** The sheet over Backup e importação: the file, how to restore it, and the action. */
function RestoreSheet({ file, onClose }: { file: PickedFile; onClose: () => void }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const [operationId] = useState(() => crypto.randomUUID());
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(true);
  const [mode, setMode] = useState<RestoreMode>("merge");
  const [preferences, setPreferences] = useState<RestorePreferences>("current");
  useEffect(() => {
    let current = true;
    api.portability.preview(file.bytes, operationId).then((next) => { if (current) setPreview(next); }, (error: unknown) => {
      if (!current) return;
      if (error instanceof ApiFailure && error.code === "IMPORT_INVALID") {
        setPreview({ schemaVersion: null, counts: null, errors: (error.details?.errors as ImportPreview["errors"]) ?? [], previewToken: null, expiresAt: null,
          destination: { empty: true, projects: 0, tasks: 0, attachments: 0, sharedProjects: 0, matchingLabels: 0 } });
      } else setFailure(errorMessage(error));
    }).finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
  }, [file, operationId]);

  const destination = preview?.destination;
  const action = !destination || destination.empty ? t("Restaurar") : mode === "merge" ? t("Juntar") : t("Substituir");
  const confirm = async () => {
    if (!preview?.previewToken || !destination) return;
    const options = destination.empty ? { mode: "merge" as const, preferences: "backup" as const }
      : { mode, preferences: mode === "replace" ? "backup" as const : preferences };
    setBusy(true);
    setFailure("");
    try {
      await api.portability.confirm(file.bytes, preview.previewToken, operationId, options);
      app.toast(t("Backup restaurado"));
      void invalidate(() => true);
      onClose();
    } catch (error) {
      setFailure(error instanceof ApiFailure && error.code === "NETWORK_ERROR"
        ? t("A conexão caiu durante a importação. Verifique o resultado antes de tentar de novo.")
        : error instanceof ApiFailure && error.code === "PREVIEW_EXPIRED" ? t("A prévia expirou. Escolha o arquivo de novo.") : errorMessage(error));
      setBusy(false);
    }
  };

  return (
    <Sheet title={preview && !preview.counts ? t("Não deu para ler o arquivo") : t("Restaurar este backup?")}
      footer={<SheetActions cancel={onClose} action={action} danger={!destination?.empty && mode === "replace"} busy={busy}
        disabled={!preview?.previewToken} onAction={() => void confirm()} />}>
      <FileCard name={file.name} detail={preview?.counts ? countsLine(preview.counts, t) : busy ? t("Lendo arquivo…") : undefined} />
      {preview?.errors.slice(0, 6).map((item) => (
        <Text key={item.path + item.message} style={[styles.error, { color: colors.late }]}>
          {item.path ? `${item.path}: ` : ""}{translateMessage(item.message)}
        </Text>
      ))}
      {preview?.previewToken && destination && !destination.empty && (
        <>
          <SettingsGroup title={t("Este espaço não está vazio")}>
            <Choice first on={mode === "merge"} label={t("Juntar a este espaço")} hint={t("Mantém o que existe e acrescenta o backup.")}
              onPress={() => setMode("merge")} />
            <Choice on={mode === "replace"} label={t("Substituir este espaço")} hint={replaceLoss(destination, t)}
              onPress={() => setMode("replace")} />
          </SettingsGroup>
          {mode === "merge" && (
            <View style={styles.section}>
              <Text style={[styles.heading, { color: colors.text2 }]}>{t("Preferências").toUpperCase()}</Text>
              <Segmented<RestorePreferences> label={t("Preferências")} value={preferences} onChange={setPreferences}
                options={[{ value: "current", label: t("Manter as atuais") }, { value: "backup", label: t("Usar as do backup") }]} />
            </View>
          )}
        </>
      )}
      {!!failure && <Text accessibilityRole="alert" style={[styles.error, { color: colors.late }]}>{translateMessage(failure)}</Text>}
    </Sheet>
  );
}

/** The review of files from another app before they come in, as `ImportFlow` on the web. */
function SourceSheet({ source, files, onClose }: { source: ImportSource; files: PickedFile[]; onClose: () => void }) {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const [operationId] = useState(() => crypto.randomUUID());
  const [body] = useState(() => new TextEncoder().encode(JSON.stringify({
    files: files.map((file) => ({ name: file.name, content: new TextDecoder().decode(file.bytes) })),
  })) as Uint8Array<ArrayBuffer>);
  const [preview, setPreview] = useState<SourceImportPreview | null>(null);
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let current = true;
    api.portability.sourcePreview(source.id, body, operationId).then((next) => { if (current) setPreview(next); },
      (error: unknown) => { if (current) setFailure(errorMessage(error)); }).finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
  }, [source, body, operationId]);

  const confirm = async () => {
    if (!preview?.previewToken) return;
    setBusy(true);
    setFailure("");
    try {
      await api.portability.sourceConfirm(source.id, body, preview.previewToken, operationId);
      app.toast(t("Importação concluída"));
      void invalidate(() => true);
      onClose();
    } catch (error) {
      setFailure(error instanceof ApiFailure && error.code === "PREVIEW_EXPIRED" ? t("A prévia expirou. Escolha os arquivos de novo.") : errorMessage(error));
      setBusy(false);
    }
  };

  const counts = preview?.counts;
  return (
    <Sheet title={preview && !counts ? t("Não deu para ler os arquivos") : t("Pronto para importar do {0}", [source.name])}
      footer={<SheetActions cancel={onClose} action={t("Importar")} busy={busy} disabled={!preview?.previewToken} onAction={() => void confirm()} />}>
      <FileCard name={files.length === 1 ? files[0].name : t("{0} arquivos", [files.length])}
        detail={counts ? countsLine(counts, t) : busy ? t("Lendo arquivos…") : undefined} />
      {counts && <Text style={[styles.note, { color: colors.text2 }]}>{t("Revise o que vai entrar. Nada mudou ainda.")}</Text>}
      {preview?.warnings.map((warning) => <Text key={warning} style={[styles.note, { color: colors.text2 }]}>{translateMessage(warning)}</Text>)}
      {preview?.errors.slice(0, 6).map((item) => (
        <Text key={item.path + item.message} style={[styles.error, { color: colors.late }]}>
          {item.path ? `${item.path}: ` : ""}{translateMessage(item.message)}
        </Text>
      ))}
      {!!failure && <Text accessibilityRole="alert" style={[styles.error, { color: colors.late }]}>{translateMessage(failure)}</Text>}
    </Sheet>
  );
}

function Sheet({ title, footer, children }: { title: string; footer: React.ReactNode; children: React.ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.sheet, { backgroundColor: colors.bg, paddingBottom: Math.max(insets.bottom, 16) }]}>
      <ScrollView contentContainerStyle={styles.sheetBody} showsVerticalScrollIndicator={false}>
        <Text accessibilityRole="header" style={[styles.sheetTitle, { color: colors.text }]}>{title}</Text>
        {children}
      </ScrollView>
      {footer}
    </View>
  );
}

function FileCard({ name, detail }: { name: string; detail?: string }) {
  const colors = useColors();
  return (
    <View style={[styles.file, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <View style={[styles.fileIcon, { backgroundColor: colors.accentSoft }]}>
        <SymbolView name="doc" size={18} tintColor={colors.accentText} />
      </View>
      <View style={styles.fileText}>
        <Text style={[styles.fileName, { color: colors.text }]} numberOfLines={1}>{name}</Text>
        {detail && <Text style={[styles.note, { color: colors.text2 }]}>{detail}</Text>}
      </View>
    </View>
  );
}

function Choice({ on, label, hint, first, onPress }: { on: boolean; label: string; hint: string; first?: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={label} accessibilityHint={hint}
      style={[styles.choice, !first && { borderTopWidth: 1, borderTopColor: colors.line }]}>
      <View style={[styles.radio, { borderColor: on ? colors.accent : colors.lineStrong, borderWidth: on ? 7 : 1.5 }]} />
      <View style={styles.fileText}>
        <Text style={[styles.choiceLabel, { color: colors.text }]}>{label}</Text>
        <Text style={[styles.note, { color: colors.text2 }]}>{hint}</Text>
      </View>
    </Pressable>
  );
}

function SheetActions({ cancel, action, onAction, busy, disabled: off, danger }: {
  cancel: () => void; action: string; onAction: () => void; busy: boolean; disabled: boolean; danger?: boolean;
}) {
  const t = useT();
  const colors = useColors();
  return (
    <View style={styles.actions}>
      <Pressable onPress={cancel} accessibilityRole="button" style={[styles.action, { backgroundColor: colors.surfaceSunken }]}>
        <Text style={[styles.actionLabel, { color: colors.text }]}>{t("Cancelar")}</Text>
      </Pressable>
      <Pressable onPress={onAction} disabled={busy || off} accessibilityRole="button" accessibilityState={{ disabled: busy || off, busy }}
        style={[styles.action, { backgroundColor: danger ? colors.late : colors.accent, opacity: off && !busy ? 0.45 : 1 }]}>
        {busy ? <ActivityIndicator color={colors.onAccent} />
          : <Text style={[styles.actionLabel, { color: colors.onAccent }]}>{action}</Text>}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: "row" },
  stat: { flex: 1, alignItems: "center", gap: 2, paddingVertical: 14, paddingHorizontal: 4 },
  statValue: { fontFamily: fonts.title, fontSize: 24 },
  statLabel: { fontFamily: fonts.text, fontSize: 12 },
  sheet: { flex: 1 },
  sheetBody: { padding: 20, gap: 18 },
  sheetTitle: { fontFamily: fonts.title, fontSize: 22, paddingTop: 8 },
  file: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 12, borderWidth: 1 },
  fileIcon: { width: 36, height: 36, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  fileText: { flex: 1, gap: 2 },
  fileName: { fontFamily: fonts.semibold, fontSize: 14 },
  note: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
  error: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
  section: { gap: 8 },
  heading: { paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: 12, letterSpacing: 0.6 },
  choice: { flexDirection: "row", gap: 12, alignItems: "flex-start", paddingHorizontal: 14, paddingVertical: 12 },
  radio: { width: 22, height: 22, borderRadius: 11, marginTop: 1 },
  choiceLabel: { fontFamily: fonts.semibold, fontSize: 15 },
  actions: { flexDirection: "row", gap: 10, paddingHorizontal: 20, paddingTop: 8 },
  action: { flex: 1, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center" },
  actionLabel: { fontFamily: fonts.semibold, fontSize: 16 },
});
