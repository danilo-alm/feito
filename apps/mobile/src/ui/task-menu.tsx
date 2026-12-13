import { Button, Divider, Menu, Picker, Section, Text } from "@expo/ui/swift-ui";
import { pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import type { Priority, TaskItem } from "@feito/core/types";
import { PRIORITIES, PRIORITY_NAMES, quickDates } from "@feito/ui/client/task-options";
import { useApp } from "../app-context";
import { useT } from "./i18n";

export { PRIORITIES };

export function usePriorityLabel() {
  const t = useT();
  return (priority: Priority) => t(PRIORITY_NAMES[priority]);
}

const QUICK_DATE_SYMBOLS = { today: "calendar", tomorrow: "sun.max", weekend: "sofa", nextWeek: "calendar.badge.clock" } as const;

/** The shared quick dates (today, tomorrow, the weekend and next week), with their SF Symbols. */
export function useQuickDates() {
  const app = useApp();
  const t = useT();
  return quickDates(app.reference).map(({ key, label, date }) => ({ label: t(label), date, icon: QUICK_DATE_SYMBOLS[key] }));
}

/** Items of the long-press menu of a task: the same actions as the web's task menu, as a system menu. */
export function TaskMenuItems({ task, onOpen, onRemoved }: { task: TaskItem; onOpen?: () => void; onRemoved?: () => void }) {
  const app = useApp();
  const t = useT();
  const priorityLabel = usePriorityLabel();
  const dates = useQuickDates();
  const done = task.status === "completed";
  return (
    <>
      <Section>
        <Button label={done ? t("Reabrir") : t("Concluir")} systemImage={done ? "arrow.uturn.backward.circle" : "checkmark.circle"}
          onPress={() => done ? app.reopen(task) : app.complete(task)} />
        {onOpen && <Button label={t("Abrir")} systemImage="arrow.up.left.and.arrow.down.right" onPress={onOpen} />}
      </Section>
      {!done && (
        <Section>
          <Menu label={t("Agendar")} systemImage="calendar">
            {dates.map((item) => (
              <Button key={item.label} label={item.label} systemImage={item.icon} onPress={() => app.reschedule(task, item.date)} />
            ))}
            {task.dueDate && !task.recurrence && (
              <Button label={t("Sem data")} systemImage="calendar.badge.minus" onPress={() => app.reschedule(task, null)} />
            )}
          </Menu>
          <Picker label={t("Prioridade")} systemImage="flag" selection={task.priority} modifiers={[pickerStyle("menu")]}
            onSelectionChange={(priority: Priority) => app.setPriority(task, priority)}>
            {PRIORITIES.map((priority) => <Text key={priority} modifiers={[tag(priority)]}>{priorityLabel(priority)}</Text>)}
          </Picker>
          <Button label={t("Duplicar")} systemImage="plus.square.on.square" onPress={() => app.duplicate(task)} />
        </Section>
      )}
      <Divider />
      <Button label={t("Excluir")} systemImage="trash" role="destructive" onPress={() => void app.remove(task).then((removed) => { if (removed) onRemoved?.(); })} />
    </>
  );
}
