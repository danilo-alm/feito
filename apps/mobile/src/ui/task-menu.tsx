import { Button, Divider, Menu, Picker, Section, Text } from "@expo/ui/swift-ui";
import { pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import type { Priority, TaskItem } from "@feito/core/types";
import { quickDates } from "@feito/ui/client/task-options";
import { useApp } from "../app-context";
import { useT } from "./i18n";

export const PRIORITIES: Priority[] = [1, 2, 3, 4];

export function usePriorityLabel() {
  const t = useT();
  return (priority: Priority) => priority < 4 ? t("Prioridade {0}", [priority]) : t("Sem prioridade");
}

/** Today, tomorrow, the weekend and next week: the quick dates of the web's schedule picker. */
function useQuickDates() {
  const app = useApp();
  const t = useT();
  const icons = { today: "calendar", tomorrow: "sun.max", weekend: "sofa", nextWeek: "calendar.badge.clock" } as const;
  return quickDates(app.reference).map(({ key, label, date }) => ({ label: t(label), date, icon: icons[key] }));
}

/** Items of the long-press menu of a task: the same actions as the web's task menu, as a system menu. */
export function TaskMenuItems({ task, onOpen, onChooseDate, onRemoved }: {
  task: TaskItem; onOpen?: () => void; onChooseDate: () => void; onRemoved?: () => void;
}) {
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
            <Button label={t("Escolher data…")} systemImage="calendar" onPress={onChooseDate} />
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

/** An item of `TaskRowMenu`, the system menu that the native task row draws itself. */
export type NativeMenuItem = {
  id?: string;
  title?: string;
  image?: string;
  destructive?: boolean;
  checked?: boolean;
  inline?: boolean;
  children?: NativeMenuItem[];
};

/**
 * The same actions as `TaskMenuItems`, as data for the native task row, which builds the system menu
 * itself so that the menu and dragging the row share one touch. `onAction` runs the item chosen.
 */
export function useTaskRowMenu(task: TaskItem, onChooseDate: () => void, onOpen?: () => void) {
  const app = useApp();
  const t = useT();
  const priorityLabel = usePriorityLabel();
  const dates = useQuickDates();
  const done = task.status === "completed";
  const menu: NativeMenuItem[] = [
    { inline: true, children: [
      { id: "toggle", title: done ? t("Reabrir") : t("Concluir"), image: done ? "arrow.uturn.backward.circle" : "checkmark.circle" },
      ...onOpen ? [{ id: "open", title: t("Abrir"), image: "arrow.up.left.and.arrow.down.right" }] : [],
    ] },
    ...done ? [] : [{ inline: true, children: [
      { title: t("Agendar"), image: "calendar", children: [
        ...dates.map((item, index) => ({ id: `date:${index}`, title: item.label, image: item.icon })),
        { id: "date:choose", title: t("Escolher data…"), image: "calendar" },
        ...task.dueDate && !task.recurrence ? [{ id: "date:none", title: t("Sem data"), image: "calendar.badge.minus" }] : [],
      ] },
      { title: t("Prioridade"), image: "flag", children: PRIORITIES.map((priority) => ({
        id: `priority:${priority}`, title: priorityLabel(priority), checked: task.priority === priority,
      })) },
      { id: "duplicate", title: t("Duplicar"), image: "plus.square.on.square" },
    ] }],
    { inline: true, children: [{ id: "remove", title: t("Excluir"), image: "trash", destructive: true }] },
  ];
  const onAction = (id: string) => {
    if (id === "toggle") done ? app.reopen(task) : app.complete(task);
    else if (id === "open") onOpen?.();
    else if (id === "duplicate") app.duplicate(task);
    else if (id === "remove") void app.remove(task);
    else if (id === "date:choose") onChooseDate();
    else if (id === "date:none") app.reschedule(task, null);
    else if (id.startsWith("date:")) app.reschedule(task, dates[Number(id.slice(5))].date);
    else if (id.startsWith("priority:")) app.setPriority(task, Number(id.slice(9)) as Priority);
  };
  return { menu, onAction };
}
