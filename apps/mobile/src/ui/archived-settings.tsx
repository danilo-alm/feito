import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Text } from "./text";
import type { ProjectSummary } from "@feito/core/types";
import { api } from "@feito/ui/client/api";
import { useQuery } from "@feito/ui/client/store";
import { useApp } from "../app-context";
import { refreshProjects } from "../screens/project";
import { useT } from "./i18n";
import { PillButton, SettingsGroup, SettingsRow } from "./settings-rows";
import { fonts, useColors, useProjectColor } from "./theme";

/** Projetos arquivados, as on the web's settings: each one can come back to the lists. */
export function ArchivedProjects() {
  const t = useT();
  const app = useApp();
  const colors = useColors();
  const projectColor = useProjectColor();
  const archived = useQuery<{ projects: ProjectSummary[] }>("archived", () => api.projects.list("archived"));
  const [busy, setBusy] = useState<string | null>(null);
  const projects = archived.data?.projects;

  const reactivate = async (project: ProjectSummary) => {
    setBusy(project.id);
    await app.run(() => api.projects.unarchive(project.id, project.revision),
      { success: t("Projeto reativado"), revalidate: refreshProjects });
    setBusy(null);
  };

  if (!projects) {
    return archived.error
      ? <Text style={[styles.message, { color: colors.late }]}>{t("Não foi possível carregar os projetos arquivados.")}</Text>
      : <ActivityIndicator color={colors.text2} style={styles.loading} />;
  }
  if (!projects.length) {
    return (
      <View style={[styles.empty, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <SymbolView name="archivebox" size={36} tintColor={colors.text3} />
        <Text style={[styles.emptyTitle, { color: colors.text }]}>{t("Nenhum projeto arquivado")}</Text>
        <Text style={[styles.message, { color: colors.text2 }]}>{t("Quando você arquivar um, ele aparece aqui.")}</Text>
      </View>
    );
  }
  return (
    <SettingsGroup footer={t("Somem da barra lateral e das listas. As tarefas ficam guardadas.")}>
      {projects.map((project, index) => (
        <SettingsRow key={project.id} first={index === 0} label={project.name}
          hint={project.activeCount === 1 ? t("1 tarefa") : t("{0} tarefas", [project.activeCount])}
          leading={<View style={styles.dotBox}><View style={[styles.dot, { backgroundColor: projectColor(project.color, index) }]} /></View>}
          control={<PillButton label={t("Reativar")} busy={busy === project.id} disabled={!!busy}
            accessibilityLabel={t("Reativar “{0}”", [project.name])} onPress={() => void reactivate(project)} />} />
      ))}
    </SettingsGroup>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: 32 },
  dotBox: { width: 32, alignItems: "center" },
  dot: { width: 12, height: 12, borderRadius: 6 },
  empty: { alignItems: "center", gap: 8, paddingVertical: 28, paddingHorizontal: 20, borderRadius: 12, borderWidth: 1 },
  emptyTitle: { fontFamily: fonts.semibold, fontSize: 15 },
  message: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18, textAlign: "center" },
});
