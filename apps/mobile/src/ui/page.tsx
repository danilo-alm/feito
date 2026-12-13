import type { ReactNode } from "react";
import { Platform, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fonts, useColors } from "./theme";

type Props = {
  /** A line above the content, such as Today's greeting. */
  eyebrow?: string;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Lays the content out without the side margins, as the board does. */
  bleed?: boolean;
  children: ReactNode;
};

/**
 * The scrolling body of a screen. The title is the system navigation bar's large title, which
 * collapses as the content scrolls under it; the scroll view insets itself for the bars.
 */
export function Page({ eyebrow, refreshing = false, onRefresh, bleed, children }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView style={{ backgroundColor: colors.bg }} keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[!bleed && styles.content, Platform.OS === "ios" ? styles.native : { paddingBottom: insets.bottom + 24 }]}
      refreshControl={onRefresh && <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.text2} />}>
      {!!eyebrow && <Text style={[styles.eyebrow, { color: colors.text2 }]}>{eyebrow}</Text>}
      {children}
    </ScrollView>
  );
}

export function EmptyState({ title, children }: { title: string; children?: string }) {
  const colors = useColors();
  return (
    <View style={styles.empty}>
      <Text style={[styles.emptyTitle, { color: colors.text }]}>{title}</Text>
      {!!children && <Text style={[styles.emptyText, { color: colors.text2 }]}>{children}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16 },
  native: { paddingBottom: 96 },
  eyebrow: { fontFamily: fonts.greeting, fontSize: 16, lineHeight: 22, paddingHorizontal: 4, marginTop: 2 },
  empty: { alignItems: "center", paddingVertical: 48, paddingHorizontal: 24, gap: 6 },
  emptyTitle: { fontFamily: fonts.semibold, fontSize: 16, textAlign: "center" },
  emptyText: { fontFamily: fonts.text, fontSize: 14, lineHeight: 20, textAlign: "center" },
});
