import { SymbolView } from "expo-symbols";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { referenceDate } from "@feito/core/domain/preferences";
import type { QueueEntry } from "@feito/core/product/queue-entries";
import type { WorkspaceStatus } from "@feito/ui/client/workspace";
import { commentTimeLabel } from "@feito/ui/client/dates";
import { translateMessage } from "@feito/ui/client/locale";
import { changeLabel, pendingLabel, targetLabels } from "@feito/ui/client/queue-labels";
import { useApp } from "../app-context";
import { workspace } from "../data/workspace";
import { useSettingsStack } from "../routes";
import { useT } from "./i18n";
import { confirm } from "./prompt";
import { PillButton, SettingsGroup, SettingsRow } from "./settings-rows";
import { Text } from "./text";
import { EmptyState } from "./page";
import { fonts, useColors } from "./theme";

/** The state of the open space's sync, in the words of the web's sync indicator. */
export const SYNC_LABELS: Record<WorkspaceStatus["sync"], string> = {
  local: "Espaço sem conta", syncing: "Sincronizando", current: "Sincronizado", offline: "Sem conexão",
  login: "Entre novamente para sincronizar", error: "Sincronização interrompida",
};

/** Whether the open space has something to show in the queue: changes waiting, or a sync that is not current. */
export function syncNeedsAttention(status: WorkspaceStatus) {
  return status.space.kind === "account" && (status.pending > 0 || status.sync === "offline" || status.sync === "login" || status.sync === "error");
}

/** A queue longer than this is cut: its end only changes once the start is sent. */
const MAX_ROWS = 200;

/**
 * The changes of the open account that have not reached the server yet, in the order they go, as the
 * web's `SyncQueue`: each with its state, and the one the server refused with a retry and a discard.
 */
