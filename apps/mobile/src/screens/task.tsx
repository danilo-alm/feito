import { Button, DatePicker, HStack, Image, Menu, Picker, ScrollView as SwiftScrollView, Section, Spacer, Text as SwiftText, Toggle, VStack } from "@expo/ui/swift-ui";
import { accessibilityLabel, buttonBorderShape, frame, buttonStyle, controlSize, datePickerStyle, disabled, font, foregroundStyle, labelsHidden, lineLimit, padding, tag, tint } from "@expo/ui/swift-ui/modifiers";
import { SymbolView } from "expo-symbols";
import * as Haptics from "expo-haptics";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Alert, Keyboard, Pressable, StyleSheet, useColorScheme, View } from "react-native";
import { Text, TextInput } from "../ui/text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ruleOptions } from "@feito/core/domain/recurrence";
import type { EditTask, Frequency, ProjectPage, TaskDetail } from "@feito/core/types";
import { api, ApiFailure, errorMessage } from "@feito/ui/client/api";
import { attachFiles, attachmentLimits } from "@feito/ui/client/attachments";
import { dateLabel, dueTone as dueToneOf, formatTime, recurrenceLabel, timeRange } from "@feito/ui/client/dates";
import { inSentence } from "@feito/ui/client/locale";
import { useQuery } from "@feito/ui/client/store";
import { discardDraft, useTaskDraft } from "@feito/ui/client/task-drafts";
import { taskTextPatch } from "@feito/ui/client/task-text";
import { createTask, editTask } from "@feito/ui/client/task-mutations";
import { useApp } from "../app-context";
import { useDeviceSettings } from "../data/device-settings";
import { reactToTask } from "../data/ambience-events";
import { pickAttachmentFiles } from "../data/attachments";
import { useOpenTask, useStack } from "../routes";
import { TaskAttachmentsSection } from "../ui/attachments";
import { TaskComments } from "../ui/task-comments";
import { TaskHistory } from "../ui/task-history";
import { AudioRecorderModal } from "../ui/audio-recorder";
import { civilTime, fromCivil } from "../ui/civil-date";
import { DatePickerSheet } from "../ui/date-picker";
import { DetailSheet, type DetailSheetControls } from "../ui/detail-sheet";
import { NativeHost } from "../ui/native-host";
import { useT } from "../ui/i18n";
import { useListContinuation } from "../ui/list-continuation";
import { Markdown } from "../ui/markdown";
import { prompt } from "../ui/prompt";
import { PRIORITIES, TaskMenuItems, usePriorityLabel } from "../ui/task-menu";
import { TaskRow } from "../ui/task-row";
import { LinkLabel, PillLabel, PillMenu, soft } from "../ui/pill";
import { fonts, priorityColor, useColors, useDueTone } from "../ui/theme";

const FREQUENCIES: { value: Frequency; label: string }[] = [
  { value: "daily", label: "Todo dia" },
  { value: "weekdays", label: "Dias úteis" },
  { value: "weekly", label: "Toda semana" },
  { value: "monthly", label: "Todo mês" },
  { value: "yearly", label: "Todo ano" },
];
const NONE = "none";
/** Times offered first in the time menu, as the web's time picker suggests them. */
const TIMES = ["09:00", "12:00", "15:00", "18:00", "20:00"];
const draftContext = (id: string) => `edit:${id}`;

/** The detail of a task in a system sheet: every field of the web's detail, with system pickers and menus. */
export function TaskScreen({ route }: { route: { params: { id: string } } }) {
  const { id } = route.params;
  const app = useApp();
  const t = useT();
  const colors = useColors();
  const stack = useStack();
  const query = useQuery<TaskDetail>(`task:${id}`, () => api.tasks.get(id));
  const task = query.data?.id === id ? query.data : undefined;

  useEffect(() => {
    if (query.error instanceof ApiFailure && query.error.code === "NOT_FOUND") {
      app.toast(t("A tarefa não existe mais."), { bad: true });
      stack.goBack();
    }
  }, [query.error, app, stack, t]);

  return task ? <Detail key={task.id} task={task} /> : (
    <DetailSheet>
      <View style={styles.center}>
        {query.error ? <Text style={{ color: colors.text2, fontFamily: fonts.text }}>{t("Não foi possível carregar.")}</Text>
          : <ActivityIndicator color={colors.text2} />}
      </View>
    </DetailSheet>
  );
}

