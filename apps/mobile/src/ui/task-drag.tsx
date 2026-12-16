import * as Haptics from "expo-haptics";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Animated, Easing, Platform, StyleSheet, View, type GestureResponderEvent } from "react-native";
import type { ProjectPage, TaskItem } from "@feito/core/types";
import { isTemporaryTask, moveTask } from "@feito/ui/client/task-mutations";
import { resolveSlot, type Plan, type Slot } from "@feito/ui/client/tree";
import { useApp } from "../app-context";
import { useT } from "./i18n";
import { usePageScroll } from "./page";
import { useColors } from "./theme";

/**
 * Holding a task to move it, as `project-view.tsx` does by touch on the web. The row leaves its place and
 * the tasks open a space where it would land, moving apart as the finger goes; letting go moves it there.
 * Where it may land is decided by `resolveSlot`, the same rules as the web's. The haptic engine taps each
 * time the space moves on to another place, and on landing.
 *
 * On iOS the row is the native `TaskRowView`: the system lifts it, with its own tap, and opens its context
 * menu; moving the finger, before the menu opens or after, closes the menu and drags the row, and the
 * drag's position comes here. Elsewhere a still hold of `HOLD_MS` lifts the row and this module draws the
 * lifted copy itself.
 */

/** How long a still touch takes to lift the row where the system does not drag it. */
const HOLD_MS = 300;
/** Movement that still counts as a still touch, as `TouchSensor`'s tolerance on the web. */
const TOLERANCE = 8;
/** Distance from the top or the bottom of the page at which the page scrolls along, and its top speed. */
const EDGE = 90;
const SPEED = 14;
/** The page keeps this much of the list in view when it scrolls along. */
const KEEP = 100;
/** `--dur-base` and `--ease-out`, as `.drop-gap` opens and closes on the web. */
const GAP_MOTION = { duration: 200, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };

type Node = ComponentRef<typeof View>;
type Rect = { x: number; y: number; width: number; height: number };
type Point = { x: number; y: number };
type Row = { id: string; sectionId: string | null; rect: Rect };
type Group = { sectionId: string | null; rect: Rect };
type Active = {
  task: TaskItem;
  /** The row where it was, in the coordinates of the drag's layer. */
  origin: Rect;
  /** From the finger to the top of the row. */
  grab: number;
  /** Rows and groups where they stand once the row has left its place, before any space opens. */
  rows: Row[];
  groups: Group[];
  /** The layer and the page, in window coordinates, and the page's scroll when the drag began. */
  layer: Rect;
  viewport: { y: number; height: number };
  scroll: number;
  /** The system draws the lifted row, and the drag began by moving. */
  system: boolean;
  slot: Slot | null;
  plan: Plan | null;
  moved: boolean;
};

/** Where the space opens: before `beforeId` in the section, or at its end. */
export type Gap = { activeId: string; height: number; sectionId: string | null; beforeId: string | null; valid: boolean };

export type NativeDrag = {
  onDragBegin: (point: Point) => void;
  onDragMove: (point: Point) => void;
  onDragEnd: (point: Point, dropped: boolean) => void;
};

type Registry = {
  rows: Map<string, { node: Node; sectionId: string | null }>;
  groups: Map<string, { node: Node; sectionId: string | null }>;
  touch: (task: TaskItem) => {
    onTouchStart: (event: GestureResponderEvent) => void;
    onTouchMove: (event: GestureResponderEvent) => void;
    onTouchEnd: () => void;
    onTouchCancel: () => void;
  };
  native: (task: TaskItem) => NativeDrag;
};

const RegistryContext = createContext<Registry | null>(null);
const GapContext = createContext<Gap | null>(null);

// A release after a drag must not also open the task or tick it, as `swallowReleaseClick` on the web.
let swallowUntil = 0;
export const pressSwallowed = () => Date.now() < swallowUntil;

const keyOf = (sectionId: string | null) => sectionId ?? "none";

function measure(node: Node | null | undefined) {
  return new Promise<Rect | null>((resolve) => {
    if (!node) resolve(null);
    else node.measureInWindow((x, y, width, height) => resolve(width || height ? { x, y, width, height } : null));
  });
}

