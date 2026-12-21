import * as Haptics from "expo-haptics";
import { useMemo, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { TreePlacement } from "@feito/ui/client/manual-order";
import { usePageScroll } from "./page";
import { useColors } from "./theme";

/** Height of each row: the rows of the list are all one line. */
export const REORDER_ROW = 48;
/** How long a still touch takes to pick a row up, as the task rows. */
const HOLD_MS = 300;
/** `--dur-base` and `--ease-out`, as the task rows open their space (`DropGap`). */
const GAP_MOTION = { duration: 200, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };

export type ReorderItem = { id: string; parentId: string | null; depth: number; content: ReactNode };

/** Where the dragged block may land: an index of the list and the placement it means (null: where it already is). */
type Plan = { targets: number[]; placements: (TreePlacement | null)[]; start: number; length: number };

/**
 * Rows of a list in manual order (projects in their tree, or labels) that a hold picks up and a drag moves among
 * its siblings, with its subprojects. The block follows the finger on the UI thread and the rows it passes
 * slide aside to open its space, as the tasks do; `.ins`, the accent line, marks where it lands; letting go
 * calls `onMove` with the placement of `manual-order.ts`. Elsewhere the same moves stay in the item's menu.
 * `style` is the card around the rows: it clips them to its corners, except while one is dragged, which may leave it.
 */
export function ReorderRows({ items, onMove, style }: {
  items: ReorderItem[]; onMove: (id: string, placement: TreePlacement) => void; style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const page = usePageScroll();
  const plans = useMemo(() => planMoves(items), [items]);
  const active = useSharedValue({ start: -1, length: 0 });
  const offset = useSharedValue(0);
  /** The index the block would be put before, or -1 where it stays. */
  const line = useSharedValue(-1);

  // The line sits at the top of the space the rows open: where the block lands once it has left its place.
  const lineStyle = useAnimatedStyle(() => {
    const { start, length } = active.value;
    const top = line.value > start ? line.value - length : line.value;
    return { opacity: line.value < 0 ? 0 : 1, transform: [{ translateY: Math.max(top, 0) * REORDER_ROW - 1 }] };
  });
  // Over what follows the card on the page too, or the next card would cover the dragged row.
  const cardStyle = useAnimatedStyle(() => {
    const dragging = active.value.start >= 0;
    return { overflow: dragging ? "visible" : "hidden", zIndex: dragging ? 2 : 0 };
  });
  return (
    <Animated.View style={[style, cardStyle]}>
      {items.map((item, index) => (
        <DragRow key={item.id} index={index} item={item} plan={plans.get(item.id)!} active={active} offset={offset} line={line}
          onLift={() => { page?.setScrollEnabled(false); void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); }}
          onTarget={() => void Haptics.selectionAsync()}
          onDrop={(target) => {
            page?.setScrollEnabled(true);
            const placement = target < 0 ? null : plans.get(item.id)!.placements[target];
            if (placement) {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onMove(item.id, placement);
            }
          }} />
      ))}
      <Animated.View pointerEvents="none" style={[styles.ins, { backgroundColor: colors.accent }, lineStyle]}>
        <View style={[styles.ring, { borderColor: colors.accent, backgroundColor: colors.bg }]} />
      </Animated.View>
    </Animated.View>
  );
}

function DragRow({ index, item, plan, active, offset, line, onLift, onTarget, onDrop }: {
  index: number; item: ReorderItem; plan: Plan;
  active: SharedValue<{ start: number; length: number }>; offset: SharedValue<number>; line: SharedValue<number>;
  onLift: () => void; onTarget: () => void; onDrop: (target: number) => void;
}) {
  const { surface } = useColors();
  const chosen = useSharedValue(-1);
  const pan = usePanGesture({
    activateAfterLongPress: HOLD_MS,
    onActivate: () => {
      active.value = { start: plan.start, length: plan.length };
      offset.value = 0;
      chosen.value = -1;
      line.value = -1;
      scheduleOnRN(onLift);
    },
    onUpdate: (event) => {
      offset.value = event.translationY;
      // The insertion point nearest to the middle of the block, among the places of its siblings.
      const centre = (plan.start + plan.length / 2) * REORDER_ROW + event.translationY;
      let best = 0;
      for (let k = 1; k < plan.targets.length; k += 1) {
        if (Math.abs(plan.targets[k]! * REORDER_ROW - centre) < Math.abs(plan.targets[best]! * REORDER_ROW - centre)) best = k;
      }
      if (best !== chosen.value) {
        chosen.value = best;
        line.value = plan.placements[best] ? plan.targets[best]! : -1;
        scheduleOnRN(onTarget);
      }
    },
    onDeactivate: () => {
      const target = chosen.value;
      scheduleOnRN(onDrop, target);
    },
    onFinalize: () => {
      if (active.value.start === plan.start) active.value = { start: -1, length: 0 };
      offset.value = 0;
      line.value = -1;
    },
  });
  const style = useAnimatedStyle(() => {
    const { start, length } = active.value;
    const lifted = index >= start && index < start + length;
    // The rows between the block's place and where it would land move over by its height, up when it goes
    // down and down when it goes up; once it is let go they stand still, for the list takes its new order.
    const to = line.value;
    const shift = start < 0 || to < 0 ? 0
      : to > start + length && index >= start + length && index < to ? -length * REORDER_ROW
      : to < start && index >= to && index < start ? length * REORDER_ROW : 0;
    return {
      zIndex: lifted ? 2 : 0,
      // Only the lifted rows need their own background; at rest it would cover the corners of the unclipped card.
      backgroundColor: lifted ? surface : "transparent",
      shadowOpacity: lifted ? 0.18 : 0,
      transform: [{ translateY: lifted ? offset.value : start < 0 ? 0 : withTiming(shift, GAP_MOTION) }, { scale: lifted ? 1.02 : 1 }],
    };
  });
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.row, { shadowColor: "#000" }, style]}>{item.content}</Animated.View>
    </GestureDetector>
  );
}

/**
 * For each item: its block (it and the rows of its subtree that follow it), the indices where the block may be
 * put among its siblings, and the placement each one means.
 */
function planMoves(items: ReorderItem[]) {
  const plans = new Map<string, Plan>();
  items.forEach((item, start) => {
    let length = 1;
    while (start + length < items.length && items[start + length]!.depth > item.depth) length += 1;
    const siblings = items.flatMap((other, at) => other.parentId === item.parentId && other.depth === item.depth ? [at] : []);
    const ends = siblings.map((at) => {
      let end = at + 1;
      while (end < items.length && items[end]!.depth > item.depth) end += 1;
      return end;
    });
    const targets: number[] = [];
    const placements: (TreePlacement | null)[] = [];
    siblings.forEach((at) => {
      targets.push(at);
      // Before itself or right after its own block, it stays where it is.
      placements.push(at === start || at === start + length ? null : { parentId: item.parentId, beforeId: items[at]!.id });
    });
    const last = siblings[siblings.length - 1]!;
    targets.push(ends[ends.length - 1]!);
    placements.push(last === start ? null : { parentId: item.parentId, afterId: items[last]!.id });
    plans.set(item.id, { targets, placements, start, length });
  });
  return plans;
}

const styles = StyleSheet.create({
  row: { height: REORDER_ROW, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } },
  ins: { position: "absolute", left: 14, right: 14, top: 0, height: 2, borderRadius: 1, zIndex: 3 },
  ring: { position: "absolute", left: -6, top: -4, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
});
