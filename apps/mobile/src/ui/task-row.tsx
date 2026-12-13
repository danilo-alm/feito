import { ContextMenu, RNHostView } from "@expo/ui/swift-ui";
import * as Haptics from "expo-haptics";
import { SymbolView } from "expo-symbols";
import { memo, useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import type { TaskItem } from "@feito/core/types";
import { dueLabel, dueTone, formatTime, recurrenceLabel } from "@feito/ui/client/dates";
import { useApp } from "../app-context";
import { IconCheck, IconDay, IconInbox, IconRepeat } from "./icons";
import { NativeHost } from "./native-host";
import { useT } from "./i18n";
import { MarkdownExcerpt } from "./markdown";
import { TaskMenuItems } from "./task-menu";
import { fonts, priorityColor, useColors, useDueTone, type Colors } from "./theme";

type Props = {
  task: TaskItem;
  reference: string;
  /** Shows where the task lives, as Today does. */
  showOrigin?: boolean;
  /** Shows only the time of the due date, as the days of Upcoming do. */
  timeOnly?: boolean;
  first?: boolean;
  classic?: boolean;
  onOpen: (task: TaskItem) => void;
};

/** Ring sizes and fills of `.chk.p1`…`.chk.p4` in globals.css: thicker and filled for P1 and P2. */
function ringStyle(colors: Colors, priority: TaskItem["priority"]) {
  const color = priorityColor(colors, priority);
  const fill = priority === 1 ? color + "38" : priority === 2 ? color + "1F" : "transparent";
  return { borderColor: color, backgroundColor: fill, borderWidth: priority <= 2 ? 2.5 : priority === 3 ? 2 : 1.5 };
}

function Row({ task, reference, showOrigin, timeOnly, first, classic, onOpen, width }: Props & { width?: number }) {
  const app = useApp();
  const colors = useColors();
  const t = useT();
  const done = task.status === "completed";
  const [checking, setChecking] = useState(false);
  useEffect(() => setChecking(false), [task.status, task.revision]);
  const toneOf = useDueTone();
  const color = priorityColor(colors, task.priority);
  const due = timeOnly ? (task.dueTime ? formatTime(task.dueTime, app.timeFormat) : null)
    : dueLabel(task.dueDate, task.dueTime, reference, app.timeFormat);
  // The tone of the web's `.m-date.tone-*`, from the shared `dueTone`.
  const dueColor = toneOf(task.dueDate ? dueTone(task.dueDate, reference, !done && task.dueDate < reference) : "later").color;
  const level = task.priority < 4 ? t("prioridade {0}", [task.priority]) : t("sem prioridade");
  const label = `${done ? t("Reabrir") : t("Concluir")} “${task.title}”, ${level}`;
  const ticked = checking || done;
  const backgroundColor = classic ? colors.bg : colors.surface;
  const divider = { borderColor: colors.line };

  function toggle() {
    if (checking) return;
    if (done) { app.reopen(task); return; }
    setChecking(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    // The ring fills before the row leaves, as on the web.
    setTimeout(() => app.complete(task), 220);
  }

  const meta = !!(due || task.recurrence || (showOrigin && task.origin) || task.subtasks.total || task.labels.length);
  return (
    <View style={[styles.row, { backgroundColor, width }, divider, classic ? styles.classic : !first && styles.divider]}>
      <Pressable onPress={toggle} hitSlop={10} accessibilityRole="checkbox" accessibilityLabel={label}
        accessibilityState={{ checked: ticked }} style={styles.check}>
        <View style={[styles.ring, ringStyle(colors, task.priority), ticked && { backgroundColor: color, borderColor: color }]}>
          {ticked && <IconCheck size={12} color={backgroundColor} strokeWidth={3} />}
        </View>
      </Pressable>
      <Pressable onPress={() => onOpen(task)} style={({ pressed }) => [styles.body, pressed && { opacity: 0.6 }]}
        accessibilityRole="button" accessibilityHint={t("Abrir detalhes")}>
        <Text style={[styles.title, { color: done ? colors.text3 : colors.text },
          task.priority === 1 && !done && { fontFamily: fonts.semibold }, done && styles.struck]}>
          {task.title}
          {task.attachmentCount > 0 && (
            <Text style={[styles.metaText, { color: colors.text2 }]}
              accessibilityLabel={t(task.attachmentCount === 1 ? "1 anexo" : "{0} anexos", [task.attachmentCount])}>
              {`  📎︎ ${task.attachmentCount}`}
            </Text>
          )}
        </Text>
        {!!task.descriptionExcerpt && (
          <MarkdownExcerpt style={{ ...styles.description, color: colors.text2 }}>{task.descriptionExcerpt}</MarkdownExcerpt>
        )}
        {meta && (
          <View style={styles.meta}>
            {due && (
              <View style={styles.metaItem}>
                <IconDay day={Number(task.dueDate!.slice(8))} color={dueColor} />
                <Text style={[styles.metaText, styles.due, { color: dueColor }]}>{due}</Text>
              </View>
            )}
            {task.recurrence && (
              <View style={styles.metaItem}>
                <IconRepeat size={13} color={colors.text2} />
                <Text style={[styles.metaText, { color: colors.text2 }]}>{recurrenceLabel(task.recurrence)}</Text>
              </View>
            )}
            {task.subtasks.total > 0 && (
              <View style={styles.metaItem}>
                <SymbolView name="checklist" size={12} tintColor={colors.text2} />
                <Text style={[styles.metaText, { color: colors.text2 }]}>{task.subtasks.completed}/{task.subtasks.total}</Text>
              </View>
            )}
            {task.labels.map((item) => (
              <View key={item.id} style={styles.metaItem}>
                <SymbolView name="tag" size={11} tintColor={colors.text2} />
                <Text style={[styles.metaText, { color: colors.text2 }]}>{item.name}</Text>
              </View>
            ))}
            {showOrigin && task.origin && (
              <View style={styles.metaItem}>
                <IconInbox size={13} color={task.origin.isInbox ? colors.p3 : colors.text2} />
                <Text style={[styles.metaText, { color: colors.text2 }]} numberOfLines={1}>
                  {task.origin.isInbox ? t("Entrada") : task.origin.projectName}
                </Text>
              </View>
            )}
          </View>
        )}
      </Pressable>
    </View>
  );
}

/** A task in a list. Touching and holding it opens the system context menu with the task's actions. */
export const TaskRow = memo(function TaskRow(props: Props) {
  // The hosted row takes its size from its own content, so it gets the list's width explicitly.
  const [width, setWidth] = useState<number>();
  if (Platform.OS !== "ios") return <Row {...props} />;
  if (width === undefined) {
    return <View style={styles.host} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}><Row {...props} /></View>;
  }
  return (
    <View style={styles.host} onLayout={(event) => {
      const next = event.nativeEvent.layout.width;
      if (Math.abs(next - width) > 0.5) setWidth(next);
    }}>
    <NativeHost matchContents={{ vertical: true }} style={styles.host}>
      <ContextMenu>
        <ContextMenu.Items>
          <TaskMenuItems task={props.task} onOpen={() => props.onOpen(props.task)} />
        </ContextMenu.Items>
        <ContextMenu.Trigger>
          <RNHostView matchContents={{ vertical: true }}>
            <Row {...props} width={width} />
          </RNHostView>
        </ContextMenu.Trigger>
      </ContextMenu>
    </NativeHost>
    </View>
  );
});

const styles = StyleSheet.create({
  host: { alignSelf: "stretch" },
  row: { flexDirection: "row", gap: 12, padding: 12 },
  classic: { paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  check: { width: 24, height: 24, alignItems: "center", justifyContent: "center", marginTop: -1 },
  ring: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  body: { flex: 1, gap: 1 },
  title: { fontFamily: fonts.text, fontSize: 15, lineHeight: 21 },
  struck: { textDecorationLine: "line-through" },
  description: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18 },
  meta: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 4, marginTop: 4 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontFamily: fonts.text, fontSize: 12, lineHeight: 16 },
  due: { fontFamily: fonts.semibold },
});