export function TaskDragProvider({ page, enabled, horizontal, onActiveChange, renderPreview, children }: {
  page: ProjectPage;
  enabled: boolean;
  /** The groups are the board's columns, side by side: the finger picks one by its position across. */
  horizontal?: boolean;
  onActiveChange?: (active: boolean) => void;
  renderPreview: (task: TaskItem, width: number) => ReactNode;
  children: ReactNode;
}) {
  const app = useApp();
  const t = useT();
  const scroll = usePageScroll();
  const layer = useRef<Node>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [gap, setGap] = useState<Gap | null>(null);
  const top = useRef(new Animated.Value(0)).current;
  const state = useRef<Active | null>(null);
  const finger = useRef<Point>({ x: 0, y: 0 });
  const touch = useRef<{ start: Point; timer?: ReturnType<typeof setTimeout>; task: TaskItem } | null>(null);
  const frame = useRef<number | undefined>(undefined);
  const latest = useRef({ page, enabled, horizontal, onActiveChange, scroll, app, t });
  latest.current = { page, enabled, horizontal, onActiveChange, scroll, app, t };

  // Where the finger is in the layer's coordinates, which the page's scrolling carries along.
  const inLayer = (drag: Active): Point => ({
    x: finger.current.x - drag.layer.x,
    y: finger.current.y - drag.layer.y + ((latest.current.scroll?.offset() ?? drag.scroll) - drag.scroll),
  });

  const update = () => {
    const drag = state.current;
    if (!drag) return;
    const at = inLayer(drag);
    top.setValue(at.y - drag.grab);
    const { page, horizontal } = latest.current;
    const groups = drag.groups;
    if (!groups.length) return;
    const distance = (group: Group) => horizontal
      ? Math.max(group.rect.x - at.x, at.x - (group.rect.x + group.rect.width), 0)
      : Math.max(group.rect.y - at.y, at.y - (group.rect.y + group.rect.height), 0);
    const group = groups.reduce((best, item) => distance(item) < distance(best) ? item : best);
    // Measured as if no space were open, so the place does not depend on the animation; a row is passed
    // once the lifted row's centre goes beyond the middle of the row and the space together, as on the web.
    const height = drag.origin.height;
    const centre = at.y - drag.grab + height / 2;
    const rows = drag.rows.filter((row) => row.sectionId === group.sectionId);
    const index = rows.filter((row) => row.rect.y + (row.rect.height + height) / 2 < centre).length;
    const collapsed = new Set(page.tasks.map((task) => task.id));
    const result = resolveSlot(page, drag.task.id, group.sectionId, index, 0, collapsed);
    if (!result) return;
    const changed = drag.slot?.sectionId !== result.slot.sectionId || drag.slot?.afterId !== result.slot.afterId;
    drag.slot = result.slot;
    drag.plan = result.plan;
    const others = drag.rows.filter((row) => row.sectionId === result.slot.sectionId);
    const after = result.slot.afterId ? others.findIndex((row) => row.id === result.slot.afterId) : -1;
    const next: Gap = {
      activeId: drag.task.id, height, sectionId: result.slot.sectionId,
      beforeId: others[after + 1]?.id ?? null, valid: result.plan?.valid !== false,
    };
    setGap((current) => current && current.sectionId === next.sectionId && current.beforeId === next.beforeId
      && current.valid === next.valid ? current : next);
    if (changed && drag.moved) void Haptics.selectionAsync();
  };

  // The page scrolls along while the finger rests near its top or its bottom.
  const follow = () => {
    frame.current = undefined;
    const drag = state.current;
    const page = latest.current.scroll;
    if (!drag || !page) return;
    const y = finger.current.y;
    const { y: viewTop, height } = drag.viewport;
    const speed = y < viewTop + EDGE ? -SPEED * (1 - Math.max(0, y - viewTop) / EDGE)
      : y > viewTop + height - EDGE ? SPEED * (1 - Math.max(0, viewTop + height - y) / EDGE) : 0;
    if (speed) {
      const offset = page.offset();
      const layerTop = drag.layer.y - (offset - drag.scroll);
      const room = speed < 0 ? layerTop < viewTop + KEEP : layerTop + drag.layer.height > viewTop + height - KEEP;
      if (room) {
        page.scrollTo(offset + speed);
        update();
      }
    }
    frame.current = requestAnimationFrame(follow);
  };

  const finish = (drop: boolean) => {
    const drag = state.current;
    state.current = null;
    touch.current = null;
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = undefined;
    latest.current.scroll?.setScrollEnabled(true);
    latest.current.onActiveChange?.(false);
    setActive(null);
    setGap(null);
    if (!drag || !drop || !drag.moved) return;
    swallowUntil = Date.now() + 500;
    const { app, t } = latest.current;
    const plan = drag.plan;
    if (!drag.slot) {
      app.toast(t("Arraste cancelado — a tarefa voltou ao lugar"));
      return;
    }
    if (!plan) return;
    if (!plan.valid) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      app.toast(t("Destino inválido: {0}. A tarefa voltou ao lugar.", [plan.message.toLowerCase()]), { bad: true });
      return;
    }
    if (isTemporaryTask(drag.task.id) || plan.steps.some((step) => step.type === "position"
      && [step.parentId, step.beforeId, step.afterId].some((id) => id && isTemporaryTask(id)))) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void app.run(() => moveTask(app.taskContext, drag.task, plan.steps));
  };

  const lift = async (task: TaskItem, system: boolean) => {
    const page = latest.current.scroll;
    const [origin, base, viewport] = await Promise.all([
      measure(registry.rows.get(task.id)?.node), measure(layer.current),
      page?.measure() ?? Promise.resolve({ y: 0, height: 0 }),
    ]);
    const [rows, groups] = await Promise.all([
      Promise.all(Array.from(registry.rows.entries(), async ([id, item]) => {
        const rect = await measure(item.node);
        return rect && { id, sectionId: item.sectionId, rect };
      })),
      Promise.all(Array.from(registry.groups.values(), async (group) => {
        const rect = await measure(group.node);
        return rect && { sectionId: group.sectionId, rect };
      })),
    ]);
    // The touch may have ended while the rows were being measured.
    if (touch.current?.task.id !== task.id || !origin || !base) return;
    const sectionId = registry.rows.get(task.id)?.sectionId ?? null;
    const { horizontal } = latest.current;
    // With the row gone from its place, what was below it moves up by its height: in its column on the board,
    // and down the whole page in the list.
    const below = (rect: Rect, rowSection: string | null) => rect.y > origin.y + 1 && (!horizontal || rowSection === sectionId);
    const close = (rect: Rect, rowSection: string | null): Rect => ({
      ...rect, x: rect.x - base.x, y: rect.y - base.y - (below(rect, rowSection) ? origin.height : 0),
    });
    const drag: Active = {
      task, origin: { ...origin, x: origin.x - base.x, y: origin.y - base.y }, grab: finger.current.y - origin.y,
      rows: rows.flatMap((item) => item && item.id !== task.id ? [{ ...item, rect: close(item.rect, item.sectionId) }] : [])
        .sort((a, b) => a.rect.y - b.rect.y),
      groups: groups.flatMap((item) => {
        if (!item) return [];
        const rect = close(item.rect, item.sectionId);
        return [{ ...item, rect: item.sectionId === sectionId ? { ...rect, height: rect.height - origin.height } : rect }];
      }),
      layer: base, viewport, scroll: page?.offset() ?? 0, system, slot: null, plan: null, moved: system,
    };
    state.current = drag;
    if (!system) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    latest.current.scroll?.setScrollEnabled(false);
    latest.current.onActiveChange?.(true);
    setActive(drag);
    update();
    frame.current = requestAnimationFrame(follow);
  };

  const registry = useMemo<Registry>(() => ({
    rows: new Map(),
    groups: new Map(),
    touch: (task) => ({
      onTouchStart: (event) => {
        if (!latest.current.enabled || event.nativeEvent.touches.length > 1 || task.status !== "active") return;
        const point = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY };
        finger.current = point;
        if (touch.current?.timer) clearTimeout(touch.current.timer);
        touch.current = { start: point, task, timer: setTimeout(() => void lift(task, false), HOLD_MS) };
      },
      onTouchMove: (event) => {
        const current = touch.current;
        if (!current || current.task.id !== task.id) return;
        finger.current = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY };
        const distance = Math.hypot(finger.current.x - current.start.x, finger.current.y - current.start.y);
        const drag = state.current;
        if (!drag) {
          // Moving before the hold is long enough is a scroll, not a drag.
          if (distance > TOLERANCE) {
            clearTimeout(current.timer);
            touch.current = null;
          }
          return;
        }
        if (distance > TOLERANCE) drag.moved = true;
        update();
      },
      onTouchEnd: () => {
        if (touch.current?.timer) clearTimeout(touch.current.timer);
        touch.current = null;
        if (state.current) finish(true);
      },
      onTouchCancel: () => {
        if (touch.current?.timer) clearTimeout(touch.current.timer);
        touch.current = null;
        if (state.current) finish(false);
      },
    }),
    native: (task) => ({
      onDragBegin: (point) => {
        if (!latest.current.enabled || task.status !== "active") return;
        finger.current = point;
        touch.current = { start: point, task };
        void lift(task, true);
      },
      onDragMove: (point) => {
        finger.current = point;
        update();
      },
      onDragEnd: (point, dropped) => {
        finger.current = point;
        if (state.current) {
          update();
          finish(dropped);
        }
        touch.current = null;
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);

  useEffect(() => () => {
    if (touch.current?.timer) clearTimeout(touch.current.timer);
    if (state.current) finish(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <RegistryContext.Provider value={registry}>
      <GapContext.Provider value={gap}>
        <View ref={layer} collapsable={false}>
          {children}
          {active && !active.system && (
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Animated.View style={[styles.lifted, { left: active.origin.x, width: active.origin.width,
                shadowColor: "#000", transform: [{ translateY: top }, { scale: 1.02 }] }]}>
                {renderPreview(active.task, active.origin.width)}
              </Animated.View>
            </View>
          )}
        </View>
      </GapContext.Provider>
    </RegistryContext.Provider>
  );
}

/**
 * Lets a row be dragged inside a `TaskDragProvider`; elsewhere it does nothing. On iOS `native` goes to the
 * native row, elsewhere `touch` to the row's view. `dragging` is true for the row that is being moved, which
 * leaves its place for the space that opens where it would land.
 */
export function useDragRow(task: TaskItem, sectionId: string | null | undefined) {
  const registry = useContext(RegistryContext);
  const gap = useContext(GapContext);
  const enabled = !!registry && sectionId !== undefined;
  const touch = useMemo(() => enabled && Platform.OS !== "ios" ? registry!.touch(task) : undefined, [enabled, registry, task]);
  const native = useMemo(() => enabled ? registry!.native(task) : undefined, [enabled, registry, task]);
  const ref = (node: Node | null) => {
    if (!registry || sectionId === undefined) return;
    if (node) registry.rows.set(task.id, { node, sectionId });
    else registry.rows.delete(task.id);
  };
  return { ref, touch, native, dragging: gap?.activeId === task.id ? gap.height : 0 };
}

/** Marks a section's group as a place to drop tasks in, by its position in the list or across the board. */
export function useDropGroup(sectionId: string | null | undefined) {
  const registry = useContext(RegistryContext);
  return (node: Node | null) => {
    if (!registry || sectionId === undefined) return;
    if (node) registry.groups.set(keyOf(sectionId), { node, sectionId });
    else registry.groups.delete(keyOf(sectionId));
  };
}

/**
 * `.drop-gap`: the space a section opens before `beforeId`, or at its end, for the task being dragged.
 * It grows and shrinks as the place moves, so the tasks around move apart and back together.
 */
export function DropGap({ sectionId, beforeId }: { sectionId: string | null | undefined; beforeId: string | null }) {
  const gap = useContext(GapContext);
  const colors = useColors();
  const open = !!gap && sectionId !== undefined && gap.sectionId === sectionId && gap.beforeId === beforeId;
  const height = useRef(new Animated.Value(0)).current;
  const size = gap?.height ?? 0;
  useEffect(() => {
    Animated.timing(height, { toValue: open ? size : 0, ...GAP_MOTION, useNativeDriver: false }).start();
  }, [open, size, height]);
  // Closes at once when the drag ends: the task lands in its new place in the same frame.
  useEffect(() => { if (!gap) height.setValue(0); }, [gap, height]);
  if (!gap || sectionId === undefined) return null;
  // `.ins`: the accent line with a ring at its start marks where the task lands, in the late color where it cannot.
  const line = open ? (gap.valid ? colors.accent : colors.late) : null;
  return (
    <View style={styles.gapHost}>
      <Animated.View style={[styles.gap, { height }]}>
        {open && !gap.valid && <View style={[styles.refused, { borderColor: colors.late }]} />}
      </Animated.View>
      {line && (
        <View pointerEvents="none" style={[styles.ins, { backgroundColor: line }]}>
          <View style={[styles.insRing, { borderColor: line, backgroundColor: colors.bg }]} />
        </View>
      )}
    </View>
  );
}

/**
 * The row being moved folds away from its place, as the space where it would land opens. Its content goes
 * at once, as `.drag-src` hides it on the web: the lifted copy carries it, and the system leaves the row
 * itself in place, which folding would otherwise show cut off as it shrinks.
 */
export function useLeavingRow(height: number) {
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!height) return;
    value.setValue(height);
    Animated.timing(value, { toValue: 0, ...GAP_MOTION, useNativeDriver: false }).start();
  }, [height, value]);
  return height ? { height: value, overflow: "hidden" as const, opacity: 0 } : undefined;
}

const styles = StyleSheet.create({
  gapHost: { zIndex: 2 },
  gap: { overflow: "hidden" },
  ins: { position: "absolute", left: 14, right: 14, top: -1, height: 2, borderRadius: 1 },
  insRing: { position: "absolute", left: -6, top: -4, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  refused: { flex: 1, margin: 6, borderRadius: 10, borderWidth: 1.5, borderStyle: "dashed" },
  lifted: { position: "absolute", top: 0, borderRadius: 12, overflow: "visible", shadowOpacity: 0.28, shadowRadius: 16, shadowOffset: { width: 0, height: 8 } },
});