function ScheduleRow({ icon, label, value }: { icon: "clock" | "repeat"; label: string; value: string }) {
  const colors = useColors();
  return (
    <HStack spacing={10} modifiers={[frame({ height: 40 })]}>
      <Image systemName={icon} size={18} color={colors.text2} />
      <SwiftText modifiers={[font({ family: "Inter", size: 15, weight: "semibold" }), foregroundStyle(colors.text)]}>{label}</SwiftText>
      <Spacer />
      <SwiftText modifiers={[font({ family: "Inter", size: 14 }), foregroundStyle(colors.text2), lineLimit(1)]}>{value}</SwiftText>
      <Image systemName="chevron.right" size={12} color={colors.text2} />
    </HStack>
  );
}

function Detail({ task }: { task: TaskDetail }) {
  const { spellcheck } = useDeviceSettings();
  const app = useApp();
  const t = useT();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const sheet = useRef<DetailSheetControls>(null);
  const open = useOpenTask();
  const priorityLabel = usePriorityLabel();
  const done = task.status === "completed";
  const [editing, setEditing] = useState<"title" | "description" | null>(null);
  const [titleDraft, setTitleDraft] = useState<string>();
  const [descriptionDraft, setDescriptionDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const title = titleDraft ?? task.title;
  const description = descriptionDraft ?? task.description;
  const descriptionList = useListContinuation(description, setDescriptionDraft);
  const [subtask, setSubtask] = useState("");
  const [customTime, setCustomTime] = useState<string | null>(null);
  const [picking, setPicking] = useState<"date" | "time" | "deadline" | null>(null);
  const [subsOpen, setSubsOpen] = useState(true);
  const [recording, setRecording] = useState(false);
  const hasAttachments = !!app.me.user.email;
  const subtaskField = useRef<ComponentRef<typeof TextInput>>(null);
  const dark = useColorScheme() === "dark";
  const draft = useTaskDraft(done ? null : draftContext(task.id), (stored) => {
    const patch = taskTextPatch(task, stored);
    if (patch.title === undefined && patch.description === undefined) return false;
    setTitleDraft(stored.title);
    setDescriptionDraft(stored.description);
    setEditing(patch.title !== undefined ? "title" : "description");
    return true;
  });
  const saveDraft = draft.save;
  useEffect(() => { saveDraft({ title: titleDraft, description: descriptionDraft }); }, [titleDraft, descriptionDraft, saveDraft]);

  const save = (patch: Omit<EditTask, "revision">, success?: string) =>
    app.run(() => editTask(app.taskContext, task, patch), { success });

  const changes = taskTextPatch(task, { title: titleDraft, description: descriptionDraft });
  const changed = changes.title !== undefined || changes.description !== undefined || titleDraft !== undefined && !titleDraft.trim();
  const discardText = () => {
    Keyboard.dismiss();
    setEditing(null);
    setTitleDraft(undefined);
    setDescriptionDraft(undefined);
    void discardDraft(draftContext(task.id));
  };
  const saveText = async () => {
    if (saving || !title.trim()) return;
    if (!changed) { discardText(); return; }
    setSaving(true);
    const saved = await save(changes);
    setSaving(false);
    if (saved !== undefined) discardText();
  };

  function closeDetail() {
    if (saving) return;
    if (!editing) { sheet.current?.close(); return; }
    if (!changed) { discardText(); return; }
    Alert.alert(t("Descartar alterações"), undefined, [
      { text: t("Continuar editando"), style: "cancel" },
      { text: t("Descartar alterações"), style: "destructive", onPress: discardText },
      ...(title.trim() ? [{ text: t("Salvar alterações"), onPress: () => void saveText() }] : []),
    ]);
  }

  function addSubtask() {
    const name = subtask.trim();
    if (!name) return;
    setSubtask("");
    void app.run(async () => {
      const created = await createTask(app.taskContext, { title: name, projectId: task.projectId, sectionId: task.sectionId, parentId: task.id });
      reactToTask("create");
      return created;
    });
  }

  function toggle() {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (done) app.reopen(task);
    else app.complete(task);
  }

  // Schedule.
  const date = task.dueDate ?? app.reference;
  const canRepeat = !task.parentId && task.subtasks.total === 0;
  const rule = task.recurrenceRule ?? task.recurrence;
  const repeat = (frequency: Frequency | typeof NONE) => {
    if (frequency === NONE) { void save({ recurrence: null }, t("Repetição removida")); return; }
    const next = { frequency, ...(rule ? ruleOptions(rule) : {}) };
    void save({ ...!task.dueDate && { dueDate: date }, recurrence: { ...next, anchorDate: date, time: task.dueTime } },
      t("Repete: {0}", [inSentence(recurrenceLabel(next))]));
  };
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const setTime = (time: string | null) => {
    clearTimeout(timer.current);
    // The wheels report each step while they spin: only the time they settle on is saved.
    timer.current = setTimeout(() => void save({ ...!task.dueDate && { dueDate: date }, dueTime: time, ...!time && { durationMinutes: null } }), 500);
  };

  // Place: project and section.
  const projects = [
    { id: app.me.inboxProjectId, name: t("Entrada") },
    ...(app.nav?.projects ?? []).filter((project) => project.status === "active"),
  ];
  const page = useQuery<ProjectPage>(`project:${task.projectId}`, () => api.projects.get(task.projectId)).data;
  const sections = page?.project.id === task.projectId ? page.sections : [];
  const labels = app.nav?.labels ?? [];
  const selected = new Set(task.labels.map((label) => label.id));

  async function newLabel() {
    const name = await prompt(t("Nova etiqueta"), t("Adicionar"));
    if (!name) return;
    const label = await app.run(() => api.labels.create(name), { revalidate: (key) => key === "nav" || key === "labels" });
    if (label) void app.run(() => editTask(app.taskContext, task, (ids) => [...ids, label.id]));
  }

  const ring = priorityColor(colors, task.priority);
  const dueTone = useDueTone();
  const tone = task.dueDate ? dueTone(dueToneOf(task.dueDate, app.reference, !done && task.dueDate < app.reference)) : null;
  const deadlineTone = task.deadline ? dueTone(dueToneOf(task.deadline, app.reference, !done && task.deadline < app.reference)) : undefined;
  const priorityTone = task.priority < 4 ? { color: priorityColor(colors, task.priority), soft: soft(priorityColor(colors, task.priority), dark) } : undefined;
  const projectName = task.projectId === app.me.inboxProjectId ? t("Entrada") : projects.find((project) => project.id === task.projectId)?.name ?? t("Projeto arquivado");
  const labelNames = task.labels.map((label) => label.name).join(", ");
  const choose = (target: "date" | "deadline") => {
    Keyboard.dismiss();
    setPicking(target);
  };
  const timeLabel = task.dueTime ? timeRange(task.dueTime, task.durationMinutes, app.timeFormat) : null;
  const repeatLabel = rule ? recurrenceLabel(rule) : null;
  const timeMenu = (inDateSheet = false) => (
    <Menu label={inDateSheet
      ? <ScheduleRow icon="clock" label={t("Hora")} value={timeLabel ?? t("Nenhum")} />
      : <LinkLabel icon="clock" size={15} color={colors.text2} text={timeLabel ?? t("Hora")} />}>
      {TIMES.map((time) => <Button key={time} label={formatTime(time, app.timeFormat)} onPress={() => setTime(time)} />)}
      <Button label={t("Escolher horário…")} systemImage="clock" onPress={() => {
        Keyboard.dismiss();
        if (inDateSheet) setCustomTime(task.dueTime ?? "09:00");
        else setPicking("time");
      }} />
      {task.dueTime && <Button label={t("Remover horário")} systemImage="xmark" role="destructive" onPress={() => setTime(null)} />}
    </Menu>
  );
  const repeatChoices = (
    <Picker selection={rule?.frequency ?? NONE} onSelectionChange={(value: Frequency | typeof NONE) => repeat(value)}>
      <SwiftText modifiers={[tag(NONE)]}>{t("Não repete")}</SwiftText>
      {FREQUENCIES.map((item) => <SwiftText key={item.value} modifiers={[tag(item.value)]}>{t(item.label)}</SwiftText>)}
    </Picker>
  );
  const repeatMenu = (rule || canRepeat) && (
    <PillMenu icon="repeat" tone={rule ? { color: colors.accentText, soft: colors.accentSoft } : undefined} text={repeatLabel ?? t("Repetir")}>
      {repeatChoices}
    </PillMenu>
  );

  async function pickFiles() {
    try {
      const files = await pickAttachmentFiles();
      if (files.length) attachFiles(task.id, files);
    } catch (error) {
      app.toast(errorMessage(error), { bad: true });
    }
  }

  const header = (
    <View style={styles.top} pointerEvents="box-none">
      <NativeHost matchContents>
        <Button onPress={closeDetail} modifiers={[buttonStyle("glass"), buttonBorderShape("circle"), tint(colors.text2), accessibilityLabel(t("Fechar"))]}>
          <Image systemName="xmark" size={17} modifiers={[frame({ width: 24, height: 24 })]} />
        </Button>
      </NativeHost>
      <View style={styles.topTitle} pointerEvents="none">
        {editing && <Text accessibilityRole="header" style={[styles.editorHeading, { color: colors.text }]}>{t("Editar tarefa")}</Text>}
      </View>
      {editing && (
        <NativeHost matchContents>
          <Button onPress={() => void saveText()} modifiers={[buttonStyle("glassProminent"), buttonBorderShape("circle"),
            tint(colors.accent), accessibilityLabel(t("Salvar alterações")), disabled(saving || !title.trim())]}>
            <Image systemName="checkmark" size={17} color={colors.onAccent} modifiers={[frame({ width: 24, height: 24 })]} />
          </Button>
        </NativeHost>
      )}
      <NativeHost matchContents>
        <Menu label={<Image systemName="ellipsis" size={17} modifiers={[frame({ width: 24, height: 24 })]} />}
          modifiers={[buttonStyle("glass"), buttonBorderShape("circle"), tint(colors.text2), accessibilityLabel(t("Mais ações"))]}>
          <TaskMenuItems task={task} onChooseDate={() => choose("date")} onRemoved={() => sheet.current?.close()} />
        </Menu>
      </NativeHost>
    </View>
  );

  return (
    <DetailSheet controls={sheet} header={header} editing={!!editing} onDismiss={closeDetail}>
      <View style={[styles.body, { paddingBottom: insets.bottom + 32 }]}>
        {editing && (
          <View style={[styles.card, styles.editor, { backgroundColor: colors.surfaceRaised }]}>
            <TextInput spellCheck={spellcheck} value={title} multiline scrollEnabled={false} maxLength={500}
              autoFocus={editing === "title"} editable={!saving} onChangeText={(value) => setTitleDraft(value.replace(/\n/g, " "))}
              style={[styles.title, { color: colors.text }]} accessibilityLabel={t("Nome da tarefa")} />
            <TextInput spellCheck={spellcheck} value={description} {...descriptionList} multiline maxLength={10_000}
              autoFocus={editing === "description"} editable={!saving} placeholder={t("Descrição")} placeholderTextColor={colors.text3}
              style={[styles.descriptionInput, { color: colors.text }]} accessibilityLabel={t("Descrição")} />
          </View>
        )}
        <View style={editing ? styles.hidden : styles.reading} accessibilityElementsHidden={!!editing}
          importantForAccessibility={editing ? "no-hide-descendants" : "auto"}>
          <View style={[styles.card, { backgroundColor: colors.surfaceRaised }]}>
            <View style={styles.titleRow}>
              <Pressable onPress={toggle} hitSlop={10} accessibilityRole="checkbox" accessibilityState={{ checked: done }}
                accessibilityLabel={done ? t("Reabrir") : t("Concluir")} style={styles.check}>
                <View style={[styles.ring, { borderColor: ring, borderWidth: task.priority <= 2 ? 2.5 : 2 }, done && { backgroundColor: ring }]}>
                  {done && <SymbolView name="checkmark" size={12} weight="heavy" tintColor={colors.surface} />}
                </View>
              </Pressable>
              <Pressable onPress={() => setEditing("title")} disabled={done} style={styles.grow} accessibilityRole="button">
                <Text style={[styles.title, { color: done ? colors.text3 : colors.text }, done && styles.struck]}>{task.title}</Text>
              </Pressable>
            </View>
            {!!task.description.trim() && (
              <View style={styles.descRow}>
                <SymbolView name="text.alignleft" size={18} tintColor={colors.text2} style={styles.rowIcon} />
                <Pressable onPress={() => setEditing("description")} disabled={done} style={styles.grow} accessibilityRole="button" accessibilityHint={t("Editar descrição")}>
                  <Markdown>{task.description}</Markdown>
                </Pressable>
              </View>
            )}

            <View style={styles.row}>
              <NativeHost matchContents>
                <Menu label={<LinkLabel icon={task.projectId === app.me.inboxProjectId ? "tray" : "number"} text={projectName} color={colors.text}
                  iconColor={task.projectId === app.me.inboxProjectId ? colors.p3 : colors.text2} />}>
                  <Picker selection={task.projectId} onSelectionChange={(projectId: string) => void save({ destination: { projectId, sectionId: null } })}>
                    {projects.map((project) => <SwiftText key={project.id} modifiers={[tag(project.id)]}>{project.name}</SwiftText>)}
                  </Picker>
                  {!task.parentId && sections.length > 0 && (
                    <Menu label={t("Seção")} systemImage="rectangle.split.3x1">
                      <Picker selection={task.sectionId ?? NONE}
                        onSelectionChange={(value: string) => void save({ destination: { projectId: task.projectId, sectionId: value === NONE ? null : value } })}>
                        <SwiftText modifiers={[tag(NONE)]}>{page?.project.isInbox ? t("Entrada") : page?.project.defaultSectionName ?? t("Sem seção")}</SwiftText>
                        {sections.map((section) => <SwiftText key={section.id} modifiers={[tag(section.id)]}>{section.name}</SwiftText>)}
                      </Picker>
                    </Menu>
                  )}
                </Menu>
              </NativeHost>
              {task.parentId && task.origin?.parentTitle && (
                <>
                  <SymbolView name="chevron.right" size={12} tintColor={colors.text3} />
                  <Pressable onPress={() => open({ id: task.parentId!, title: task.origin!.parentTitle! })} style={styles.grow} accessibilityRole="button">
                    <Text style={[styles.linkText, { color: colors.text }]} numberOfLines={1}>{task.origin.parentTitle}</Text>
                  </Pressable>
                </>
              )}
            </View>

            <View style={[styles.separator, { backgroundColor: colors.line }]} />
            <View style={styles.row}>
              <NativeHost matchContents>
                <Button onPress={() => choose("date")} modifiers={[buttonStyle("plain")]}>
                  <LinkLabel icon="calendar" text={task.dueDate ? dateLabel(task.dueDate, app.reference) : t("Vencimento")}
                    color={tone?.color ?? colors.text2} />
                </Button>
              </NativeHost>
              <View style={styles.grow} />
              {task.dueDate && <NativeHost matchContents>{timeMenu()}</NativeHost>}
            </View>
            {picking === "time" && (
              <NativeHost matchContents={{ vertical: true }} style={styles.picker}>
                <DatePicker selection={fromCivil(date, task.dueTime ?? "09:00")} displayedComponents={["hourAndMinute"]}
                  modifiers={[datePickerStyle("wheel"), labelsHidden()]} onDateChange={(value) => setTime(civilTime(value))} />
              </NativeHost>
            )}
            <NativeHost matchContents={{ vertical: true }} style={styles.chips}>
              <SwiftScrollView axes="horizontal" showsIndicators={false}>
                <HStack spacing={8} modifiers={[padding({ horizontal: 16, vertical: 2 })]}>
                  {!done && !task.description.trim() && (
                    <Button onPress={() => setEditing("description")} modifiers={[buttonStyle("plain")]}>
                      <PillLabel icon="text.alignleft" text={t("Descrição")} />
                    </Button>
                  )}
                  <PillMenu icon="flag" iconColor={priorityColor(colors, task.priority)} tone={priorityTone}
                    text={task.priority < 4 ? `P${task.priority}` : t("Prioridade")}>
                    <Picker selection={task.priority} onSelectionChange={(value: number) => app.setPriority(task, value as 1 | 2 | 3 | 4)}>
                      {PRIORITIES.map((priority) => <SwiftText key={priority} modifiers={[tag(priority)]}>{priorityLabel(priority)}</SwiftText>)}
                    </Picker>
                  </PillMenu>
                  <Button onPress={() => choose("deadline")} modifiers={[buttonStyle("plain")]}>
                    <PillLabel icon="flag.checkered" tone={deadlineTone} text={task.deadline ? dateLabel(task.deadline, app.reference) : t("Prazo")} />
                  </Button>
                  {repeatMenu}
                  <PillMenu icon="tag" tone={task.labels.length ? { color: colors.accentText, soft: colors.accentSoft } : undefined}
                    text={task.labels.length ? labelNames : t("Etiquetas")}>
                    <Section>
                      {labels.map((label) => (
                        <Toggle key={label.id} label={label.name} isOn={selected.has(label.id)} onIsOnChange={(on) => void app.run(() =>
                          editTask(app.taskContext, task, (ids) => on ? [...new Set([...ids, label.id])] : ids.filter((item) => item !== label.id)))} />
                      ))}
                    </Section>
                    <Button label={t("Nova etiqueta")} systemImage="plus" onPress={() => void newLabel()} />
                  </PillMenu>
                  {hasAttachments && (
                    <PillMenu icon="paperclip" text={t("Anexar")}>
                      <Button label={t("Gravar áudio")} systemImage="mic" onPress={() => setRecording(true)} />
                      <Button label={t("Arquivo")} systemImage="doc" onPress={() => void pickFiles()} />
                    </PillMenu>
                  )}
                </HStack>
              </SwiftScrollView>
            </NativeHost>
          </View>

          {task.recurrenceRule && <TaskHistory key={`history:${task.id}`} taskId={task.id} frequency={task.recurrenceRule.frequency} />}
          {(!done || task.children.length > 0) && (
            <View style={styles.subs}>
              <View style={styles.subsHead}>
                <Text style={[styles.subsTitle, { color: colors.text }]} accessibilityRole="header">{t("Subtarefas")}</Text>
                {task.subtasks.total > 0 && <Text style={[styles.subsCount, { color: colors.text2 }]}>{task.subtasks.completed}/{task.subtasks.total}</Text>}
                <View style={styles.grow} />
                {task.children.length > 0 && (
                  <Pressable onPress={() => setSubsOpen(!subsOpen)} hitSlop={10} accessibilityRole="button"
                    accessibilityLabel={subsOpen ? t("Recolher seção") : t("Expandir seção")} style={styles.subsAction}>
                    <SymbolView name={subsOpen ? "chevron.down" : "chevron.right"} size={17} weight="medium" tintColor={colors.text2} />
                  </Pressable>
                )}
                {!done && !task.recurrence && (
                  <Pressable onPress={() => { setSubsOpen(true); subtaskField.current?.focus(); }} hitSlop={10} accessibilityRole="button"
                    accessibilityLabel={t("Adicionar subtarefa")} style={styles.subsAction}>
                    <SymbolView name="plus" size={19} weight="medium" tintColor={colors.text2} />
                  </Pressable>
                )}
              </View>
              {subsOpen && task.children.length > 0 && (
                <View style={[styles.card, styles.list, { backgroundColor: colors.surfaceRaised }]}>
                  {task.children.map((child, index) => (
                    <TaskRow key={child.id} task={child} reference={app.reference} first={index === 0} onOpen={open} />
                  ))}
                </View>
              )}
              {!done && !task.recurrence && (
                <View style={[styles.addRow, { backgroundColor: colors.surfaceRaised }]}>
                  <SymbolView name="plus" size={17} weight="medium" tintColor={colors.text2} />
                  <TextInput spellCheck={spellcheck} ref={subtaskField} value={subtask} onChangeText={setSubtask} placeholder={t("Adicionar subtarefa")}
                    placeholderTextColor={colors.text2} selectionColor={colors.accent}
                    returnKeyType="done" submitBehavior="submit" onSubmitEditing={addSubtask}
                    style={[styles.addInput, { color: colors.text }]} accessibilityLabel={t("Adicionar subtarefa")} />
                </View>
              )}
              {task.recurrence && <Text style={[styles.hint, { color: colors.text2 }]}>{t("Tarefas recorrentes não recebem subtarefas.")}</Text>}
            </View>
          )}

          {hasAttachments && <TaskAttachmentsSection task={task} />}
          <TaskComments key={`comments:${task.id}`} task={task} />
        </View>
        {picking === "date" && (
          <DatePickerSheet label={t("Data")} value={task.dueDate} reference={app.reference}
            clearLabel={task.recurrence ? undefined : t("Sem vencimento")}
            onPick={(value) => { if (value !== task.dueDate) app.reschedule(task, value); }}
            onClose={() => { setCustomTime(null); setPicking(null); }}
            accessory={customTime === null ? undefined : {
              label: t("Hora"), onClose: () => setCustomTime(null),
              onSave: () => { setTime(customTime); setCustomTime(null); },
              content: <NativeHost matchContents={{ vertical: true }}>
                <DatePicker selection={fromCivil(date, customTime)} displayedComponents={["hourAndMinute"]}
                  modifiers={[datePickerStyle("wheel"), labelsHidden()]} onDateChange={(value) => setCustomTime(civilTime(value))} />
              </NativeHost>,
            }}
            footer={<NativeHost matchContents={{ vertical: true }}>
              <VStack spacing={0}>
                {timeMenu(true)}
                {(rule || canRepeat) && (
                  <Menu label={<ScheduleRow icon="repeat" label={t("Repetir")} value={repeatLabel ?? t("Nenhum")} />}>
                    {repeatChoices}
                  </Menu>
                )}
              </VStack>
            </NativeHost>} />
        )}
        {picking === "deadline" && (
          <DatePickerSheet label={t("Prazo")} value={task.deadline} reference={app.reference} clearLabel={t("Sem prazo")}
            onPick={(deadline) => { if (deadline !== task.deadline) void save({ deadline }); }} onClose={() => setPicking(null)} />
        )}

        {hasAttachments && (
          <AudioRecorderModal open={recording} maxBytes={attachmentLimits().maxBytes} onClose={() => setRecording(false)}
            onRecorded={(file) => attachFiles(task.id, [file])} onPickFile={() => void pickFiles()} />
        )}
      </View>
    </DetailSheet>
  );
}

const styles = StyleSheet.create({
  center: { height: 160, alignItems: "center", justifyContent: "center" },
  body: { paddingHorizontal: 16, paddingTop: 12, gap: 20 },
  top: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, minHeight: 48 },
  topTitle: { flex: 1, minWidth: 0 },
  editorHeading: { fontFamily: fonts.bold, fontSize: 17, textAlign: "center" },
  editor: { padding: 18, gap: 16 },
  reading: { gap: 20 },
  hidden: { display: "none" },
  card: { borderRadius: 28 },
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: 14, paddingHorizontal: 18, paddingTop: 18, paddingBottom: 6 },
  check: { paddingTop: 4 },
  ring: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontFamily: fonts.medium, fontSize: 20, lineHeight: 27, padding: 0 },
  struck: { textDecorationLine: "line-through" },
  descRow: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 10 },
  rowIcon: { width: 20, height: 20, marginTop: 1 },
  grow: { flex: 1, minWidth: 0 },
  descriptionInput: { fontFamily: fonts.text, fontSize: 15, lineHeight: 22, minHeight: 88, padding: 0, textAlignVertical: "top" },
  row: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 52, marginHorizontal: 18 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 50, marginRight: 18 },
  linkText: { fontFamily: fonts.text, fontSize: 16 },
  picker: { marginHorizontal: 16 },
  chips: { marginTop: 8, marginBottom: 18 },
  subs: { gap: 8 },
  subsHead: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 6, paddingRight: 2 },
  subsAction: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  subsTitle: { fontFamily: fonts.bold, fontSize: 17 },
  subsCount: { fontFamily: fonts.text, fontSize: 14 },
  list: { overflow: "hidden" },
  addRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, minHeight: 52, borderRadius: 999 },
  addInput: { flex: 1, fontFamily: fonts.medium, fontSize: 16, paddingVertical: 14 },
  hint: { fontFamily: fonts.text, fontSize: 13, paddingHorizontal: 4 },
});