export function SyncQueue() {
  const t = useT();
  const colors = useColors();
  const settings = useSettingsStack();
  const status = useSyncExternalStore(workspace.subscribe, workspace.getStatus);
  const [entries, setEntries] = useState<QueueEntry[]>();
  const [readFailed, setReadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const syncing = status.sync === "syncing";
  // A failure stands until the next attempt ends.
  const [failure, setFailure] = useState<{ id: string; reason?: string }>();
  useEffect(() => {
    if (!syncing) setFailure(status.blocked ? { id: status.blocked, reason: status.error } : undefined);
  }, [syncing, status.blocked, status.error]);

  useEffect(() => {
    let current = true;
    workspace.queue().then((next) => {
      if (!current) return;
      setEntries(next);
      setReadFailed(false);
    }, () => { if (current) setReadFailed(true); });
    // An older read that ends later does not replace the new one.
    return () => { current = false; };
  }, [status, attempt]);

  const retry = () => { void workspace.sync({ force: true }); };
  const discard = async (id: string) => {
    const ok = await confirm(t("Descartar a alteração rejeitada?"), t("A sincronização vai continuar com as outras alterações da fila."),
      t("Descartar alteração"), true);
    if (ok) await workspace.discardRejected(id).catch(() => undefined);
  };

  const login = status.sync === "login";
  const offline = status.sync === "offline";
  const error = !login && !status.blocked && !offline ? status.error : undefined;
  const sending = new Set(syncing ? status.sending : undefined);
  const hidden = entries ? entries.length - MAX_ROWS : 0;
  const label = [t(SYNC_LABELS[status.sync]), !!entries?.length && pendingLabel(entries.length)].filter(Boolean).join(" · ");

  return (
    <>
      <SettingsGroup>
        <SettingsRow first label={label} hint={offline ? t("O que você muda sem conexão espera aqui até ser enviado.") : undefined}
          leading={<View style={styles.dotBox}><View style={[styles.dot, {
            backgroundColor: status.sync === "current" && !status.pending ? colors.accent : status.sync === "error" || failure ? colors.late : colors.warn,
          }]} /></View>}
          control={login
            ? <PillButton label={t("Entrar novamente")} onPress={() => settings.push("Section", { section: "geral" })} />
            : status.space.kind === "account" && !failure
              ? <PillButton label={error ? t("Tentar de novo") : t("Sincronizar agora")} busy={syncing} onPress={retry} />
              : undefined} />
        {!!error && <Text accessibilityRole="alert" style={[styles.error, { color: colors.late }]}>{translateMessage(error)}</Text>}
      </SettingsGroup>

      {!entries ? (
        readFailed ? (
          <View style={styles.empty}>
            <Text accessibilityRole="alert" style={[styles.emptyTitle, { color: colors.text }]}>{t("Não foi possível ler a fila deste espaço.")}</Text>
            <PillButton label={t("Tentar de novo")} onPress={() => setAttempt((value) => value + 1)} />
          </View>
        ) : <ActivityIndicator style={styles.loading} color={colors.text2} />
      ) : entries.length === 0 ? (
        offline
          ? <EmptyState image="connection" title={t("Sem conexão com o servidor")}>{t("O que você muda sem conexão espera aqui até ser enviado.")}</EmptyState>
          : <EmptyState image="sync" title={t("Nenhuma alteração pendente.")}>{t("O que você muda sem conexão espera aqui até ser enviado.")}</EmptyState>
      ) : (
        <SettingsGroup title={t("Alterações pendentes")} footer={hidden > 0 ? t("Mais {0} na fila.", [hidden]) : undefined}>
          {entries.slice(0, MAX_ROWS).map((entry, index) => (
            <QueueRow key={entry.id} entry={entry} first={index === 0}
              state={sending.has(entry.id) ? "sending" : failure?.id === entry.id ? "failed" : "waiting"}
              failure={failure?.id === entry.id ? failure : undefined} busy={syncing}
              onRetry={retry} onDiscard={() => void discard(entry.id)} />
          ))}
        </SettingsGroup>
      )}
    </>
  );
}

function QueueRow({ entry, state, failure, first, busy, onRetry, onDiscard }: {
  entry: QueueEntry; state: "waiting" | "sending" | "failed"; failure?: { reason?: string }; first: boolean; busy: boolean;
  onRetry: () => void; onDiscard: () => void;
}) {
  const t = useT();
  const colors = useColors();
  const { timeFormat } = useApp();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const time = commentTimeLabel(entry.authoredAt, referenceDate(zone), zone, timeFormat);
  const stateLabel = state === "failed" ? t("Com erro") : state === "sending" ? t("Enviando") : t("Pendente");
  return (
    <View style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: colors.line }]}
      accessible={!failure} accessibilityLabel={failure ? undefined : `${entry.name ?? t(targetLabels[entry.target])}, ${changeLabel(entry)}, ${time}, ${stateLabel}`}>
      <View style={styles.line}>
        <SymbolView name={state === "failed" ? "exclamationmark.triangle" : state === "sending" ? "arrow.up.circle" : "clock"} size={18}
          tintColor={state === "failed" ? colors.late : colors.text2} />
        <View style={styles.text}>
          <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>{entry.name ?? t(targetLabels[entry.target])}</Text>
          <Text style={[styles.hint, { color: colors.text2 }]} numberOfLines={2}>{changeLabel(entry)} · {time}</Text>
        </View>
        <Text style={[styles.state, { color: state === "failed" ? colors.late : colors.text2 }]}>{stateLabel}</Text>
      </View>
      {failure && (
        <View style={styles.failure}>
          {!!failure.reason && <Text accessibilityRole="alert" style={[styles.hint, { color: colors.late }]}>{translateMessage(failure.reason)}</Text>}
          <Text style={[styles.hint, { color: colors.text2 }]}>{t("As próximas mudanças esperam por ela. Descartar restaura o valor do servidor.")}</Text>
          <View style={styles.actions}>
            <PillButton label={t("Tentar de novo")} busy={busy} onPress={onRetry} />
            <PillButton label={t("Descartar…")} disabled={busy} onPress={onDiscard} />
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  dotBox: { width: 32, alignItems: "center" },
  dot: { width: 10, height: 10, borderRadius: 5 },
  error: { paddingHorizontal: 16, paddingBottom: 12, fontFamily: fonts.text, fontSize: 13 },
  loading: { marginTop: 24 },
  empty: { alignItems: "center", gap: 8, paddingVertical: 32, paddingHorizontal: 24 },
  emptyTitle: { fontFamily: fonts.semibold, fontSize: 16, textAlign: "center" },
  row: { paddingVertical: 12, paddingHorizontal: 16, gap: 10 },
  line: { flexDirection: "row", alignItems: "center", gap: 12 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontFamily: fonts.semibold, fontSize: 15 },
  hint: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
  state: { fontFamily: fonts.medium, fontSize: 13 },
  failure: { gap: 6, paddingLeft: 30 },
  actions: { flexDirection: "row", gap: 8, paddingTop: 4 },
});
