import { useState, type ReactNode } from "react";
import { LayoutAnimation, Pressable, StyleSheet, Text, View } from "react-native";
import type { TaskItem } from "@feito/core/types";
import { useAmbience } from "@feito/ui/client/ambience";
import { IconChevronDown, IconPlus } from "./icons";
import { useT } from "./i18n";
import { TaskRow } from "./task-row";
import { fonts, useColors } from "./theme";

type Props = {
  title?: string;
  board?: boolean;
  tasks: TaskItem[];
  reference: string;
  showOrigin?: boolean;
  timeOnly?: boolean;
  addLabel?: string;
  empty?: ReactNode;
  /** Extra controls at the end of the heading, such as the section's menu. */
  aside?: ReactNode;
  onAdd?: () => void;
  onOpen: (task: TaskItem) => void;
};

/** A titled, collapsible group whose tasks sit in one card, as `.sec-h` and `.task-card` on the web. */
export function TaskGroup({ title, tasks, reference, showOrigin, timeOnly, addLabel, empty, aside, onAdd, onOpen, board }: Props) {
  const colors = useColors();
  const t = useT();
  const classic = useAmbience().face === "classic" && !board;
  const [open, setOpen] = useState(true);

  function toggle() {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen(!open);
  }

  const showCard = open && (tasks.length > 0 || !!onAdd);
  return (
    <View>
      {title !== undefined && (
        <View style={[styles.headerRow, classic && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.lineStrong }]}>
        <Pressable onPress={toggle} style={styles.header} accessibilityRole="button"
          accessibilityLabel={`${title}, ${tasks.length}`} accessibilityState={{ expanded: open }}
          accessibilityHint={open ? t("Recolher seção") : t("Expandir seção")}>
          <View style={{ transform: [{ rotate: open ? "0deg" : "-90deg" }] }}>
            <IconChevronDown size={14} color={colors.text2} strokeWidth={2.2} />
          </View>
          <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
          <View style={[styles.count, { backgroundColor: colors.accentSoft }]}>
            <Text style={[styles.countText, { color: colors.accentText }]}>{tasks.length}</Text>
          </View>
        </Pressable>
        {aside}
        </View>
      )}
      {open && tasks.length === 0 && empty}
      {showCard && (
        <View style={!classic && [styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          {tasks.map((task, index) => (
            <TaskRow key={task.id} task={task} reference={reference} showOrigin={showOrigin} timeOnly={timeOnly}
              first={index === 0} classic={classic} onOpen={onOpen} />
          ))}
          {onAdd && (
            <Pressable onPress={onAdd} accessibilityRole="button"
              style={({ pressed }) => [styles.add, classic && styles.classicAdd, !classic && tasks.length > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
                pressed && { backgroundColor: colors.hover }]}>
              <IconPlus size={16} color={colors.accentText} strokeWidth={2.4} />
              <Text style={[styles.addText, { color: colors.text2 }]}>{addLabel ?? t("Adicionar tarefa")}</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: "row", alignItems: "flex-end" },
  header: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 22, paddingBottom: 8, paddingHorizontal: 4 },
  title: { fontFamily: fonts.bold, fontSize: 14 },
  count: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: "center", justifyContent: "center" },
  countText: { fontFamily: fonts.semibold, fontSize: 11 },
  card: { borderWidth: 1, borderRadius: 14, overflow: "hidden" },
  add: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 13 },
  classicAdd: { paddingHorizontal: 4 },
  addText: { fontFamily: fonts.text, fontSize: 15 },
});
