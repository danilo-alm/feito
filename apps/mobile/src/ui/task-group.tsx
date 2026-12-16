import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import { ScrollView } from "react-native-gesture-handler";
import { Text } from "./text";
import type { TaskItem } from "@feito/core/types";
import { toggleCollapsed, useCollapsedTasks } from "@feito/ui/client/collapsed-tasks";
import { maxOverviewDepth } from "@feito/ui/client/tree";
import { useAmbience } from "../data/ambience";
import { Collapse } from "./collapse";
import { GlassAddButton, GlassCapsule } from "./glass";
import { IconChevronDown, IconPlus } from "./icons";
import { useT } from "./i18n";
import { DropGap, useDropGroup } from "./task-drag";
import { TaskRow } from "./task-row";
import { fonts, useColors, withAlpha, SIZES } from "./theme";

type Props = {
  title?: string;
  board?: boolean;
  tasks: TaskItem[];
  reference: string;
  showOrigin?: boolean;
  timeOnly?: boolean;
  addLabel?: string;
  empty?: ReactNode;
  /** The section the group lists, inside a `TaskDragProvider`: tasks can be dragged in and out of it. */
  sectionId?: string | null;
  /** Extra controls at the end of the heading, such as the section's menu. */
  aside?: ReactNode;
  onAdd?: () => void;
  onOpen: (task: TaskItem) => void;
  /** The project's tasks by id: with it, each task's subtasks are listed under it, as in the web's List and Board. */
  tree?: ReadonlyMap<string, TaskItem>;
  /**
   * A board column of this height: the heading stays in place and the tasks scroll under it, as `.col-body` on the web.
   * `bottom` is the room left after the last task, above the tab bar.
   */
  column?: { height: number; bottom: number; scrollEnabled: boolean };
};

/** A titled, collapsible group whose tasks sit in one card, as `.sec-h` and `.task-card` on the web. */
export function TaskGroup({ title, tasks, reference, showOrigin, timeOnly, addLabel, empty, sectionId, aside, onAdd, onOpen, board, tree, column }: Props) {
  const collapsed = useCollapsedTasks();
  // A task and the subtasks under it, as `renderTaskBlock` on the web: down to the same depth, minus the folded ones.
  const shownChildren = (task: TaskItem, depth: number) =>
    tree && depth < maxOverviewDepth ? task.childIds.flatMap((id) => tree.get(id) ?? []) : [];
  const branch = (task: TaskItem, depth: number): { task: TaskItem; depth: number }[] => [
    { task, depth },
    ...collapsed.has(task.id) ? [] : shownChildren(task, depth).flatMap((child) => branch(child, depth + 1)),
  ];
  const colors = useColors();
  const t = useT();
  const classic = useAmbience().face === "classic" && !board;
  const [open, setOpen] = useState(true);

  const toggle = () => setOpen(!open);

  // In the cozy face the heading is a glass pill over the wallpaper, with a round + beside it; every group also
  // ends with its own "Adicionar tarefa", so a task can be added at the end without going back up.
  const pill = !classic && !board && title !== undefined;
  const addInCard = !!onAdd;
  const showCard = tasks.length > 0 || addInCard;
  const drop = useDropGroup(sectionId);
  const boardHeading = board && title !== undefined && (
    // A board column does not fold, as on the web: its heading is the name, the count, ⋯ and +.
    <View style={styles.pillRow}>
      <View style={styles.boardTitle} accessible accessibilityRole="header" accessibilityLabel={`${title}, ${tasks.length}`}>
        <Text style={[styles.pillTitle, { color: colors.text }]} numberOfLines={1}>{title}</Text>
        <View style={[styles.count, { backgroundColor: colors.accentSoft }]}>
          <Text style={[styles.countText, { color: colors.accentText }]}>{tasks.length}</Text>
        </View>
      </View>
      <View style={styles.grow} />
      {aside}
      {onAdd && <GlassAddButton label={addLabel ?? t("Adicionar tarefa")} onPress={onAdd} />}
    </View>
  );
  const body = (
      <Collapse open={open}>
      {tasks.length === 0 && empty}
      {/* A section with no card still opens a space for a task dropped into it. */}
      {!showCard && <DropGap sectionId={sectionId} beforeId={null} />}
      {showCard && (
        <View style={!classic && [styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          {tasks.map((task, index) => (
            <Fragment key={task.id}>
              <DropGap sectionId={sectionId} beforeId={task.id} />
              {branch(task, 0).map(({ task: item, depth }) => (
                <TaskRow key={item.id} task={item} reference={reference} showOrigin={showOrigin} timeOnly={timeOnly}
                  first={index === 0 && depth === 0} classic={classic} sectionId={depth === 0 ? sectionId : undefined} depth={depth}
                  subtasks={tree && shownChildren(item, depth).length ? { expanded: !collapsed.has(item.id), onToggle: () => toggleCollapsed(item.id) } : undefined}
                  onOpen={onOpen} />
              ))}
            </Fragment>
          ))}
          <DropGap sectionId={sectionId} beforeId={null} />
          {addInCard && (
            <Pressable onPress={onAdd} accessibilityRole="button"
              style={({ pressed }) => [styles.add, classic && styles.classicAdd, !classic && tasks.length > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
                pressed && { backgroundColor: colors.hover }]}>
              <IconPlus size={16} color={colors.accentText} strokeWidth={2.4} />
              <Text style={[styles.addText, { color: colors.text2 }]}>{addLabel ?? t("Adicionar tarefa")}</Text>
            </Pressable>
          )}
        </View>
      )}
      </Collapse>
  );
  if (board && column) {
    return (
      <View ref={drop} collapsable={false} style={column.height ? { height: column.height } : undefined}>
        {boardHeading}
        <ColumnBody bottom={column.bottom} scrollEnabled={column.scrollEnabled}>{body}</ColumnBody>
      </View>
    );
  }
  return (
    <View ref={drop} collapsable={false}>
      {pill && (
        <View style={styles.pillRow}>
          <Pressable onPress={toggle} accessibilityRole="button"
            accessibilityLabel={`${title}, ${tasks.length}`} accessibilityState={{ expanded: open }}
            accessibilityHint={open ? t("Recolher seção") : t("Expandir seção")}
            style={({ pressed }) => pressed && { opacity: 0.7 }}>
            <GlassCapsule style={styles.pill}>
              <Chevron open={open} />
              <Text style={[styles.pillTitle, { color: colors.text }]}>{title}</Text>
              <View style={[styles.count, { backgroundColor: colors.accentSoft }]}>
                <Text style={[styles.countText, { color: colors.accentText }]}>{tasks.length}</Text>
              </View>
            </GlassCapsule>
          </Pressable>
          <View style={styles.grow} />
          {aside}
          {onAdd && <GlassAddButton label={addLabel ?? t("Adicionar tarefa")} onPress={onAdd} />}
        </View>
      )}
      {boardHeading}
      {!pill && !board && title !== undefined && (
        <View style={[styles.headerRow, classic && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.lineStrong }]}>
        <Pressable onPress={toggle} style={styles.header} accessibilityRole="button"
          accessibilityLabel={`${title}, ${tasks.length}`} accessibilityState={{ expanded: open }}
          accessibilityHint={open ? t("Recolher seção") : t("Expandir seção")}>
          <Chevron open={open} />
          <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
          <View style={[styles.count, { backgroundColor: colors.accentSoft }]}>
            <Text style={[styles.countText, { color: colors.accentText }]}>{tasks.length}</Text>
          </View>
        </Pressable>
        {aside}
        </View>
      )}
      {body}
    </View>
  );
}

/**
 * The tasks of a board column, which scroll on their own under the heading. The scroll view is the gesture handler's,
 * so it takes the vertical swipe beside the board's sideways one; the plain one lost it to the rows, and the
 * last tasks stayed out of reach. Once scrolled, they fade into the
 * page's colour as they pass under it, as `.col-body[data-scrolled]` on the web, instead of being cut off.
 */
function ColumnBody({ bottom, scrollEnabled, children }: { bottom: number; scrollEnabled: boolean; children: ReactNode }) {
  const colors = useColors();
  const fade = useRef(new Animated.Value(0)).current;
  const scrolled = useRef(false);
  return (
    <View style={styles.columnBody}>
      <ScrollView showsVerticalScrollIndicator={false} scrollEnabled={scrollEnabled} scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: bottom }}
        onScroll={({ nativeEvent }) => {
          const next = nativeEvent.contentOffset.y > 1;
          if (next === scrolled.current) return;
          scrolled.current = next;
          // --dur-fast
          Animated.timing(fade, { toValue: next ? 1 : 0, duration: 120, useNativeDriver: true }).start();
        }}>
        {children}
      </ScrollView>
      <Animated.View pointerEvents="none" style={[styles.columnFade, { opacity: fade,
        experimental_backgroundImage: `linear-gradient(${colors.bg}, ${withAlpha(colors.bg, 0)})` }]} />
    </View>
  );
}

