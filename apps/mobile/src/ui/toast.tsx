import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fonts, useColors } from "./theme";

export type ToastAction = { label: string; onPress: () => void };
type Toast = { id: number; message: string; action?: ToastAction; bad?: boolean };

const SHOWN_MS = 4000;
const WITH_ACTION_MS = 6000;
/** Height of the floating system tab bar, which the toast sits above. */
const TAB_BAR = 62;

/** The web's `.toast`: one message at a time above the tab bar, with an optional action such as Undo. */
export function useToasts() {
  const [toast, setToast] = useState<Toast | null>(null);
  const next = useRef(0);
  const show = useCallback((message: string, options: { action?: ToastAction; bad?: boolean } = {}) => {
    next.current += 1;
    setToast({ id: next.current, message, ...options });
    if (options.bad) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    AccessibilityInfo.announceForAccessibility(message);
  }, []);
  const dismiss = useCallback((id: number) => setToast((current) => current?.id === id ? null : current), []);
  return { toast, show, dismiss };
}

export function ToastView({ toast, onDismiss }: { toast: Toast | null; onDismiss: (id: number) => void }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const shown = useRef(new Animated.Value(0)).current;
  const [current, setCurrent] = useState(toast);

  useEffect(() => {
    if (toast) setCurrent(toast);
    Animated.spring(shown, { toValue: toast ? 1 : 0, useNativeDriver: true, speed: 22, bounciness: toast ? 6 : 0 }).start();
    if (!toast) return;
    const timer = setTimeout(() => onDismiss(toast.id), toast.action ? WITH_ACTION_MS : SHOWN_MS);
    return () => clearTimeout(timer);
  }, [toast, onDismiss, shown]);

  if (!current) return null;
  return (
    <Animated.View pointerEvents={toast ? "box-none" : "none"} style={[styles.anchor, {
      bottom: insets.bottom + TAB_BAR, opacity: shown,
      transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }],
    }]}>
      <View style={[styles.toast, { backgroundColor: current.bad ? colors.late : colors.toast }]} accessibilityLiveRegion="polite">
        <Text style={[styles.message, { color: colors.onToast }]} numberOfLines={2}>{current.message}</Text>
        {current.action && (
          <Pressable hitSlop={10} accessibilityRole="button" onPress={() => {
            current.action!.onPress();
            onDismiss(current.id);
          }}>
            <Text style={[styles.action, { color: colors.onToast }]}>{current.action.label}</Text>
          </Pressable>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  anchor: { position: "absolute", left: 16, right: 16, alignItems: "center" },
  toast: {
    flexDirection: "row", alignItems: "center", gap: 16, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 12,
    maxWidth: 480, shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 6 },
  },
  message: { flexShrink: 1, fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 },
  action: { fontFamily: fonts.bold, fontSize: 14 },
});
