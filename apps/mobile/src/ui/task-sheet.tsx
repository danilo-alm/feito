import { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  ActivityIndicator, Alert, Animated, Dimensions, Easing, Keyboard, Modal, Platform, Pressable,
  StyleSheet, Text, TextInput, useColorScheme, View, type KeyboardEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { Button, HStack, Picker, ScrollView as SwiftScrollView, Text as SwiftText } from "@expo/ui/swift-ui";
import { padding, tag } from "@expo/ui/swift-ui/modifiers";
import type { CreateTask, Priority } from "@feito/core/types";
import { errorMessage } from "@feito/ui/client/api";
import { dueLabel, dueTone as dueToneOf } from "@feito/ui/client/dates";
import { useTaskDraft } from "@feito/ui/client/task-drafts";
import { useApp } from "../app-context";
import { NativeHost } from "./native-host";
import { useT } from "./i18n";
import { PRIORITIES, usePriorityLabel, useQuickDates } from "./task-menu";
import { PillMenu, soft } from "./pill";
import { fonts, priorityColor, useColors, useDueTone } from "./theme";

export type SheetRequest = { mode: "create"; defaults: Pick<CreateTask, "projectId" | "sectionId" | "dueDate"> };

type Props = {
  request: SheetRequest | null;
  onClose: () => void;
  onCreate: (input: CreateTask) => Promise<unknown>;
};

/**
 * The quick-add sheet: the web's `.qa` dialog as a bottom sheet over the keyboard. Date, priority and
 * project are system menus; the rest of the task is edited in its detail.
 */
export function TaskSheet({ request, onClose, onCreate }: Props) {
  const app = useApp();
  const colors = useColors();
  const t = useT();
  const insets = useSafeAreaInsets();
  const bottom = useKeyboardSpace(insets.bottom);
  const presence = usePresence(!!request);
  const dueTone = useDueTone();
  const dark = useColorScheme() === "dark";
  const quickDates = useQuickDates();
  const priorityLabel = usePriorityLabel();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [priority, setPriority] = useState<Priority>(4);
  const [projectId, setProjectId] = useState<string>(app.me.inboxProjectId);
  const [saving, setSaving] = useState(false);
  const titleField = useRef<ComponentRef<typeof TextInput>>(null);
  const defaults = request?.defaults;
  const context = request ? `create:${defaults?.projectId ?? app.me.inboxProjectId}:${defaults?.sectionId ?? ""}:${defaults?.dueDate ?? ""}` : null;

  useEffect(() => {
    setSaving(false);
    setTitle("");
    setDescription("");
    setDueDate(defaults?.dueDate ?? null);
    setPriority(4);
    setProjectId(defaults?.projectId ?? app.me.inboxProjectId);
  }, [request]);

  // Text typed and not added yet stays on this device until it is added or discarded.
  const draft = useTaskDraft(context, (stored) => {
    if (!stored.title && !stored.description) return false;
    setTitle(stored.title ?? "");
    setDescription(stored.description ?? "");
    return true;
  });
  const saveDraft = draft.save;
  useEffect(() => { saveDraft({ title, description }); }, [title, description, saveDraft]);

  function close(discard: boolean) {
    if (discard) draft.discard();
    onClose();
  }

  async function submit() {
    const name = title.trim();
    if (!name || saving || !request) return;
    setSaving(true);
    try {
      await onCreate({
        title: name, description, priority, dueDate, projectId,
        sectionId: projectId === defaults?.projectId ? defaults.sectionId ?? null : null,
      });
      draft.discard();
      onClose();
    } catch (error) {
      setSaving(false);
      Alert.alert(errorMessage(error));
    }
  }

  const projects = [
    { id: app.me.inboxProjectId, name: t("Entrada") },
    ...(app.nav?.projects ?? []).filter((project) => project.status === "active"),
  ];
  const project = projects.find((item) => item.id === projectId);
  const due = dueLabel(dueDate, null, app.reference);
  return (
    <Modal visible={presence.mounted} transparent animationType="none" onRequestClose={() => close(false)} onShow={() => titleField.current?.focus()}>
      {/* `.scrim` of globals.css: the scrim color over a 4px blur of the page. */}
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: presence.progress }]}>
        <BlurView intensity={8} tint="default" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} />
        <Pressable style={StyleSheet.absoluteFill} onPress={() => close(false)} accessibilityRole="button" accessibilityLabel={t("Fechar")} />
      </Animated.View>
      <View style={styles.anchor} pointerEvents="box-none">
        <Animated.View style={[styles.sheet, { backgroundColor: colors.overlay, borderColor: colors.overlayLine },
          { transform: [{ translateY: presence.progress.interpolate({ inputRange: [0, 1], outputRange: [Dimensions.get("window").height, 0] }) }] }]}>
          <View style={[styles.handle, { backgroundColor: colors.lineStrong }]} />
          <TextInput ref={titleField} value={title} onChangeText={setTitle} placeholder={t("Nome da tarefa")}
            placeholderTextColor={colors.text3} style={[styles.title, { color: colors.text, borderColor: colors.accent, backgroundColor: colors.surface }]}
            returnKeyType="done" submitBehavior="submit" onSubmitEditing={() => void submit()} accessibilityLabel={t("Nome da tarefa")} />
          <TextInput value={description} onChangeText={setDescription} multiline placeholder={t("Descrição")} placeholderTextColor={colors.text3}
            style={[styles.description, { color: colors.text, borderColor: colors.line, backgroundColor: colors.surface }]} accessibilityLabel={t("Descrição")} />
          {Platform.OS === "ios" && (
            <NativeHost matchContents={{ vertical: true }} style={styles.chips}>
              <SwiftScrollView axes="horizontal" showsIndicators={false}>
                <HStack spacing={8} modifiers={[padding({ vertical: 2 })]}>
                  <PillMenu icon="calendar" text={due ?? t("Data")}
                    tone={dueDate ? dueTone(dueToneOf(dueDate, app.reference, dueDate < app.reference)) : undefined}>
                    {quickDates.map((item) => <Button key={item.label} label={item.label} systemImage={item.icon} onPress={() => setDueDate(item.date)} />)}
                    {dueDate && <Button label={t("Sem data")} systemImage="calendar.badge.minus" role="destructive" onPress={() => setDueDate(null)} />}
                  </PillMenu>
                  <PillMenu icon="flag" iconColor={priorityColor(colors, priority)} text={priority < 4 ? `P${priority}` : t("Prioridade")}
                    tone={priority < 4 ? { color: priorityColor(colors, priority), soft: soft(priorityColor(colors, priority), dark) } : undefined}>
                    <Picker selection={priority} onSelectionChange={(value: Priority) => setPriority(value)}>
                      {PRIORITIES.map((item) => <SwiftText key={item} modifiers={[tag(item)]}>{priorityLabel(item)}</SwiftText>)}
                    </Picker>
                  </PillMenu>
                  <PillMenu icon={projectId === app.me.inboxProjectId ? "tray" : "number"} text={project?.name ?? t("Entrada")}>
                    <Picker selection={projectId} onSelectionChange={(value: string) => setProjectId(value)}>
                      {projects.map((item) => <SwiftText key={item.id} modifiers={[tag(item.id)]}>{item.name}</SwiftText>)}
                    </Picker>
                  </PillMenu>
                </HStack>
              </SwiftScrollView>
            </NativeHost>
          )}
          <View style={[styles.actions, { borderTopColor: colors.line }]}>
            <View style={{ flex: 1 }} />
            <Pressable onPress={() => close(true)} hitSlop={8} accessibilityRole="button">
              <Text style={[styles.action, { color: colors.text }]}>{t("Cancelar")}</Text>
            </Pressable>
            <Pressable onPress={() => void submit()} disabled={!title.trim() || saving} accessibilityRole="button"
              style={[styles.primary, { backgroundColor: colors.accent }, (!title.trim() || saving) && { opacity: 0.5 }]}>
              {saving ? <ActivityIndicator color={colors.onAccent} />
                : <Text style={[styles.action, { color: colors.onAccent }]}>{t("Adicionar tarefa")}</Text>}
            </Pressable>
          </View>
          <Animated.View style={{ height: bottom }} />
        </Animated.View>
      </View>
    </Modal>
  );
}