/** The arrow before a collapsible heading: down while open, turned to the side while folded, as `.sec-collapse` on the web. */
function Chevron({ open }: { open: boolean }) {
  const colors = useColors();
  const turn = useRef(new Animated.Value(open ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(turn, { toValue: open ? 1 : 0, duration: 180, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true }).start();
  }, [open, turn]);
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ["-90deg", "0deg"] });
  return (
    <Animated.View style={{ transform: [{ rotate }] }}>
      <IconChevronDown size={14} color={colors.text2} strokeWidth={2.2} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  columnBody: { flex: 1, minHeight: 0 },
  columnFade: { position: "absolute", top: 0, left: 0, right: 0, height: 28 },
  pillRow: { flexDirection: "row", alignItems: "center", gap: SIZES.sectionGap, paddingTop: SIZES.sectionTop, paddingBottom: SIZES.sectionBottom },
  pill: { gap: SIZES.sectionGap, paddingLeft: SIZES.pillPad, paddingRight: SIZES.pillPad },
  pillTitle: { fontFamily: fonts.bold, fontSize: SIZES.sectionTitle },
  grow: { flex: 1 },
  boardTitle: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 },
  headerRow: { flexDirection: "row", alignItems: "flex-end" },
  header: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 22, paddingBottom: 8, paddingHorizontal: 4 },
  title: { fontFamily: fonts.bold, fontSize: 14 },
  count: { minWidth: SIZES.count, height: SIZES.count, borderRadius: SIZES.count / 2, paddingHorizontal: 6, alignItems: "center", justifyContent: "center" },
  countText: { fontFamily: fonts.semibold, fontSize: 11 },
  card: { borderWidth: 1, borderRadius: SIZES.cardRadius, overflow: "hidden" },
  add: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: SIZES.addPad, paddingVertical: 13 },
  classicAdd: { paddingHorizontal: 4 },
  addText: { fontFamily: fonts.text, fontSize: 15 },
});
