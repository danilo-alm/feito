import * as Haptics from "expo-haptics";
import { SymbolView } from "expo-symbols";
import { memo, useEffect, useState, type ReactNode } from "react";
import { Animated, Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { requireNativeView } from "expo";
import { Text } from "./text";
import type { TaskItem } from "@feito/core/types";
import { daysBetween, dueLabel, formatTime, recurrenceLabel } from "@feito/ui/client/dates";
import { useApp } from "../app-context";
import { DatePickerSheet } from "./date-picker";
import { useTaskSchedule } from "./schedule-controls";
import { IconCheck, IconDay, IconInbox, IconRepeat } from "./icons";
import { useT } from "./i18n";
import { MarkdownExcerpt } from "./markdown";
import { pressSwallowed, useDragRow, useLeavingRow } from "./task-drag";
import { useTaskRowMenu, type NativeMenuItem } from "./task-menu";
import { fonts, priorityColor, useColors, type Colors, SIZES } from "./theme";

type Props = {
  task: TaskItem;
  reference: string;
  /** Shows where the task lives, as Today does. */
  showOrigin?: boolean;
  /** Shows only the time of the due date, as the days of Upcoming do. */
  timeOnly?: boolean;
  first?: boolean;
  classic?: boolean;
  /** The section the row is listed in, inside a `TaskDragProvider`: holding the row drags it. */
  sectionId?: string | null;
  /** How deep the row is among the subtasks shown under their task, as `.task.sub` on the web. */
  depth?: number;
  /** Folds or unfolds the subtasks listed under the row; without it the subtask count is only text. */
  subtasks?: { expanded: boolean; onToggle: () => void };
  onOpen: (task: TaskItem) => void;
};

/** Ring sizes and fills of `.chk.p1`…`.chk.p4` in globals.css: thicker and filled for P1 and P2. */
function ringStyle(colors: Colors, priority: TaskItem["priority"]) {
  const color = priorityColor(colors, priority);
  const fill = priority === 1 ? color + "38" : priority === 2 ? color + "1F" : "transparent";
  return { borderColor: color, backgroundColor: fill, borderWidth: priority <= 2 ? 2.5 : priority === 3 ? 2 : 1.5 };
}

function Row({ task, reference, showOrigin, timeOnly, first, classic, depth = 0, subtasks, onOpen, width }: Omit<Props, "sectionId"> & { width?: number }) {
  const app = useApp();
  const colors = useColors();
  const t = useT();
  const done = task.status === "completed";
  const [checking, setChecking] = useState(false);
  useEffect(() => setChecking(false), [task.status, task.revision]);
  const color = priorityColor(colors, task.priority);
  const due = timeOnly ? (task.dueTime ? formatTime(task.dueTime, app.timeFormat) : null)
    : dueLabel(task.dueDate, task.dueTime, reference, app.timeFormat);
  const days = task.dueDate ? daysBetween(reference, task.dueDate) : 0;
  const dueColor = days < 0 ? colors.late : days === 0 ? colors.accentText : colors.text2;
  const level = task.priority < 4 ? t("prioridade {0}", [task.priority]) : t("sem prioridade");
  const label = `${done ? t("Reabrir") : t("Concluir")} “${task.title}”, ${level}`;
  const ticked = checking || done;
  const backgroundColor = classic ? colors.bg : colors.surface;
  const divider = { borderColor: colors.line };

  function toggle() {
    if (checking || pressSwallowed()) return;
    if (done) { app.reopen(task); return; }
    setChecking(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    // The ring fills before the row leaves, as on the web.
    setTimeout(() => app.complete(task), 220);
  }

  const meta = !!(due || task.recurrence || (showOrigin && task.origin) || task.subtasks.total || task.labels.length);
  return (
    <View style={[styles.row, { backgroundColor, width }, divider, classic ? styles.classic : !first && styles.divider,
      depth > 0 && { paddingLeft: (classic ? 4 : SIZES.rowPad) + depth * SIZES.indent }]}>
      <Pressable onPress={toggle} hitSlop={10} accessibilityRole="checkbox" accessibilityLabel={label}
        accessibilityState={{ checked: ticked }} style={styles.check}>
        <View style={[styles.ring, ringStyle(colors, task.priority), ticked && { backgroundColor: color, borderColor: color }]}>
          {ticked && <IconCheck size={12} color={backgroundColor} strokeWidth={3} />}
        </View>
      </Pressable>
      <Pressable onPress={() => { if (!pressSwallowed()) onOpen(task); }} style={({ pressed }) => [styles.body, pressed && { opacity: 0.6 }]}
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
            {task.subtasks.total > 0 && (subtasks ? (
              <Pressable onPress={subtasks.onToggle} hitSlop={10} style={styles.metaItem} accessibilityRole="button"
                accessibilityState={{ expanded: subtasks.expanded }}
                accessibilityLabel={t(subtasks.expanded ? "Recolher subtarefas de “{0}”" : "Mostrar subtarefas de “{0}”", [task.title])}>
                <SymbolView name="checklist" size={12} tintColor={colors.text2} />
                <Text style={[styles.metaText, { color: colors.text2 }]}>{task.subtasks.completed}/{task.subtasks.total}</Text>
                <SymbolView name={subtasks.expanded ? "chevron.up" : "chevron.down"} size={9} tintColor={colors.text2} />
              </Pressable>
            ) : (
              <View style={styles.metaItem}>
                <SymbolView name="checklist" size={12} tintColor={colors.text2} />
                <Text style={[styles.metaText, { color: colors.text2 }]}>{task.subtasks.completed}/{task.subtasks.total}</Text>
              </View>
            ))}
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

/** The lifted copy of a row while it is dragged. */
export function TaskRowPreview(props: Omit<Props, "onOpen" | "sectionId"> & { width: number }) {
  const colors = useColors();
  return (
    <View style={[styles.preview, { borderColor: colors.lineStrong }]}>
      <Row {...props} first onOpen={() => undefined} />
    </View>
  );
}

type MenuEvent = { nativeEvent: { id: string } };
type PointEvent = { nativeEvent: { x: number; y: number; dropped?: boolean } };
/** `modules/task-row`: the system context menu and drag of the row, which share one touch. */
const NativeTaskRow = Platform.OS === "ios" ? requireNativeView<{
  menu: NativeMenuItem[];
  dragEnabled: boolean;
  onMenuAction: (event: MenuEvent) => void;
  onDragBegin: (event: PointEvent) => void;
  onDragMove: (event: PointEvent) => void;
  onDragEnd: (event: PointEvent) => void;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}>("FeitoTaskRow") : null;

/**
 * A task in a list. Touching and holding it lifts it and opens the system context menu with the task's
 * actions; inside a `TaskDragProvider`, moving the finger, before the menu opens or after, drags it instead.
 */
export const TaskRow = memo(function TaskRow(props: Props) {
  const drag = useDragRow(props.task, props.sectionId);
  const leaving = useLeavingRow(drag.dragging);
  const [picking, setPicking] = useState(false);
  const app = useApp();
  const t = useT();
  const { task, reference } = props;
  const schedule = useTaskSchedule(task);
  const { menu, onAction } = useTaskRowMenu(task, () => setPicking(true), () => props.onOpen(task));
  const native = drag.native;
  return (
    <Animated.View ref={drag.ref} collapsable={false} style={[styles.host, leaving]} {...drag.touch}>
      {NativeTaskRow ? (
        <NativeTaskRow menu={menu} dragEnabled={!!native && props.task.status === "active"} style={styles.host}
          onMenuAction={({ nativeEvent }) => onAction(nativeEvent.id)}
          onDragBegin={({ nativeEvent }) => native?.onDragBegin(nativeEvent)}
          onDragMove={({ nativeEvent }) => native?.onDragMove(nativeEvent)}
          onDragEnd={({ nativeEvent }) => native?.onDragEnd(nativeEvent, !!nativeEvent.dropped)}>
          <Row {...props} />
        </NativeTaskRow>
      ) : <Row {...props} />}
      {picking && (
        <DatePickerSheet label={t("Data")} value={task.dueDate} reference={reference} schedule={schedule}
          clearLabel={task.recurrence ? undefined : t("Sem vencimento")}
          onPick={(date) => { if (date !== task.dueDate) app.reschedule(task, date); }} onClose={() => setPicking(false)} />
      )}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  host: { alignSelf: "stretch" },
  preview: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  row: { flexDirection: "row", gap: SIZES.rowGap, padding: SIZES.rowPad },
  classic: { paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  check: { width: 24, height: 24, alignItems: "center", justifyContent: "center", marginTop: -1 },
  ring: { width: SIZES.check, height: SIZES.check, borderRadius: SIZES.check / 2, alignItems: "center", justifyContent: "center" },
  body: { flex: 1, gap: 1 },
  title: { fontFamily: fonts.text, fontSize: SIZES.taskTitle, lineHeight: SIZES.taskTitleLine },
  struck: { textDecorationLine: "line-through" },
  description: { fontFamily: fonts.text, fontSize: SIZES.taskDesc, lineHeight: SIZES.taskDescLine },
  meta: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 4, marginTop: 4 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontFamily: fonts.text, fontSize: SIZES.taskMeta, lineHeight: SIZES.taskMetaLine },
  due: { fontFamily: fonts.semibold },
});
