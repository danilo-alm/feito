import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Alert, Dimensions, Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, useColorScheme, View } from "react-native";
import Animated, {
  Easing, interpolate, useAnimatedKeyboard, useAnimatedStyle, useSharedValue, withSpring, withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import * as Haptics from "expo-haptics";
import { Text, TextInput } from "./text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Divider, HStack, Image, Menu, Picker, ScrollView as SwiftScrollView, Section, Text as SwiftText, Toggle } from "@expo/ui/swift-ui";
import { accessibilityLabel, background, buttonStyle, frame, padding, shapes, tag } from "@expo/ui/swift-ui/modifiers";
import { SymbolView } from "expo-symbols";
import type { CreateTask, Priority } from "@feito/core/types";
import type { RepeatRule } from "@feito/ui/client/task-options";
import { api, errorMessage } from "@feito/ui/client/api";
import { attachFiles, type PendingFile } from "@feito/ui/client/attachments";
import { dueLabel, dueTone as dueToneOf } from "@feito/ui/client/dates";
import { useTaskDraft } from "@feito/ui/client/task-drafts";
import { useApp } from "../app-context";
import { pickAttachmentFiles } from "../data/attachments";
import { useDeviceSettings } from "../data/device-settings";
import { DatePickerSheet } from "./date-picker";
import { useListContinuation } from "./list-continuation";
import { NativeHost } from "./native-host";
import { useT } from "./i18n";
import { prompt } from "./prompt";
import { PRIORITIES, usePriorityLabel } from "./task-menu";
import { PillLabel, PillMenu, soft } from "./pill";
import { fonts, priorityColor, useColors, useDueTone, SIZES } from "./theme";

export type SheetRequest = { mode: "create"; defaults: Pick<CreateTask, "projectId" | "sectionId" | "dueDate" | "labelIds"> };

type Props = {
  request: SheetRequest | null;
  onClose: () => void;
  onCreate: (input: CreateTask) => Promise<{ id: string }>;
};

/**
 * The quick-add card: the web's `.qa` dialog as a card floating over the keyboard. The name is typed straight
 * into the card; the + opens the other fields (description, labels, deadline, files), date opens a sheet, and priority and project
 * are system menus, and the round button adds the task. As on the web, the card stays open after each task,
 * keeping what was chosen, so several can be added in a row; it closes only when asked. Tapping outside keeps
 * the draft.
 */
export function TaskSheet({ request, onClose, onCreate }: Props) {
  const { spellcheck } = useDeviceSettings();
  const app = useApp();
  const colors = useColors();
  const t = useT();
  const insets = useSafeAreaInsets();
  const presence = usePresence(!!request);
  // The keyboard goes down with the card, not after the modal is gone, when iOS would leave it up over the page.
  useEffect(() => { if (!request) Keyboard.dismiss(); }, [request]);
  const keyboard = useAnimatedKeyboard();
  const dueTone = useDueTone();
  const dark = useColorScheme() === "dark";
  const priorityLabel = usePriorityLabel();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [dueTime, setDueTime] = useState<string | null>(null);
  const [durationMinutes, setDurationMinutes] = useState<number | null>(null);
  const [repeat, setRepeat] = useState<RepeatRule | null>(null);
  const [deadline, setDeadline] = useState<string | null>(null);
  const [picking, setPicking] = useState<"date" | "deadline" | null>(null);
  const [priority, setPriority] = useState<Priority>(4);
  const [projectId, setProjectId] = useState<string>(app.me.inboxProjectId);
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [showDescription, setShowDescription] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const descriptionList = useListContinuation(description, setDescription);
  const descriptionField = useRef<ComponentRef<typeof TextInput>>(null);
  const titleField = useRef<ComponentRef<typeof TextInput>>(null);
  const defaults = request?.defaults;
  const context = request ? `create:${defaults?.projectId ?? app.me.inboxProjectId}:${defaults?.sectionId ?? ""}:${defaults?.dueDate ?? ""}` : null;
  const hasAttachments = !!app.me.user.email;

  useEffect(() => {
    setShowDescription(false);
    setTitle("");
    setDescription("");
    setDueDate(defaults?.dueDate ?? null);
    setDueTime(null);
    setDurationMinutes(null);
    setRepeat(null);
    setDeadline(null);
    setPicking(null);
    setPriority(4);
    setProjectId(defaults?.projectId ?? app.me.inboxProjectId);
    setLabelIds(defaults?.labelIds ?? []);
    setFiles([]);
    setAdded(null);
  }, [request]);

  // The confirmation under the name fades after a moment.
  useEffect(() => {
    if (!added) return;
    const timer = setTimeout(() => setAdded(null), 2400);
    return () => clearTimeout(timer);
  }, [added]);

  // Text typed and not added yet stays on this device until it is added or discarded.
  const draft = useTaskDraft(context, (stored) => {
    if (!stored.title && !stored.description) return false;
    setTitle(stored.title ?? "");
    setDescription(stored.description ?? "");
    if (stored.description) setShowDescription(true);
    return true;
  });
  const saveDraft = draft.save;
  useEffect(() => { saveDraft({ title, description }); }, [title, description, saveDraft]);

  const projects = [
    { id: app.me.inboxProjectId, name: t("Entrada") },
    ...(app.nav?.projects ?? []).filter((project) => project.status === "active"),
  ];
  const labels = app.nav?.labels ?? [];
  const project = projects.find((item) => item.id === projectId);

  function submit() {
    const name = title.trim();
    if (!name || !request) return;
    const sent = { title, description, files };
    const sectionId = projectId === defaults?.projectId ? defaults.sectionId ?? null : null;
    // Optimistic: the card is free for the next task at once, and the text comes back only if the write fails.
    setTitle("");
    setDescription("");
    setFiles([]);
    draft.discard();
    titleField.current?.focus();
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const place = project?.name ?? t("Entrada");
    onCreate({
      title: name, description: description.trim() ? description : undefined, priority, dueDate, dueTime, deadline, projectId, sectionId,
      ...dueTime && durationMinutes && { durationMinutes },
      recurrence: repeat ? { ...repeat, anchorDate: dueDate ?? app.reference, time: dueTime } : undefined,
      labelIds: labelIds.length ? labelIds : undefined,
    }).then((task) => {
      if (sent.files.length) attachFiles(task.id, sent.files);
      setAdded(t("Tarefa adicionada em {0}", [place]));
    }, (error: unknown) => {
      setTitle((current) => current || sent.title);
      setDescription((current) => current || sent.description);
      setFiles((current) => [...sent.files, ...current]);
      Alert.alert(errorMessage(error));
    });
  }

  async function pickFiles() {
    try {
      const picked = await pickAttachmentFiles();
      if (picked.length) setFiles((current) => [...current, ...picked]);
    } catch (error) {
      Alert.alert(errorMessage(error));
    }
  }

  async function newLabel() {
    const name = await prompt(t("Nova etiqueta"), t("Adicionar"));
    if (!name) return;
    const label = await app.run(() => api.labels.create(name), { revalidate: (key) => key === "nav" || key === "labels" });
    if (label) setLabelIds((current) => [...current, label.id]);
  }

  function openDescription() {
    setShowDescription(true);
    setTimeout(() => descriptionField.current?.focus(), 50);
  }

  const chooseDate = (target: "date" | "deadline") => {
    Keyboard.dismiss();
    setPicking(target);
  };
  const closePicker = () => setPicking(null);

  const toggleLabel = (id: string, on: boolean) =>
    setLabelIds((current) => on ? [...new Set([...current, id])] : current.filter((item) => item !== id));

  const due = dueLabel(dueDate, dueTime, app.reference, app.timeFormat);
  const deadlineText = dueLabel(deadline, null, app.reference);
  const chosenLabels = labels.filter((label) => labelIds.includes(label.id));
  const labelTone = { color: colors.accentText, soft: colors.accentSoft };
  const hiddenHeight = Dimensions.get("window").height;
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(presence.progress.value, [0, 1], [hiddenHeight, 0]) },
      // Follows the keyboard frame by frame on the UI thread.
      { translateY: -Math.max(keyboard.height.value, insets.bottom) },
    ],
  }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: presence.progress.value }));
  const canAdd = !!title.trim();

  return (
    <Modal visible={presence.mounted} transparent animationType="none" onRequestClose={picking ? closePicker : onClose} onShow={() => titleField.current?.focus()}>
      <Animated.View style={[StyleSheet.absoluteFill, scrimStyle]} accessibilityElementsHidden={!!picking}
        importantForAccessibility={picking ? "no-hide-descendants" : "auto"}>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} />
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={t("Fechar")} />
      </Animated.View>
      <View style={styles.anchor} pointerEvents={picking ? "none" : "box-none"}
        accessibilityElementsHidden={!!picking} importantForAccessibility={picking ? "no-hide-descendants" : "auto"}>
        <Animated.View style={[styles.sheet, { backgroundColor: colors.overlay, borderColor: colors.overlayLine }, sheetStyle]}>
          <TextInput spellCheck={spellcheck} ref={titleField} value={title} onChangeText={setTitle} placeholder={t("Nome da tarefa")}
            placeholderTextColor={colors.text3} selectionColor={colors.accent} style={[styles.title, { color: colors.text }]}
            returnKeyType="done" submitBehavior="submit" onSubmitEditing={submit} accessibilityLabel={t("Nome da tarefa")} />
          {!!added && (
            <Text style={[styles.added, { color: colors.text2 }]} accessibilityLiveRegion="polite">{added}</Text>
          )}
          {showDescription && (
            <TextInput spellCheck={spellcheck} ref={descriptionField} value={description} {...descriptionList} multiline placeholder={t("Descrição")}
              placeholderTextColor={colors.text3} selectionColor={colors.accent} style={[styles.description, { color: colors.text }]}
              accessibilityLabel={t("Descrição")} />
          )}
          {files.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.files} keyboardShouldPersistTaps="always">
              {files.map((item) => (
                <View key={item.id} style={[styles.file, { borderColor: colors.line, backgroundColor: colors.surfaceRaised }]}>
                  <SymbolView name="paperclip" size={13} tintColor={colors.text2} />
                  <Text numberOfLines={1} style={[styles.fileName, { color: colors.text }]}>{item.file.name}</Text>
                  <Pressable hitSlop={8} onPress={() => setFiles((current) => current.filter((file) => file.id !== item.id))}
                    accessibilityRole="button" accessibilityLabel={t("Remover {0}", [item.file.name])}>
                    <SymbolView name="xmark.circle.fill" size={15} tintColor={colors.text3} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          )}
          <View style={styles.bar}>
            {Platform.OS === "ios" && (
              <NativeHost matchContents={{ vertical: true }} style={styles.chips}>
                <SwiftScrollView axes="horizontal" showsIndicators={false}>
                  <HStack spacing={8} modifiers={[padding({ vertical: 2 })]}>
                    <Menu label={(
                      <HStack modifiers={[padding({ all: 1 }), background(colors.line, shapes.circle())]}>
                        <Image systemName="plus" size={16} color={colors.text}
                          modifiers={[frame({ width: 34, height: 34 }), background(colors.surfaceRaised, shapes.circle())]} />
                      </HStack>
                    )} modifiers={[buttonStyle("plain"), accessibilityLabel(t("Mais opções"))]}>
                      {!showDescription && <Button label={t("Descrição")} systemImage="text.alignleft" onPress={openDescription} />}
                      <Menu label={t("Etiquetas")} systemImage="tag">
                        <Section>
                          {labels.map((label) => (
                            <Toggle key={label.id} label={label.name} isOn={labelIds.includes(label.id)}
                              onIsOnChange={(on) => toggleLabel(label.id, on)} />
                          ))}
                        </Section>
                        <Button label={t("Nova etiqueta")} systemImage="plus" onPress={() => void newLabel()} />
                      </Menu>
                      <Button label={t("Prazo")} systemImage="flag.pattern.checkered" onPress={() => chooseDate("deadline")} />
                      {hasAttachments && (
                        <>
                          <Divider />
                          <Button label={t("Anexar arquivo")} systemImage="paperclip" onPress={() => void pickFiles()} />
                        </>
                      )}
                    </Menu>
                    <Button onPress={() => chooseDate("date")} modifiers={[buttonStyle("plain")]}>
                      <PillLabel icon="calendar" text={due ?? t("Data")}
                        tone={dueDate ? dueTone(dueToneOf(dueDate, app.reference, dueDate < app.reference)) : undefined} />
                    </Button>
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
                    {chosenLabels.length > 0 && (
                      <PillMenu icon="tag" tone={labelTone} text={chosenLabels.map((label) => label.name).join(", ")}>
                        <Section>
                          {labels.map((label) => (
                            <Toggle key={label.id} label={label.name} isOn={labelIds.includes(label.id)}
                              onIsOnChange={(on) => toggleLabel(label.id, on)} />
                          ))}
                        </Section>
                      </PillMenu>
                    )}
                    {deadlineText && deadline && (
                      <Button onPress={() => chooseDate("deadline")} modifiers={[buttonStyle("plain")]}>
                        <PillLabel icon="flag.pattern.checkered" text={deadlineText} tone={dueTone(dueToneOf(deadline, app.reference, deadline < app.reference))} />
                      </Button>
                    )}
                  </HStack>
                </SwiftScrollView>
              </NativeHost>
            )}
            <Pressable onPress={submit} disabled={!canAdd} accessibilityRole="button"
              accessibilityLabel={t("Adicionar tarefa")}
              style={[styles.send, { backgroundColor: colors.accent, shadowColor: colors.accent }, !canAdd && styles.sendIdle]}>
              <SymbolView name="arrow.up" size={20} weight="bold" tintColor={colors.onAccent} />
            </Pressable>
          </View>
        </Animated.View>
      </View>
      {picking === "date" && (
        <DatePickerSheet inline label={t("Data")} value={dueDate} reference={app.reference}
          clearLabel={repeat ? undefined : t("Sem data")}
          onPick={(date) => { setDueDate(date); if (!date) { setDueTime(null); setDurationMinutes(null); } }} onClose={closePicker}
          schedule={{
            time: dueTime, durationMinutes, repeat, deadline, canRepeat: true,
            onTime: (time, duration) => { setDueTime(time); setDurationMinutes(duration); if (time) setDueDate((date) => date ?? app.reference); },
            onRepeat: (next) => { setRepeat(next); if (next) setDueDate((date) => date ?? app.reference); },
          }} />
      )}
      {picking === "deadline" && (
        <DatePickerSheet inline label={t("Prazo")} value={deadline} reference={app.reference} clearLabel={t("Sem prazo")}
          onPick={setDeadline} onClose={closePicker} />
      )}
    </Modal>
  );
}