/**
 * Keeps the sheet mounted while it leaves, and moves `progress` from 0 to 1 as it comes in:
 * the scrim fades in place while only the sheet slides up, as system sheets do.
 */
function usePresence(visible: boolean) {
  const progress = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);
  useEffect(() => {
    if (visible) setMounted(true);
    const animation = visible
      ? Animated.spring(progress, { toValue: 1, damping: 26, stiffness: 260, mass: 1, useNativeDriver: true })
      : Animated.timing(progress, { toValue: 0, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true });
    animation.start(({ finished }) => { if (finished && !visible) setMounted(false); });
    return () => animation.stop();
  }, [visible, progress]);
  return { mounted, progress };
}

/**
 * The space under the sheet's content: the home indicator, or on iOS the whole keyboard, so the
 * sheet's own background shows around the keyboard's rounded corners instead of the scrim.
 * It follows the keyboard's frame with the keyboard's own duration and curve.
 */
function useKeyboardSpace(rest: number) {
  const height = useRef(new Animated.Value(rest)).current;
  useEffect(() => {
    if (Platform.OS !== "ios") { height.setValue(rest); return; }
    const follow = ({ endCoordinates, duration }: KeyboardEvent) => {
      const keyboard = Math.max(0, Dimensions.get("window").height - endCoordinates.screenY);
      Animated.timing(height, {
        toValue: Math.max(keyboard, rest), duration: duration || 250,
        easing: Easing.bezier(0.38, 0.7, 0.125, 1), useNativeDriver: false,
      }).start();
    };
    const listeners = [Keyboard.addListener("keyboardWillChangeFrame", follow), Keyboard.addListener("keyboardWillHide", follow)];
    return () => listeners.forEach((listener) => listener.remove());
  }, [height, rest]);
  return height;
}

const styles = StyleSheet.create({
  anchor: { flex: 1, justifyContent: "flex-end" },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, borderBottomWidth: 0, paddingHorizontal: 16, paddingTop: 8 },
  handle: { alignSelf: "center", width: 36, height: 4, borderRadius: 2, marginBottom: 14 },
  title: { fontFamily: fonts.medium, fontSize: 18, height: 50, paddingHorizontal: 18, borderRadius: 999, borderWidth: 1.5, marginTop: 4 },
  description: { fontFamily: fonts.text, fontSize: 15, minHeight: 44, maxHeight: 160, paddingTop: 12, paddingBottom: 12, paddingHorizontal: 18, borderRadius: 22, borderWidth: 1, marginTop: 8, marginBottom: 6 },
  chips: { paddingVertical: 6 },
  actions: { flexDirection: "row", alignItems: "center", gap: 20, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 10, paddingVertical: 12 },
  action: { fontFamily: fonts.semibold, fontSize: 15 },
  primary: { borderRadius: 12, paddingHorizontal: 18, height: 46, alignItems: "center", justifyContent: "center", minWidth: 120 },
});
