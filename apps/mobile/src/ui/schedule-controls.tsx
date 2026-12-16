import { Button, Divider, HStack, Image, Menu, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import { buttonStyle, contentShape, disabled, font, foregroundStyle, frame, lineLimit, menuOrder, shapes } from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";
import { ruleOptions } from "@feito/core/domain/recurrence";
import type { TaskItem } from "@feito/core/types";
import { recurrenceLabel, timeRange } from "@feito/ui/client/dates";
import { inSentence } from "@feito/ui/client/locale";
import { editTask } from "@feito/ui/client/task-mutations";
import { isCustomRepeat, REPEAT_PRESETS, repeatMenuHint, sameRepeat, type RepeatRule } from "@feito/ui/client/task-options";
import { useApp } from "../app-context";
import { useT } from "./i18n";
import { NativeHost } from "./native-host";
import { useColors } from "./theme";

export type DateSchedule = {
  time: string | null;
  durationMinutes: number | null;
  repeat: RepeatRule | null;
  /** The custom repetition can end on it. */
  deadline: string | null;
  canRepeat: boolean;
  onTime: (time: string | null, durationMinutes: number | null) => void;
  onRepeat: (rule: RepeatRule | null) => void;
};

/** Time, duration and repetition of a saved task. A time or a repetition on a task without a date schedules it for today. */
export function useTaskSchedule(task: TaskItem): DateSchedule {
  const app = useApp();
  const t = useT();
  const rule = task.recurrenceRule ?? task.recurrence;
  const repeat = rule ? { frequency: rule.frequency, ...ruleOptions(rule) } : null;
  const date = task.dueDate ?? app.reference;
  return {
    time: task.dueTime,
    durationMinutes: task.durationMinutes,
    repeat,
    deadline: task.deadline,
    canRepeat: !task.parentId && task.subtasks.total === 0,
    onTime: (time, durationMinutes) => {
      if (time === task.dueTime && (durationMinutes ?? null) === (task.durationMinutes ?? null)) return;
      void app.run(() => editTask(app.taskContext, task, {
        ...time && !task.dueDate && { dueDate: date }, dueTime: time, durationMinutes: time ? durationMinutes : null,
      }), { success: time ? t("Hora: {0}", [timeRange(time, durationMinutes, app.timeFormat)]) : t("Horário removido") });
    },
    onRepeat: (next) => {
      if (sameRepeat(next, repeat)) return;
      void app.run(() => editTask(app.taskContext, task, {
        ...next && !task.dueDate && { dueDate: date },
        recurrence: next ? { ...next, anchorDate: date, time: task.dueTime } : null,
      }), { success: next ? t("Repete: {0}", [inSentence(recurrenceLabel(next))]) : t("Repetição removida") });
    },
  };
}

/**
 * The system menu of Repetir: no repetition, the presets with when each comes back, and Personalizar…, which opens
 * its own sheet. The order stays fixed when the menu opens upward.
 */
export function ScheduleRepeatMenu({ label, repeat, date, canRepeat = true, onPick, onCustom }: {
  label: ReactNode; repeat: RepeatRule | null; date: string; canRepeat?: boolean;
  onPick: (rule: RepeatRule | null) => void; onCustom: () => void;
}) {
  const t = useT();
  const custom = !!repeat && isCustomRepeat(repeat);
  const item = (key: string, selected: boolean, name: string, hint: string, onPress: () => void) => (
    <Button key={key} onPress={onPress}>
      <Text>{name}</Text>
      {hint ? <Text>{hint}</Text> : <></>}
      {selected ? <Image systemName="checkmark" /> : <></>}
    </Button>
  );
  return (
    <Menu label={label} modifiers={[menuOrder("fixed"), buttonStyle("plain"), disabled(!canRepeat)]}>
      {item("none", !repeat, t("Não repete"), "", () => onPick(null))}
      <Divider />
      {REPEAT_PRESETS.map(({ frequency, label: name }) => item(frequency, !custom && repeat?.frequency === frequency, t(name),
        repeatMenuHint(frequency, date, t), () => onPick({ frequency })))}
      <Divider />
      <Button key="custom" onPress={onCustom}>
        <Text>{t("Personalizar…")}</Text>
        {custom ? <Text>{recurrenceLabel(repeat)}</Text> : <></>}
        <Image systemName={custom ? "checkmark" : "slider.horizontal.3"} />
      </Button>
    </Menu>
  );
}

function ScheduleRow({ icon, label, value }: { icon: "clock" | "repeat"; label: string; value: string }) {
  const colors = useColors();
  return (
    <HStack spacing={10} modifiers={[frame({ height: 40 }), contentShape(shapes.rectangle())]}>
      <Image systemName={icon} size={18} color={colors.text2} />
      <Text modifiers={[font({ family: "Inter", size: 15, weight: "semibold" }), foregroundStyle(colors.text)]}>{label}</Text>
      <Spacer />
      <Text modifiers={[font({ family: "Inter", size: 14 }), foregroundStyle(colors.text2), lineLimit(1)]}>{value}</Text>
      <Image systemName="chevron.right" size={12} color={colors.text2} />
    </HStack>
  );
}

/** Hora and Repetir at the foot of the date sheet: Hora opens its own sheet, Repetir the system menu. */
export function ScheduleFooter({ schedule, date, onTime, onCustomRepeat }: {
  schedule: DateSchedule; date: string; onTime: () => void; onCustomRepeat: () => void;
}) {
  const { timeFormat } = useApp();
  const t = useT();
  const { time, durationMinutes, repeat, canRepeat, onRepeat } = schedule;
  return (
    <NativeHost matchContents={{ vertical: true }}>
      <VStack spacing={0}>
        <Button onPress={onTime} modifiers={[buttonStyle("plain")]}>
          <ScheduleRow icon="clock" label={t("Hora")} value={time ? timeRange(time, durationMinutes, timeFormat) : t("Nenhum")} />
        </Button>
        <ScheduleRepeatMenu repeat={repeat} date={date} canRepeat={canRepeat} onPick={onRepeat} onCustom={onCustomRepeat}
          label={<ScheduleRow icon="repeat" label={t("Repetir")} value={repeat ? recurrenceLabel(repeat) : t("Nenhum")} />} />
      </VStack>
    </NativeHost>
  );
}