/**
 * Keeps the sheet mounted while it leaves, and moves `progress` from 0 to 1 as it comes in, on the UI thread:
 * the scrim fades in place while only the sheet slides up, as system sheets do.
 */
function usePresence(visible: boolean) {
  const progress = useSharedValue(0);
  const [mounted, setMounted] = useState(visible);
  useEffect(() => {
    if (visible) {
      setMounted(true);
      progress.value = withSpring(1, { damping: 26, stiffness: 260, mass: 1 });
    } else {
      progress.value = withTiming(0, { duration: 220, easing: Easing.in(Easing.cubic) }, (finished) => {
        if (finished) scheduleOnRN(setMounted, false);
      });
    }
  }, [visible, progress]);
  return { mounted, progress };
}

/** The gap between the card and the keyboard, or the home indicator. */
const GAP = 8;

const styles = StyleSheet.create({
  anchor: { flex: 1, justifyContent: "flex-end", paddingBottom: GAP },
  sheet: { marginHorizontal: 8, borderRadius: SIZES.sheetRadius, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 14 },
  title: { fontFamily: fonts.medium, fontSize: 20, paddingHorizontal: 4, paddingVertical: 6 },
  added: { fontFamily: fonts.text, fontSize: 13, paddingHorizontal: 4, paddingBottom: 2 },
  description: { fontFamily: fonts.text, fontSize: 15, minHeight: 36, maxHeight: 160, paddingHorizontal: 4, paddingVertical: 4 },
  files: { gap: 8, paddingVertical: 6, paddingHorizontal: 2 },
  file: { flexDirection: "row", alignItems: "center", gap: 6, height: 30, paddingHorizontal: 10, borderRadius: 15, borderWidth: 1, maxWidth: 220 },
  fileName: { fontFamily: fonts.medium, fontSize: 13, flexShrink: 1 },
  bar: { marginTop: 14, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8 },
  chips: { flex: 1, minWidth: 0, overflow: "hidden", paddingVertical: 2 },
  send: { flexShrink: 0, width: SIZES.touch, height: SIZES.touch, borderRadius: SIZES.touch / 2, alignItems: "center", justifyContent: "center",
    shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 2 } },
  sendIdle: { opacity: 0.45, shadowOpacity: 0 },
});
