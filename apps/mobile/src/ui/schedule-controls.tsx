import { Button, HStack, Image, Menu, Picker, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import { disabled, font, foregroundStyle, frame, lineLimit, tag } from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";
import { ruleOptions } from "@feito/core/domain/recurrence";
import type { Frequency, TaskItem } from "@feito/core/types";
import { formatTime, recurrenceLabel, timeRange } from "@feito/ui/client/dates";
import { inSentence } from "@feito/ui/client/locale";
import { editTask } from "@feito/ui/client/task-mutations";
import { REPEAT_PRESETS } from "@feito/ui/client/task-options";
import { useApp } from "../app-context";
import { useT } from "./i18n";
import { NativeHost } from "./native-host";
import { useColors } from "./theme";

const TIMES = ["09:00", "12:00", "15:00", "18:00", "20:00"];
const NONE = "none";

export type DateSchedule = {
  time: string | null;
  durationMinutes?: number | null;
  repeat: { frequency: Frequency; interval?: number } | null;
  canRepeat: boolean;
  onTime: (time: string | null) => void;
  onRepeat: (frequency: Frequency | null) => void;
};

export function useTaskSchedule(task: TaskItem): DateSchedule {
  const app = useApp();
  const t = useT();
  const rule = task.recurrenceRule ?? task.recurrence;
  const date = task.dueDate ?? app.reference;
  return {
    time: task.dueTime,
    durationMinutes: task.durationMinutes,
    repeat: rule,
    canRepeat: !task.parentId && task.subtasks.total === 0,
    onTime: (time) => {
      if (time === task.dueTime) return;
      void app.run(() => editTask(app.taskContext, task, {
        ...time && !task.dueDate && { dueDate: date },
        dueTime: time, ...!time && { durationMinutes: null },
      }));
    },
    onRepeat: (frequency) => {
      if (!frequency && !rule || frequency === rule?.frequency) return;
      const recurrence = frequency ? { frequency, ...(rule ? ruleOptions(rule) : {}) } : null;
      void app.run(() => editTask(app.taskContext, task, {
        ...recurrence && !task.dueDate && { dueDate: date },
        recurrence: recurrence ? { ...recurrence, anchorDate: date, time: task.dueTime } : null,
      }), { success: recurrence ? t("Repete: {0}", [inSentence(recurrenceLabel(recurrence))]) : t("Repetição removida") });
    },
  };
}

export function ScheduleTimeMenu({ label, time, onPick, onCustom }: {
  label: ReactNode; time: string | null; onPick: (time: string | null) => void; onCustom: () => void;
}) {
  const { timeFormat } = useApp();
  const t = useT();
  return (
    <Menu label={label}>
      {TIMES.map((option) => <Button key={option} label={formatTime(option, timeFormat)} onPress={() => onPick(option)} />)}
      <Button label={t("Escolher horário…")} systemImage="clock" onPress={onCustom} />
      {time && <Button label={t("Remover horário")} systemImage="xmark" role="destructive" onPress={() => onPick(null)} />}
    </Menu>
  );
}

export function ScheduleRepeatChoices({ repeat, onPick }: { repeat: DateSchedule["repeat"]; onPick: DateSchedule["onRepeat"] }) {
  const t = useT();
  return (
    <Picker selection={repeat?.frequency ?? NONE} onSelectionChange={(value: Frequency | typeof NONE) => onPick(value === NONE ? null : value)}>
      <Text modifiers={[tag(NONE)]}>{t("Não repete")}</Text>
      {REPEAT_PRESETS.map(({ frequency, label }) => <Text key={frequency} modifiers={[tag(frequency)]}>{t(label)}</Text>)}
    </Picker>
  );
}

function ScheduleRow({ icon, label, value }: { icon: "clock" | "repeat"; label: string; value: string }) {
  const colors = useColors();
  return (
    <HStack spacing={10} modifiers={[frame({ height: 40 })]}>
      <Image systemName={icon} size={18} color={colors.text2} />
      <Text modifiers={[font({ family: "Inter", size: 15, weight: "semibold" }), foregroundStyle(colors.text)]}>{label}</Text>
      <Spacer />
      <Text modifiers={[font({ family: "Inter", size: 14 }), foregroundStyle(colors.text2), lineLimit(1)]}>{value}</Text>
      <Image systemName="chevron.right" size={12} color={colors.text2} />
    </HStack>
  );
}

export function ScheduleFooter({ schedule, onCustomTime }: { schedule: DateSchedule; onCustomTime: () => void }) {
  const { timeFormat } = useApp();
  const t = useT();
  const { time, durationMinutes, repeat, canRepeat, onTime, onRepeat } = schedule;
  return (
    <NativeHost matchContents={{ vertical: true }}>
      <VStack spacing={0}>
        <ScheduleTimeMenu label={<ScheduleRow icon="clock" label={t("Hora")} value={time ? timeRange(time, durationMinutes ?? null, timeFormat) : t("Nenhum")} />}
          time={time} onPick={onTime} onCustom={onCustomTime} />
        <Menu label={<ScheduleRow icon="repeat" label={t("Repetir")} value={repeat ? recurrenceLabel(repeat) : t("Nenhum")} />}
          modifiers={[disabled(!canRepeat)]}>
          <ScheduleRepeatChoices repeat={repeat} onPick={onRepeat} />
        </Menu>
      </VStack>
    </NativeHost>
  );
}
