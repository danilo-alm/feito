import {
  childrenOf, groupTasks, isActive, recordExists, sameGroup, taskDescendants, type Product, type Task, type TaskGroup,
} from "../domain/product";
import { trackPostponement } from "../domain/history";
import { nextOccurrenceDate, seriesContinues, startRule } from "../domain/recurrence";
import { taskAncestors } from "../domain/task-tree";
import { ApiError } from "./errors";
import {
  civilDate, type CompleteTaskInput, type CreateTaskInput, type EditTaskInput, type SetRecurrenceInput,
  type TaskMoveInput, type UndoTaskCompletionInput,
} from "../validation/product";
import { inboxProject, taskDetail, taskItem } from "./product-dto";
import { taskChanges } from "./task-changes";
import {
  labelSelection, nextRevision, requireRevision, validateSection, validation, visibleRecord, writableProject, writableTask,
} from "./product-rules";
import type { MutationScope, ProductPort, TaskAccess, TaskField, TaskSelector } from "./port";

export function createTasksService<Access>({
  allocateId, mutateProduct, readTaskDetail, requiresTaskRevision,
}: Pick<ProductPort<Access>, "allocateId" | "mutateProduct" | "readTaskDetail" | "requiresTaskRevision">) {
  function mutateTasks<T>(
    access: TaskAccess<Access>,
    scope: MutationScope,
    apply: Parameters<typeof mutateProduct<T>>[2],
    options?: Parameters<typeof mutateProduct<T>>[3],
  ) {
    return mutateProduct(access, scope, (draft, original, history, revision) => {
      const value = apply(draft, original, history, revision);
      if (access.receiveChanges) access.receiveChanges(taskChanges(original, draft, revision));
      return value;
    }, options);
  }

  function projectFor(product: Product, id: string) {
    return writableProject(visibleRecord(product.projects, id));
  }

  function parentFor(product: Product, id: string, projectId: string, taskId?: string) {
    const parent = visibleRecord(product.tasks, id);
    if (!isActive(parent) || parent.occurrenceId || parent.projectId !== projectId) {
      throw new ApiError(422, "INVALID_PARENT", "Escolha uma tarefa ativa e sem recorrência no projeto de destino.");
    }
    if (taskId) {
      if (parent.id === taskId) throw new ApiError(422, "INVALID_PARENT", "Uma tarefa não pode ser seu próprio pai.");
      for (const ancestor of taskAncestors(parent, product.tasks)) {
        if (ancestor.id === taskId) throw new ApiError(422, "INVALID_PARENT", "Uma tarefa não pode ficar abaixo de uma de suas subtarefas.");
      }
    }
    return parent;
  }

  function loadedTask(product: Product, id: string) {
    const task = visibleRecord(product.tasks, id);
    projectFor(product, task.projectId);
    return task;
  }

  function taskRevision(product: Product, task: Task, revision: number) {
    requireRevision(task, revision, () => taskDetail(product, task));
  }

  function validateSchedule(dueDate: string | null, dueTime: string | null, durationMinutes: number | null = null) {
    if (dueTime !== null && dueDate === null) throw validation("dueTime", "Informe uma data para definir o horário.");
    if (durationMinutes !== null && dueTime === null) throw validation("durationMinutes", "Informe um horário para definir a duração.");
  }


  function notAllowedRecurrence() {
    return new ApiError(422, "RECURRENCE_NOT_ALLOWED", "A recorrência exige uma tarefa raiz sem filhos.");
  }

  function saveTask(product: Product, original: Product, task: Task) {
    const updated = nextRevision(original.tasks, task);
    product.tasks.set(updated.id, updated);
    return updated;
  }

  function reopenAncestors(product: Product, original: Product, task: Task) {
    let reopenedParentId: string | null = null;
    for (const parent of taskAncestors(task, product.tasks)) {
      if (isActive(parent)) break;
      saveTask(product, original, { ...parent, data: { ...parent.data, completedAt: null } });
      reopenedParentId ??= parent.id;
    }
    return reopenedParentId;
  }

  function insertTask(product: Product, original: Product, id: string, occurrenceId: string | null, input: CreateTaskInput) {
    if (recordExists(original, original.tasks, id)) throw new ApiError(409, "DESKTOP_ID_UNAVAILABLE", "O identificador já foi usado.");
    const suppliedParent = input.parentId ? visibleRecord(product.tasks, input.parentId) : null;
    const projectId = suppliedParent?.projectId ?? input.projectId ?? inboxProject(product).id;
    projectFor(product, projectId);
    const parent = suppliedParent ? parentFor(product, suppliedParent.id, projectId) : null;
    const sectionId = parent ? parent.sectionId : input.sectionId ?? null;
    validateSection(product, projectId, sectionId);
    if (parent && input.recurrence) throw notAllowedRecurrence();

    const anchorDate = input.recurrence?.anchorDate ?? input.dueDate ?? null;
    if (input.recurrence && anchorDate === null) {
      throw validation("recurrence", "Informe uma data de âncora ou de agendamento.");
    }
    const dueTime = input.dueTime === undefined ? input.recurrence?.time ?? null : input.dueTime;
    const recurrenceRule = input.recurrence && anchorDate
      ? startRule(input.recurrence, anchorDate, input.recurrence.time === undefined ? dueTime : input.recurrence.time)
      : null;
    const dueDate = recurrenceRule && (input.dueDate ?? anchorDate) === anchorDate
      ? recurrenceRule.anchorDate : input.dueDate ?? null;
    const durationMinutes = input.durationMinutes ?? null;
    validateSchedule(dueDate, dueTime, durationMinutes);

    const group = { projectId, sectionId, parentId: parent?.id ?? null };
    const position = (groupTasks(product, group).at(-1)?.data.position ?? -1) + 1;
    const labelIds = labelSelection(product, input.labelIds ?? []);
    const task = saveTask(product, original, {
      ...group, id, revision: 1, occurrenceId,
      data: {
        title: input.title,
        description: input.description ?? "",
        priority: input.priority ?? 4,
        createdAt: product.now.toString(),
        completedAt: null,
        dueDate, dueTime, durationMinutes, deadline: input.deadline ?? null, position, recurrenceRule,
      },
    });
    if (labelIds.length) product.taskLabels.set(id, labelIds);
    const anchorId = input.beforeId ?? input.afterId;
    const anchor = anchorId ? product.tasks.get(anchorId) : undefined;
    if (anchor && sameGroup(anchor, task) && projectFor(product, projectId).data.view.sortMode === "manual") {
      applyTaskMove(product, original, task, { type: "position", ...group, beforeId: input.beforeId, afterId: input.afterId });
    }
    return taskDetail(product, visibleRecord(product.tasks, id));
  }

  function createTask(access: TaskAccess<Access>, input: CreateTaskInput) {
    const id = allocateId(access, 0);
    const occurrenceId = input.recurrence ? allocateId(access, 1) : null;
    const scope: MutationScope = {
      ids: [{ collection: "tasks", id }],
      tasks: input.parentId
        ? [{ family: input.parentId }]
        : [input.projectId
          ? { group: { projectId: input.projectId, sectionId: input.sectionId ?? null, parentId: null } }
          : { inboxRoot: true }],
      ...(!input.parentId && input.sectionId ? { sections: [input.sectionId] } : {}),
    };
    return mutateTasks(access, scope, (product, original) => insertTask(product, original, id, occurrenceId, input));
  }

  function duplicateTask(access: TaskAccess<Access>, sourceId: string) {
    const id = allocateId(access, 0);
    const occurrenceId = allocateId(access, 1);
    return mutateTasks(access, {
      ids: [{ collection: "tasks", id }],
      tasks: [{ family: sourceId }, { groupOf: sourceId }],
    }, (product, original) => {
      const source = loadedTask(product, sourceId);
      const { title, description, priority, dueDate, dueTime, durationMinutes, deadline, recurrenceRule } = source.data;
      return insertTask(product, original, id, recurrenceRule ? occurrenceId : null, {
        title, description, priority, dueDate, dueTime, durationMinutes, deadline,
        projectId: source.projectId, sectionId: source.sectionId, parentId: source.parentId,
        labelIds: product.taskLabels.get(sourceId),
        recurrence: recurrenceRule ? (({ nominalDate: _nominal, ...rule }) => ({
          ...rule, anchorDate: dueDate ?? rule.anchorDate,
        }))(recurrenceRule) : undefined,
        afterId: sourceId,
      });
    });
  }

  async function getTask(access: TaskAccess<Access>, id: string) {
    const { product, task } = await readTaskDetail(access, id);
    return taskDetail(product, task);
  }

  const editFields: Record<Exclude<keyof EditTaskInput, "revision">, TaskField> = {
    title: "title", description: "description", priority: "priority",
    dueDate: "schedule", dueTime: "schedule", durationMinutes: "schedule", deadline: "schedule", recurrence: "schedule",
    labelIds: "labels", destination: "placement",
  };

  function editTask(access: TaskAccess<Access>, id: string, input: EditTaskInput) {
    const occurrenceId = input.recurrence ? allocateId(access, 0) : undefined;
    const needsGroup = input.priority !== undefined || input.dueDate !== undefined || input.dueTime !== undefined
      || input.recurrence !== undefined || input.destination !== undefined;
    const tasks: TaskSelector[] = [{ family: id }];
    if (needsGroup) tasks.push({ groupOf: id });
    if (input.destination) {
      tasks.push(
        { subtree: id },
        { group: { projectId: input.destination.projectId, sectionId: input.destination.sectionId, parentId: null } },
      );
    }
    const scope: MutationScope = {
      tasks,
      ...(input.destination?.sectionId ? { sections: [input.destination.sectionId] } : {}),
    };
    return mutateTasks(access, scope, (product, original, history) => {
      const current = writableTask(loadedTask(product, id));
      const accepted = { ...input };
      const touched: TaskField[] = [];
      for (const key of Object.keys(editFields) as Array<keyof typeof editFields>) {
        if (input[key] === undefined) continue;
        const field = editFields[key];
        if (history.canEditTaskField && !history.canEditTaskField(field)) delete accepted[key];
        else if (!touched.includes(field)) touched.push(field);
      }
      if (requiresTaskRevision(access)) taskRevision(product, current, input.revision);
      else if (touched.length === 0) {
        throw new ApiError(409, "DESKTOP_EDIT_SUPERSEDED", "Uma alteração mais recente já foi aplicada.");
      }
      history.touchedTaskFields = { id, fields: touched };
      const { revision: _revision, labelIds, recurrence, destination, ...fields } = accepted;
      const occurrence = recurrence && { ...recurrence, id: occurrenceId! };
      const task = recurrence === null ? withoutRecurrence(current) : current;
      if (!occurrence && task.occurrenceId && fields.dueDate === null) {
        throw validation("dueDate", "Encerre a recorrência antes de remover a data.");
      }
      const dueDate = fields.dueDate === undefined ? task.data.dueDate : fields.dueDate;
      const dueTime = fields.dueTime === undefined ? (dueDate === null ? null : task.data.dueTime) : fields.dueTime;
      // The time of the current occurrence is the time of the series.
      const rule = !occurrence && task.data.recurrenceRule && fields.dueTime !== undefined
        ? { ...task.data.recurrenceRule, time: dueTime } : task.data.recurrenceRule;
      const edited = { ...task, data: { ...task.data, ...fields, dueDate, dueTime, recurrenceRule: rule } };
      const timed = occurrence ? withRecurrence(product, edited, occurrence.id, occurrence) : edited;
      // Removing the time removes the duration that counted from it.
      const durationMinutes = fields.durationMinutes === undefined && timed.data.dueTime === null ? null : timed.data.durationMinutes;
      const scheduled = { ...timed, data: { ...timed.data, durationMinutes } };
      validateSchedule(scheduled.data.dueDate, scheduled.data.dueTime, scheduled.data.durationMinutes);
      if (labelIds !== undefined) {
        const labels = labelSelection(product, labelIds);
        if (labels.length) product.taskLabels.set(id, labels);
        else product.taskLabels.delete(id);
      }
      // A new rule sets the date of the series, so only a plain date change counts.
      const saved = saveTask(product, original, recurrence ? scheduled : {
        ...scheduled, data: trackPostponement(current.data, scheduled.data, product.now),
      });
      if (destination && (saved.parentId || !sameGroup(saved, { ...destination, parentId: null }))) {
        applyTaskMove(product, original, saved, { type: "root", ...destination });
      }
      return taskDetail(product, visibleRecord(product.tasks, id));
    });
  }

  function withRecurrence(
    product: Product, task: Task, occurrenceId: string, input: Omit<SetRecurrenceInput, "revision">,
  ): Task {
    if (task.parentId || childrenOf(product, task.id).length) throw notAllowedRecurrence();
    const time = input.time ?? null;
    const recurrenceRule = startRule(input, input.anchorDate, time);
    return {
      ...task,
      occurrenceId,
      data: {
        ...task.data, dueDate: recurrenceRule.anchorDate, dueTime: time,
        durationMinutes: time === null ? null : task.data.durationMinutes,
        recurrenceRule,
      },
    };
  }

  function withoutRecurrence(task: Task): Task {
    return { ...task, occurrenceId: null, data: { ...task.data, recurrenceRule: null } };
  }

  function setRecurrence(access: TaskAccess<Access>, id: string, input: SetRecurrenceInput) {
    const occurrenceId = allocateId(access, 0);
    return mutateTasks(access, { tasks: [{ family: id }, { groupOf: id }] }, (product, original) => {
      const task = writableTask(loadedTask(product, id));
      if (requiresTaskRevision(access)) taskRevision(product, task, input.revision);
      const { revision: _revision, ...rule } = input;
      return taskDetail(product, saveTask(product, original, withRecurrence(product, task, occurrenceId, rule)));
    });
  }

  function removeRecurrence(access: TaskAccess<Access>, id: string, revision: number) {
    return mutateTasks(access, { tasks: [{ family: id }, { groupOf: id }] }, (product, original) => {
      const task = writableTask(loadedTask(product, id));
      if (requiresTaskRevision(access)) taskRevision(product, task, revision);
      if (!task.occurrenceId) return taskDetail(product, task);
      return taskDetail(product, saveTask(product, original, withoutRecurrence(task)));
    });
  }

  function completeTask(access: TaskAccess<Access>, id: string, input: CompleteTaskInput) {
    const nextId = allocateId(access, 0);
    const occurrence = input.occurrenceId ? { taskId: id, occurrenceId: input.occurrenceId } : undefined;
    const scope: MutationScope = {
      tasks: occurrence ? [{ family: id }, { groupOf: id }] : [{ family: id }, { subtree: id }, { groupOf: id }],
      ...(occurrence ? { occurrence } : {}),
    };
    return mutateTasks(access, scope, (product, original, history) => {
      const task = visibleRecord(product.tasks, id);
      if (history.recorded) {
        return { task: taskItem(product, task), completedChildIds: [], alreadyProcessed: true };
      }

      projectFor(product, task.projectId);
      writableTask(task);
      if (occurrence && occurrence.occurrenceId !== task.occurrenceId) {
        throw new ApiError(409, "OCCURRENCE_STALE", "A ocorrência mudou. Atualize a tarefa e tente de novo.");
      }
      if (task.occurrenceId && !occurrence) {
        throw validation("occurrenceId", "Informe a ocorrência a concluir.");
      }
      if (requiresTaskRevision(access)) taskRevision(product, task, input.revision);

      const completedAt = product.now.toString();
      if (occurrence) {
        const { postponements, ...data } = task.data;
        const { recurrenceRule, dueDate, dueTime } = data;
        if (!recurrenceRule || !dueDate) throw new Error("Ocorrência sem agendamento.");
        const date = nextOccurrenceDate(recurrenceRule, dueDate, product.referenceDate);
        const continues = seriesContinues(recurrenceRule, date, data.deadline);
        if (continues && !civilDate.safeParse(date).success) throw validation("dueDate", "A próxima data excede o intervalo disponível.");
        history.completion = { ...occurrence, data: {
          nominalDate: recurrenceRule.nominalDate, dueDate, dueTime, completedAt,
          ...continues && { nextOccurrenceId: nextId },
          ...postponements && { postponements },
        } };
        if (!continues) {
          // The last occurrence closes the series. The task keeps its rule, so the completion can be undone.
          const ended = saveTask(product, original, { ...task, occurrenceId: null, data: { ...data, completedAt } });
          return { task: taskItem(product, ended), completedChildIds: [], alreadyProcessed: false };
        }
        const updated = saveTask(product, original, {
          ...task,
          occurrenceId: nextId,
          data: {
            ...data, dueDate: date, dueTime: recurrenceRule.time,
            recurrenceRule: { ...recurrenceRule, nominalDate: date },
          },
        });
        return { task: taskItem(product, updated), completedChildIds: [], alreadyProcessed: false };
      }

      const activeChildren = Array.from(taskDescendants(product, id), ({ task }) => task).filter(isActive);
      if (activeChildren.length && !input.includeChildren) {
        throw new ApiError(409, "HAS_ACTIVE_CHILDREN", "Confirme a conclusão das subtarefas ativas.", {
          activeChildCount: activeChildren.length,
        });
      }
      for (const child of activeChildren) {
        saveTask(product, original, { ...child, data: { ...child.data, completedAt } });
      }
      const updated = saveTask(product, original, { ...task, data: { ...task.data, completedAt } });
      return {
        task: taskItem(product, updated),
        completedChildIds: activeChildren.map((child) => child.id),
        alreadyProcessed: false,
      };
    });
  }

  function reopenTask(access: TaskAccess<Access>, id: string, revision: number) {
    return mutateTasks(access, { tasks: [{ family: id }, { groupOf: id }, { ancestors: id }] }, (product, original) => {
      const task = loadedTask(product, id);
      if (requiresTaskRevision(access)) taskRevision(product, task, revision);
      if (task.occurrenceId || isActive(task)) throw validation("revision", "Só tarefas avulsas concluídas podem ser reabertas.");
      const reopenedParentId = reopenAncestors(product, original, task);
      // A series that ended comes back as a single task.
      const updated = saveTask(product, original, { ...task, data: { ...task.data, completedAt: null, recurrenceRule: null } });
      return { task: taskItem(product, updated), reopenedParentId };
    });
  }

  function undoTaskCompletion(access: TaskAccess<Access>, id: string, input: UndoTaskCompletionInput) {
    const occurrence = input.occurrenceId ? { taskId: id, occurrenceId: input.occurrenceId } : undefined;
    const scope: MutationScope = {
      tasks: occurrence
        ? [{ family: id }, { groupOf: id }]
        : [
          { family: id }, { subtree: id }, { groupOf: id }, { ancestors: id },
          ...input.completedChildIds.map((childId): TaskSelector => ({ task: childId })),
        ],
      ...(occurrence ? { occurrence } : {}),
    };
    return mutateTasks(access, scope, (product, original, history) => {
      const task = loadedTask(product, id);
      if (requiresTaskRevision(access)) taskRevision(product, task, input.revision);

      if (occurrence) {
        const previous = history.previousCompletion;
        // A series that ended keeps its rule on the completed task, without a next occurrence.
        const ended = !!previous && previous.data.nextOccurrenceId === undefined && task.occurrenceId === null && !isActive(task);
        if (!history.recorded || !previous || !task.data.recurrenceRule || task.data.dueDate === null
          || !(ended || (task.occurrenceId && previous.data.nextOccurrenceId === task.occurrenceId))) {
          throw new ApiError(409, "UNDO_UNAVAILABLE", "Esta conclusão recorrente não pode mais ser desfeita.");
        }
        const { postponements: _current, ...data } = task.data;
        const { postponements } = previous.data;
        const restored = saveTask(product, original, {
          ...task,
          occurrenceId: previous.occurrenceId,
          data: {
            ...data, ...postponements && { postponements },
            completedAt: null,
            dueDate: previous.data.dueDate,
            dueTime: previous.data.dueTime,
            recurrenceRule: { ...task.data.recurrenceRule, nominalDate: previous.data.nominalDate },
          },
        });
        return { task: taskItem(product, restored), reopenedChildIds: [], reopenedParentId: null };
      }

      if (task.occurrenceId || isActive(task)) {
        throw new ApiError(409, "UNDO_UNAVAILABLE", "Esta conclusão não pode mais ser desfeita.");
      }

      const selected = new Set(input.completedChildIds);
      const toReopen = input.completedChildIds.map((childId) => visibleRecord(product.tasks, childId));
      for (const child of toReopen) {
        if (child.id === task.id || !child.parentId || child.data.completedAt !== task.data.completedAt
          || (child.parentId !== task.id && !selected.has(child.parentId))) {
          throw new ApiError(409, "UNDO_UNAVAILABLE", "Uma subtarefa mudou desde a conclusão.");
        }
      }
      for (const child of toReopen) {
        saveTask(product, original, { ...child, data: { ...child.data, completedAt: null } });
      }

      const reopenedParentId = reopenAncestors(product, original, task);
      const reopened = saveTask(product, original, { ...task, data: { ...task.data, completedAt: null } });
      return {
        task: taskItem(product, reopened), reopenedChildIds: input.completedChildIds, reopenedParentId,
      };
    }, occurrence ? { removeOccurrence: occurrence } : {});
  }

  function deleteTask(access: TaskAccess<Access>, id: string, revision: number, withChildren?: boolean) {
    return mutateTasks(access, { tasks: [{ family: id }, { subtree: id }, { groupOf: id }] }, (product) => {
      const task = loadedTask(product, id);
      if (requiresTaskRevision(access)) taskRevision(product, task, revision);
      const children = Array.from(taskDescendants(product, id), ({ task }) => task);
      if (children.length && !withChildren) {
        throw new ApiError(409, "HAS_CHILDREN", "Confirme a exclusão das subtarefas.", { childCount: children.length });
      }
      for (const removed of [...children, task]) {
        product.tasks.delete(removed.id);
        product.taskLabels.delete(removed.id);
      }
    });
  }

  function orderTasks(product: Product, original: Product, order: Task[]) {
    for (const [position, task] of order.entries()) {
      if (task !== product.tasks.get(task.id) || task.data.position !== position) {
        saveTask(product, original, { ...task, data: { ...task.data, position } });
      }
    }
  }

  type MoveTarget = TaskMoveInput["target"] | { type: "root"; projectId: string; sectionId: string | null };

  function moveDestination(product: Product, task: Task, target: MoveTarget) {
    if (target.type === "promote") {
      if (!task.parentId) throw validation("target", "Escolha uma subtarefa para promover.");
      const parent = visibleRecord(product.tasks, task.parentId);
      const group: TaskGroup = { projectId: parent.projectId, sectionId: parent.sectionId, parentId: parent.parentId };
      return { group, anchor: parent, after: true };
    }

    const destination = projectFor(product, target.projectId);
    if (target.type === "root") {
      validateSection(product, destination.id, target.sectionId);
      return {
        group: { projectId: destination.id, sectionId: target.sectionId, parentId: null },
        anchor: null, after: false,
      };
    }
    const anchorId = target.beforeId ?? target.afterId;
    const anchor = anchorId ? visibleRecord(product.tasks, anchorId) : null;
    if (anchor && destination.data.view.sortMode !== "manual") {
      throw new ApiError(409, "SORT_NOT_MANUAL", "Use a ordenação manual para inserir entre tarefas.");
    }
    const parent = target.parentId ? parentFor(product, target.parentId, destination.id, task.id) : null;
    if (target.sectionId !== null) visibleRecord(product.sections, target.sectionId);
    const group: TaskGroup = {
      projectId: destination.id,
      sectionId: parent ? parent.sectionId : target.sectionId,
      parentId: parent?.id ?? null,
    };
    validateSection(product, group.projectId, group.sectionId);
    if (anchor && (anchor.id === task.id || !sameGroup(anchor, group))) {
      throw new ApiError(422, "INVALID_ANCHOR", "Escolha outra tarefa do grupo de destino.");
    }
    if (parent && task.occurrenceId) throw notAllowedRecurrence();
    if (task.parentId && (task.projectId !== group.projectId || (parent && task.sectionId !== group.sectionId))) {
      throw new ApiError(422, "MUST_PROMOTE_FIRST", "Transforme a subtarefa em tarefa principal antes de movê-la para esse destino.");
    }
    return { group, anchor, after: !!target.afterId };
  }

  function applyTaskMove(product: Product, original: Product, task: Task, target: MoveTarget) {
    const { group, anchor, after } = moveDestination(product, task, target);
    const source: TaskGroup = { projectId: task.projectId, sectionId: task.sectionId, parentId: task.parentId };
    const destination = groupTasks(product, group).filter((sibling) => sibling.id !== task.id);
    const index = anchor ? destination.findIndex((sibling) => sibling.id === anchor.id) + Number(after) : destination.length;
    destination.splice(index, 0, { ...task, ...group });

    const groups = [];
    if (!sameGroup(source, group)) {
      const previous = groupTasks(product, source).filter((sibling) => sibling.id !== task.id);
      orderTasks(product, original, previous);
      groups.push({ ...source, orderedIds: previous.map((sibling) => sibling.id) });
    }
    orderTasks(product, original, destination);
    if (task.projectId !== group.projectId || task.sectionId !== group.sectionId) {
      for (const { task: child } of taskDescendants(product, task.id)) {
        saveTask(product, original, { ...child, projectId: group.projectId, sectionId: group.sectionId });
      }
    }
    groups.push({ ...group, orderedIds: destination.map((sibling) => sibling.id) });
    return groups;
  }

  function moveTask(access: TaskAccess<Access>, id: string, input: TaskMoveInput) {
    const { target } = input;
    let scope: MutationScope;
    if (target.type === "promote") {
      scope = { tasks: [{ family: id }, { groupOf: id }, { parentGroupOf: id }, { ancestors: id }] };
    } else {
      const anchorId = target.beforeId ?? target.afterId;
      const tasks: TaskSelector[] = [{ family: id }, { subtree: id }, { groupOf: id }];
      if (target.parentId) tasks.push({ family: target.parentId }, { ancestors: target.parentId });
      else tasks.push({ group: { projectId: target.projectId, sectionId: target.sectionId, parentId: null } });
      if (anchorId) tasks.push({ task: anchorId });
      scope = { tasks, ...(target.sectionId ? { sections: [target.sectionId] } : {}) };
    }
    return mutateTasks(access, scope, (product, original) => {
      const task = writableTask(loadedTask(product, id));
      if (requiresTaskRevision(access)) taskRevision(product, task, input.revision);
      const groups = applyTaskMove(product, original, task, input.target);
      return { task: taskItem(product, visibleRecord(product.tasks, id)), groups };
    });
  }

  return {
    createTask, duplicateTask, getTask, editTask, setRecurrence, removeRecurrence, completeTask, reopenTask,
    undoTaskCompletion, deleteTask, moveTask,
  };
}
