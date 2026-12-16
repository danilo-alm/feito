"use client";

import { Skeleton, SkeletonBlock, SkeletonRows } from "./skeleton";
import { useT } from "./language";
import { useSpellcheck } from "../client/device-preferences";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, ApiFailure } from "../client/api";
import { tagColor } from "../client/colors";
import { dateInSentence, dateLabel, dayOfMonth, dueTone, recurrenceLabel, timeRange } from "../client/dates";
import { useSidewaysScroll } from "../client/sideways-scroll";
import { useQuery } from "../client/store";
import { taskTextPatch } from "../client/task-text";
import { editTask } from "../client/task-mutations";
import type { DraftFields } from "@feito/core/types";
import { useTaskDraft } from "../client/task-drafts";
import type { EditTask, Label, TaskDetail as Detail } from "@feito/core/types";
import { attachFiles } from "../client/attachments";
import { useApp, type TaskSelection } from "./app";
import { AttachButton, DropOverlay, TaskAttachments, useAttachmentsEnabled, useFileDrop } from "./attachments";
import {
  DueIcon, IconCalendar, IconCheck, IconChevronDown, IconChevronRight, IconChevronUp, IconClock, IconCopy, IconDeadline, IconExternal, IconFocus, IconFlag, IconInbox, IconLink,
  IconMenu, IconMore, IconPaperclip, IconPlus, IconRepeat, IconTag, IconTrash, IconX,
} from "./icons";
import { ProjectGlyph } from "./project-style";
import { DatePicker, LabelPicker, PRIORITY_NAMES, PriorityMenu } from "./pickers";
import { taskSchedule } from "./task-schedule";
import { useTaskActions } from "./task-actions";
import { CommentComposer, TaskComments } from "./task-comments";
import { TaskContent } from "./task-content";
import { TaskDescription } from "./task-description";
import { DraftRestoredNote, editDraftContext } from "./task-editor";
import { TaskHistory } from "./task-history";
import { Checkbox } from "./task-row";
import { Collapse, useContentResize, useSticky, useReadReveal } from "./motion";
import { Dialog, MenuButton, Popover, ReadFallback, useContextMenu, useIsMobile, useIsTouch, useToast } from "./ui";
import { MENU_KEYS } from "../client/menu-keys";

type Pop = "date" | "time" | "deadline" | "repeat" | "priority" | "labels" | null;
type TextField = "title" | "description";
type TextDraft = { value: string; submitted?: boolean };
type TaskDraft = { taskId: string | null } & Partial<Record<TextField, TextDraft>>;

export function TaskDetailDialog({ selection, onClose }: { selection: TaskSelection | null; onClose: () => void }) {
  const t = useT();
  const taskId = selection?.id ?? null;
  const order = selection?.order ?? [];
  const index = taskId ? order.indexOf(taskId) : -1;
  const previousId = index > 0 ? order[index - 1] : undefined;
  const nextId = index >= 0 ? order[index + 1] : undefined;
  const app = useApp();
  const toast = useToast();
  const actions = useTaskActions();
  const taskKey = taskId ? `task:${taskId}` : null;
  const query = useQuery<Detail>(taskKey, () => api.tasks.get(taskId!));
  const loadedTask = query.data?.id === taskId ? query.data : undefined;
  const task = useSticky(loadedTask, !!loadedTask || !taskId || !!query.error);
  const switching = !!task && !loadedTask;
  const reveal = useReadReveal<HTMLDivElement>(loadedTask ? true : taskId && !switching && !query.error ? false : undefined, { key: taskId });
  const contextMenu = useContextMenu(!!loadedTask);
  const closeContextMenu = contextMenu.close;
  const labelsQuery = useQuery<{ labels: Label[] }>(taskId ? "labels" : null, api.labels.list);
  const displayedId = task?.id ?? null;
  const [draft, setDraft] = useState<TaskDraft>({ taskId: displayedId });
  if (draft.taskId !== displayedId) setDraft({ taskId: displayedId });
  const title = draft.title?.value ?? task?.title ?? "";
  const description = draft.description?.value ?? task?.description ?? "";
  // Texto ainda não salvo fica guardado neste dispositivo, com o mesmo contexto da edição em linha.
  const latestTask = useRef(loadedTask);
  latestTask.current = loadedTask;
  const draftTaskId = loadedTask && loadedTask.status !== "completed" ? loadedTask.id : null;
  const storedDraft = useTaskDraft(draftTaskId ? editDraftContext(draftTaskId) : null, (stored) => {
    const current = latestTask.current;
    if (!current || current.id !== draftTaskId) return false;
    const restore = (field: TextField): TextDraft | undefined => {
      const value = stored[field];
      return value !== undefined && value !== current[field] ? { value } : undefined;
    };
    const restored = { title: restore("title"), description: restore("description") };
    if (!restored.title && !restored.description) return false;
    setDraft((previous) => previous.taskId === current.id ? { ...previous, ...restored } : previous);
    return true;
  });
  const saveStoredDraft = storedDraft.save;
  useEffect(() => {
    if (draft.taskId !== draftTaskId) return;
    const fields: DraftFields = {};
    if (draft.title) fields.title = draft.title.value;
    if (draft.description) fields.description = draft.description.value;
    saveStoredDraft(fields);
  }, [draft, draftTaskId, saveStoredDraft]);
  const [pop, setPop] = useState<Pop>(null);
  const mobile = useIsMobile();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const mobileEditing = mobile && !!displayedId && editingId === displayedId && task?.status !== "completed";
  const editSavePending = useRef(false);
  // Em telas de toque, o foco inicial fica no diálogo para manter o teclado recolhido.
  const touch = useIsTouch();
  const [subtasksOpen, setSubtasksOpen] = useState(true);
  const [manualLink, setManualLink] = useState<string | null>(null);
  const anchors = useRef<Record<string, HTMLButtonElement | null>>({});
  const panel = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const titleField = useSidewaysScroll(titleRef);
  // No celular o título quebra linhas como no modelo de folha; Enter continua salvando.
  const titleArea = useRef<HTMLTextAreaElement>(null);
  // O título também recebe foco sozinho; só um clique ou uma digitação contam como edição em andamento.
  const editingTitle = useRef(false);
  const currentTaskId = useRef(taskId);
  currentTaskId.current = taskId;

  useEffect(() => closeContextMenu(), [taskId, closeContextMenu]);

  useLayoutEffect(() => {
    const area = titleArea.current;
    if (!area) return;
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight}px`;
  }, [title, mobile, mobileEditing, displayedId]);
  useContentResize(panel, !!taskId, displayedId);
  useLayoutEffect(() => {
    if (displayedId && panel.current) panel.current.scrollTop = 0;
  }, [displayedId, mobileEditing]);

  useEffect(() => {
    if (query.error instanceof ApiFailure && query.error.code === "NOT_FOUND") {
      toast(t("A tarefa não existe mais."), { bad: true });
      onClose();
    }
  }, [query.error, onClose, toast, t]);

  const hasAttachments = useAttachmentsEnabled();
  const canAttach = !!loadedTask && hasAttachments;
  const fileDrop = useFileDrop(canAttach, (files) => { if (loadedTask) attachFiles(loadedTask.id, files); });

  const completed = task?.status === "completed";
  const deadlineTone = (date: string) => dueTone(date, app.reference, !completed && date < app.reference);
  const project = task && (task.projectId === (app.nav?.inbox.projectId ?? app.me.inboxProjectId)
    ? { name: t("Entrada"), inbox: true }
    : { name: app.nav?.projects.find((item) => item.id === task.projectId)?.name ?? t("Projeto arquivado"), inbox: false });

  const save = (patch: Omit<EditTask, "revision">, success?: string) => task
    ? app.run(() => editTask(app.taskContext, task, patch), { success })
    : Promise.resolve();

  const changeLabels = (update: (current: string[]) => string[]) => {
    if (task) return app.run(() => editTask(app.taskContext, task, update));
  };

  const updateText = (field: TextField, value: string) => {
    setDraft((current) => ({ ...current, [field]: { value } }));
  };

  const commitText = (field: TextField) => {
    const change = draft[field];
    if (!task || !change || change.submitted) return;
    const value = field === "title" ? change.value.trim() : change.value;
    if (field === "title" && !value) {
      setDraft((current) => ({ ...current, title: undefined }));
      return;
    }
    const submitted = { value, submitted: true };
    setDraft((current) => ({ ...current, [field]: submitted }));
    // Se a gravação falhar, o texto continua no campo (e no rascunho) para tentar de novo.
    void save({ [field]: value }).then((saved) => {
      setDraft((current) => current[field] === submitted ? { ...current, [field]: saved === undefined ? { value } : undefined } : current);
    });
  };

  const textChanges = task ? taskTextPatch(task, { title: draft.title?.value, description: draft.description?.value }) : {};
  const editingChanged = textChanges.title !== undefined || textChanges.description !== undefined || !!draft.title && !title.trim();
  const enterEdit = () => {
    if (mobile && displayedId && !completed && !switching) {
      setPop(null);
      setEditingId(displayedId);
    }
  };
  const endEdit = () => {
    setEditingId((id) => id === displayedId ? null : id);
    if (currentTaskId.current === displayedId) panel.current?.focus({ preventScroll: true });
  };
  const saveEdit = async () => {
    if (editSavePending.current || !title.trim()) return;
    if (!editingChanged) { endEdit(); return; }
    editSavePending.current = true;
    setSavingEdit(true);
    const saved = await save(textChanges);
    editSavePending.current = false;
    setSavingEdit(false);
    if (saved === undefined) return;
    setDraft((current) => current === draft ? { taskId: displayedId } : current);
    endEdit();
  };
  const closeDetail = async () => {
    if (!mobileEditing) { onClose(); return; }
    if (editSavePending.current) return;
    if (editingChanged && !await app.confirm({
      title: t("Descartar alterações"), confirmLabel: t("Descartar alterações"), danger: true,
      alternative: title.trim() ? { label: t("Salvar alterações"), onSelect: () => void saveEdit() } : undefined,
    })) return;
    setDraft((current) => current.taskId === displayedId ? { taskId: displayedId } : current);
    storedDraft.discard();
    endEdit();
  };

  const closePop = () => setPop(null);
  const anchorRef = (key: string) => (node: HTMLButtonElement | null) => { anchors.current[key] = node; };
  const recurrenceBlocked = !!task && (!!task.parentId || task.subtasks.total > 0);
  const openRelatedTask = (id: string, relatedOrder?: readonly string[]) => {
    // Encerra a edição antes de tornar o conteúdo anterior inerte.
    panel.current?.focus({ preventScroll: true });
    setPop(null);
    app.openTask(id, relatedOrder);
  };
  const navigateWithArrows = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (mobileEditing && (event.key === "Escape" || event.key === "Enter" && (event.metaKey || event.ctrlKey)) && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      void saveEdit();
      return;
    }
    if (mobileEditing || event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    if (!(target instanceof HTMLElement) || !event.currentTarget.contains(target)) return;
    const isTitle = target === titleRef.current || target === titleArea.current;
    if (isTitle ? editingTitle.current : target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    const id = event.key === "ArrowUp" ? previousId : nextId;
    if (!id) return;
    event.preventDefault();
    openRelatedTask(id, order);
  };
  const taskLink = (id: string) => new URL(`/inbox?task=${encodeURIComponent(id)}`, window.location.origin).href;
  const copyLink = async (id: string) => {
    const link = taskLink(id);
    try {
      await navigator.clipboard.writeText(link);
      toast(t("Link da tarefa copiado"));
    } catch {
      if (currentTaskId.current === id) setManualLink(link);
    }
  };

  const menu = task && <MenuButton key={task.id} label={t("Ações da tarefa")} contextMenu={contextMenu} items={() => [
    ...mobile && (previousId || nextId) && !mobileEditing ? [
      { label: t("Mostrar tarefa anterior"), icon: <IconChevronUp />, disabled: !previousId, onSelect: () => previousId && openRelatedTask(previousId, order) },
      { label: t("Mostrar próxima tarefa"), icon: <IconChevronDown />, disabled: !nextId, onSelect: () => nextId && openRelatedTask(nextId, order) },
      "separator" as const,
    ] : [],
    ...(task.status === "active" ? [{ label: t("Focar nesta tarefa"), icon: <IconFocus />, accelerator: MENU_KEYS.focus, onSelect: () => actions.focus(task) }] : []),
    { label: t("Duplicar"), icon: <IconCopy />, accelerator: MENU_KEYS.duplicate, onSelect: () => void actions.duplicate(task) },
    ...(app.browserTools ? [
      { label: t("Copiar link para a tarefa"), icon: <IconLink />, accelerator: MENU_KEYS.copyLink, onSelect: () => void copyLink(task.id) },
      { label: t("Abrir em nova janela"), icon: <IconExternal />, accelerator: MENU_KEYS.newWindow, onSelect: () => {
        window.open(taskLink(task.id), "_blank", "noopener,popup");
      } },
    ] : []),
    "separator",
    { label: t("Excluir"), icon: <IconTrash />, danger: true, accelerator: MENU_KEYS.remove, onSelect: async () => {
      const removed = await actions.remove(task);
      if (removed && currentTaskId.current === task.id) onClose();
    } },
  ]}><IconMore /></MenuButton>;

  const togglePop = (key: Exclude<Pop, null>) => setPop(pop === key ? null : key);

  type TitleElement = HTMLInputElement | HTMLTextAreaElement;
  const spellCheck = useSpellcheck();
  const titleProps = {
    value: title, readOnly: completed || mobileEditing && savingEdit, maxLength: 500, spellCheck,
    onClick: enterEdit,
    onPointerDown: () => { editingTitle.current = true; },
    onChange: (event: React.ChangeEvent<TitleElement>) => { editingTitle.current = true; enterEdit(); updateText("title", event.target.value); },
    onBlur: (event: React.FocusEvent<TitleElement>) => {
      // Trocar de janela dispara blur, mas o cursor continua no campo.
      if (document.activeElement !== event.currentTarget) editingTitle.current = false;
      if (!mobile) commitText("title");
    },
    onKeyDown: (event: React.KeyboardEvent<TitleElement>) => {
      if (event.key === "Enter" && !event.nativeEvent.isComposing && !(mobile && (event.ctrlKey || event.metaKey))) {
        event.preventDefault();
        if (mobileEditing) void saveEdit();
        else if (mobile) enterEdit();
        else event.currentTarget.blur();
      }
      if (mobile || event.key !== "Escape" || !editingTitle.current || completed) return;
      // Esc salva e sai do campo; o diálogo só fecha no Esc seguinte.
      event.preventDefault();
      event.stopPropagation();
      if (!event.nativeEvent.isComposing) event.currentTarget.closest<HTMLElement>('[role="dialog"]')?.focus();
    },
  };

  const titleInput = (
    <>
      <label htmlFor="detail-title" className="sr-only">{t("Título")}</label>
      {mobile
        ? <textarea id="detail-title" ref={titleArea} className="title-input md-title-input" rows={1} {...titleProps} />
        : <input id="detail-title" ref={titleField} className="title-input" {...titleProps} />}
    </>
  );

  const descriptionField = (current: Detail) => (
    <TaskDescription key={current.id} defaultPreview toolbar id="detail-desc" className="desc-input" value={description} readOnly={completed} rows={1}
      placeholder={t("Descrição")} maxLength={10_000} style={{ color: description ? "var(--text)" : undefined }}
      editing={mobileEditing} onEdit={mobile ? enterEdit : undefined} disabled={mobileEditing && savingEdit}
      onValueChange={(value) => updateText("description", value)} onCommit={mobile ? undefined : () => commitText("description")} />
  );
  const draftNote = storedDraft.restored && (
    <DraftRestoredNote onDiscard={() => {
      setDraft({ taskId: displayedId });
      storedDraft.discard();
    }} />
  );

  const completedBanner = (current: Detail) => completed && (
    <div className="banner warn">
      {t("Tarefa concluída. Reabra para editar ou mover.")}<button type="button" className="btn ghost" style={{ marginLeft: "auto", height: 30, color: "var(--accent-text)" }}
        onClick={() => void actions.reopen(current)}>{t("Reabrir")}</button>
    </div>
  );

  const addSubtask = (current: Detail) => !completed && !current.recurrence && (
    <button type="button" className="add-task" onClick={() => app.openQuickAdd({ parentId: current.id })}>
      <span className="plus"><IconPlus /></span>{t("Adicionar subtarefa")}</button>
  );

  const subtaskRows = (current: Detail, withAdd = true) => (
    <>
      {current.children.map((child) => (
        <div key={child.id} className={`task${child.status === "completed" ? " done-t" : ""}`} style={{ background: "transparent" }}>
          <Checkbox task={child} onToggle={() => actions.toggle(child)} />
          <TaskContent task={child} actions={actions} showParent={false}
            onOpen={(id) => openRelatedTask(id, current.children.map((item) => item.id))} />
        </div>
      ))}
      {withAdd && addSubtask(current)}
    </>
  );

  /** Celular: cartão com título, descrição, origem e data; demais campos numa faixa rolável; subtarefas abaixo. */
  const mobileBody = (current: Detail) => {
    const tone = current.dueDate ? dueTone(current.dueDate, app.reference, !completed && current.dueDate < app.reference) : null;
    const labelNames = current.labels.map((label) => label.name).join(", ");
    return (
      <div className="md-body">
        {completedBanner(current)}
        <div className="md-card">
          <div className="md-title">
            {!mobileEditing && <Checkbox task={current} onToggle={() => actions.toggle(current)} />}
            <div className="md-grow">{titleInput}</div>
          </div>
          <div className="md-row md-desc">
            {!mobileEditing && <IconMenu className="md-ic" aria-hidden="true" />}
            <div className="md-grow">{descriptionField(current)}{draftNote}</div>
          </div>
          <div className="md-secondary" hidden={mobileEditing}>
            <div className="md-row md-origin">
              <button type="button" className="md-link" disabled={completed} onClick={() => actions.openMove(current)}
                aria-label={t("Projeto: {0}. Mover para…", [project?.name ?? ""])}>
                {project?.inbox ? <IconInbox className="ic-inbox" /> : <ProjectGlyph id={current.projectId} />}
                <span className="d-text">{project?.name}</span>
              </button>
              {current.parentId && current.origin?.parentTitle && (
                <>
                  <IconChevronRight className="md-sep" aria-hidden="true" />
                  <button type="button" className="md-link md-parent" onClick={() => openRelatedTask(current.parentId!)}
                    aria-label={t("Tarefa-pai: {0}", [current.origin.parentTitle])}>
                    <span className="d-text">{current.origin.parentTitle}</span>
                  </button>
                </>
              )}
            </div>
            <div className="md-row md-date">
              <button type="button" ref={anchorRef("date")} className={`md-link${tone ? ` tone-${tone}` : " md-placeholder"}`} disabled={completed}
                aria-haspopup="dialog" aria-expanded={pop === "date"} aria-label={current.dueDate ? undefined : t("Adicionar data")}
                onClick={() => togglePop("date")}>
                {current.dueDate && tone ? <DueIcon tone={tone} day={dayOfMonth(current.dueDate)} /> : <IconCalendar />}
                <span className="d-text">{current.dueDate ? dateLabel(current.dueDate, app.reference) : t("Data")}</span>
              </button>
              {current.dueDate && (
                <button type="button" ref={anchorRef("time")} className="md-link md-time" disabled={completed} aria-haspopup="dialog"
                  aria-label={current.dueTime ? t("Hora: {0}", [timeRange(current.dueTime, current.durationMinutes, app.timeFormat)]) : t("Adicionar horário")} onClick={() => togglePop("time")}>
                  <IconClock /><span className="d-text">{current.dueTime ? timeRange(current.dueTime, current.durationMinutes, app.timeFormat) : t("Hora")}</span>
                </button>
              )}
            </div>
            <div className="md-chips">
              <button type="button" ref={anchorRef("priority")} className={`pill p${current.priority}${current.priority < 4 ? " on" : ""}`} disabled={completed}
                aria-haspopup="listbox" aria-label={t("Prioridade: {0}", [t(PRIORITY_NAMES[current.priority])])} onClick={() => togglePop("priority")}>
                <IconFlag style={{ color: "var(--pc)" }} />{current.priority < 4 ? `P${current.priority}` : t("Prioridade")}
              </button>
              <button type="button" ref={anchorRef("deadline")} className={`pill${current.deadline ? ` on tone-${deadlineTone(current.deadline)}` : ""}`}
                disabled={completed} aria-haspopup="dialog" aria-expanded={pop === "deadline"}
                aria-label={current.deadline ? t("Prazo: {0}", [dateLabel(current.deadline, app.reference)]) : t("Adicionar prazo")}
                onClick={() => togglePop("deadline")}>
                <IconDeadline />{current.deadline ? dateLabel(current.deadline, app.reference) : t("Prazo")}
              </button>
              {(current.recurrenceRule || !recurrenceBlocked) && (
                <button type="button" ref={anchorRef("repeat")} className={`pill${current.recurrenceRule ? " on" : ""}`} disabled={completed}
                  aria-haspopup="listbox" aria-label={current.recurrenceRule ? undefined : t("Repetir: definir repetição")} onClick={() => togglePop("repeat")}>
                  <IconRepeat />{current.recurrenceRule ? recurrenceLabel(current.recurrenceRule) : t("Repetir")}
                </button>
              )}
              <button type="button" ref={anchorRef("labels")} className={`pill${current.labels.length ? " on" : ""}`} disabled={completed}
                aria-haspopup="dialog" aria-expanded={pop === "labels"}
                aria-label={current.labels.length ? t("Etiquetas: {0}", [labelNames]) : t("Etiquetas: adicionar etiqueta")} onClick={() => togglePop("labels")}>
                {current.labels.length
                  ? current.labels.map((label) => <IconTag key={label.id} style={{ color: tagColor(label.id) }} />)
                  : <IconTag />}
                {current.labels.length ? labelNames : t("Etiquetas")}
              </button>
              {canAttach && (
                <AttachButton className="pill" label={t("Anexar")} onFiles={(files) => attachFiles(current.id, files)}>
                  <IconPaperclip />{t("Anexar")}
                </AttachButton>
              )}
            </div>
          </div>
        </div>
        <div className="md-secondary" hidden={mobileEditing}>
          {current.recurrenceRule && (
            <TaskHistory key={`history:${current.id}`} taskId={current.id} frequency={current.recurrenceRule.frequency} variant="mobile" />
          )}
          {(!completed || current.children.length > 0) && (
            <section className="md-subs" aria-label={t("Subtarefas")}>
              <div className="md-subs-h">
                <h3>{t("Subtarefas")}</h3>
                {current.subtasks.total > 0 && <span className="sub">{current.subtasks.completed}/{current.subtasks.total}</span>}
                {current.children.length > 0 && (
                  <button type="button" className="icon-btn" aria-expanded={subtasksOpen}
                    aria-label={subtasksOpen ? t("Recolher subtarefas de “{0}”", [current.title]) : t("Mostrar subtarefas de “{0}”", [current.title])}
                    onClick={() => setSubtasksOpen((value) => !value)}>
                    <IconChevronDown className={subtasksOpen ? undefined : "md-rot"} />
                  </button>
                )}
              </div>
              <Collapse open={subtasksOpen || current.children.length === 0} appear={false}>
                <div className="md-card md-list">{subtaskRows(current)}</div>
              </Collapse>
              {current.recurrence && <p className="hint">{t("Tarefas recorrentes não recebem subtarefas.")}</p>}
            </section>
          )}
          {hasAttachments && <TaskAttachments key={`attachments:${current.id}`} task={current} variant="mobile" />}
          <TaskComments key={`comments:${current.id}`} task={current} variant="mobile" />
          <CommentComposer key={`composer:${current.id}`} taskId={current.id} />
        </div>
      </div>
    );
  };

  const body = !task ? <ReadFallback error={query.error} loading={query.loading} onRetry={query.reload} skeleton={<TaskDetailSkeleton mobile={mobile} />} /> : mobile ? mobileBody(task) : (
    <div className="td-columns">
      <div className="td-main">
        {completedBanner(task)}
        {task.parentId && task.origin?.parentTitle && (
          <button type="button" className="td-parent" onClick={() => openRelatedTask(task.parentId!)}
            aria-label={t("Tarefa-pai: {0}", [task.origin.parentTitle])}>
            <span className="td-ring" aria-hidden="true" />
            <span className="d-text">{task.origin.parentTitle}</span>
            <IconChevronRight aria-hidden="true" />
          </button>
        )}
        <div className="td-title">
          <Checkbox task={task} onToggle={() => actions.toggle(task)} />
          <div className="md-grow">{titleInput}</div>
        </div>
        <div className="td-desc">
          {!description && <IconMenu className="md-ic" aria-hidden="true" />}
          <div className="md-grow">{descriptionField(task)}{draftNote}</div>
        </div>
        {task.children.length > 0 && (
          <section className="td-subs" aria-label={t("Subtarefas")}>
            <button type="button" className="td-sec-h" aria-expanded={subtasksOpen} onClick={() => setSubtasksOpen((value) => !value)}
              aria-label={subtasksOpen ? t("Recolher subtarefas de “{0}”", [task.title]) : t("Mostrar subtarefas de “{0}”", [task.title])}>
              <IconChevronDown className={subtasksOpen ? undefined : "md-rot"} aria-hidden="true" />
              <span className="td-sec-t">{t("Subtarefas")}</span>
              <span className="sub">{task.subtasks.completed}/{task.subtasks.total}</span>
            </button>
            <Collapse open={subtasksOpen} appear={false}>
              <div className="td-list">{subtaskRows(task, false)}</div>
            </Collapse>
          </section>
        )}
        {(addSubtask(task) || canAttach) && (
          <div className="td-adds">
            {addSubtask(task)}
            {canAttach && (
              <AttachButton onFiles={(files) => attachFiles(task.id, files)} className="add-task" label={t("Anexar arquivo")}>
                <span className="plus"><IconPaperclip /></span>{t("Anexar arquivo")}
              </AttachButton>
            )}
          </div>
        )}
        {task.recurrenceRule && (
          <TaskHistory key={`history:${task.id}`} taskId={task.id} frequency={task.recurrenceRule.frequency} variant="desktop" />
        )}
        {task.recurrence && <p className="hint td-hint">{t("Tarefas recorrentes não recebem subtarefas.")}</p>}
        {hasAttachments && <TaskAttachments key={`attachments:${task.id}`} task={task} variant="desktop" />}
        <TaskComments key={task.id} task={task} variant="desktop" />
      </div>
      <aside className="d-side" aria-label={t("Detalhes da tarefa")}>
        <Section title={t("Projeto")}>
          <button type="button" className="d-val" disabled={completed} onClick={() => actions.openMove(task)}
            aria-label={t("Projeto: {0}. Mover para…", [project?.name ?? ""])}>
            {project?.inbox ? <IconInbox className="ic-inbox" /> : <ProjectGlyph id={task.projectId} />}
            <span className="d-text">{project?.name}</span>
          </button>
        </Section>

        <Section title={t("Data")} add={!task.dueDate && !completed ? { ref: anchorRef("date"), label: t("Adicionar data"), expanded: pop === "date", onClick: () => setPop(pop === "date" ? null : "date") } : undefined}>
          {task.dueDate && (
            <>
              <button type="button" ref={anchorRef("date")} className={`d-val tone-${dueTone(task.dueDate, app.reference, !completed && task.dueDate < app.reference)}`}
                disabled={completed} aria-haspopup="dialog" onClick={() => setPop(pop === "date" ? null : "date")}>
                <DueIcon tone={dueTone(task.dueDate, app.reference, !completed && task.dueDate < app.reference)} day={dayOfMonth(task.dueDate)} /><span className="d-text">{dateLabel(task.dueDate, app.reference)}</span>
              </button>
              <button type="button" ref={anchorRef("time")} className="d-val sub" disabled={completed} aria-haspopup="dialog"
                aria-label={task.dueTime ? t("Hora: {0}", [timeRange(task.dueTime, task.durationMinutes, app.timeFormat)]) : t("Adicionar horário")} onClick={() => setPop(pop === "time" ? null : "time")}>
                <IconClock /><span className="d-text">{task.dueTime ? timeRange(task.dueTime, task.durationMinutes, app.timeFormat) : t("Adicionar horário")}</span>
              </button>
            </>
          )}
        </Section>

        <Section title={t("Prazo")} add={!task.deadline && !completed ? { ref: anchorRef("deadline"), label: t("Adicionar prazo"), expanded: pop === "deadline", onClick: () => setPop(pop === "deadline" ? null : "deadline") } : undefined}>
          {task.deadline && (
            <button type="button" ref={anchorRef("deadline")} className={`d-val tone-${deadlineTone(task.deadline)}`}
              disabled={completed} aria-haspopup="dialog" aria-label={t("Prazo: {0}", [dateLabel(task.deadline, app.reference)])}
              onClick={() => setPop(pop === "deadline" ? null : "deadline")}>
              <IconDeadline /><span className="d-text">{dateLabel(task.deadline, app.reference)}</span>
            </button>
          )}
        </Section>

        <Section title={t("Repetir")} note={recurrenceBlocked ? t("Indisponível para subtarefas e para tarefas com subtarefas.") : undefined}
          add={!task.recurrenceRule && !completed && !recurrenceBlocked ? { ref: anchorRef("repeat"), label: t("Repetir: definir repetição"), expanded: pop === "repeat", onClick: () => setPop(pop === "repeat" ? null : "repeat") } : undefined}>
          {task.recurrenceRule && (
            <button type="button" ref={anchorRef("repeat")} className="d-val" disabled={completed} aria-haspopup="listbox"
              onClick={() => setPop(pop === "repeat" ? null : "repeat")}>
              <IconRepeat className="ic-repeat" /><span className="d-text">{recurrenceLabel(task.recurrenceRule)}</span>
            </button>
          )}
        </Section>

        <Section title={t("Prioridade")}>
          <button type="button" ref={anchorRef("priority")} className={`d-val p${task.priority}`} disabled={completed}
            aria-haspopup="listbox" aria-label={t("Prioridade: {0}", [t(PRIORITY_NAMES[task.priority])])}
            onClick={() => setPop(pop === "priority" ? null : "priority")}>
            <IconFlag style={{ color: "var(--pc)" }} /><span className="d-text">P{task.priority}</span>
          </button>
        </Section>

        <Section title={t("Etiquetas")} last
          add={!completed ? { ref: anchorRef("labels"), label: t("Etiquetas: adicionar etiqueta"), expanded: pop === "labels", onClick: () => setPop(pop === "labels" ? null : "labels") } : undefined}>
          {task.labels.length > 0 && (
            <div className="d-chips">
              {task.labels.map((label) => (
                <span key={label.id} className="pill">
                  <IconTag className="sm" style={{ color: tagColor(label.id) }} />{label.name}
                  {!completed && (
                    <button type="button" className="icon-btn" style={{ width: 20, height: 20, minHeight: 0 }} aria-label={t("Remover {0}", [label.name])}
                      onClick={() => void changeLabels((current) => current.filter((id) => id !== label.id))}>
                      <IconX className="sm" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}
        </Section>
      </aside>
    </div>
  );

  const taskNavigation = (
    <>
      <button type="button" className="icon-btn" aria-label={t("Mostrar tarefa anterior")} data-tooltip={t("Mostrar tarefa anterior")}
        aria-keyshortcuts="ArrowUp" disabled={!previousId} onClick={() => previousId && openRelatedTask(previousId, order)}><IconChevronUp /></button>
      <button type="button" className="icon-btn" aria-label={t("Mostrar próxima tarefa")} data-tooltip={t("Mostrar próxima tarefa")}
        aria-keyshortcuts="ArrowDown" disabled={!nextId} onClick={() => nextId && openRelatedTask(nextId, order)}><IconChevronDown /></button>
    </>
  );

  return (
    <Dialog open={!!taskId} onClose={() => void closeDetail()} title={task?.title ?? t("Detalhe da tarefa")} wide hideHeader expandable
      className={mobileEditing ? "task-detail-editing" : undefined} initialFocus={touch || mobile ? panel : titleRef}
      panelRef={panel} onKeyDown={navigateWithArrows} onPaste={mobileEditing ? undefined : fileDrop.onPaste}>
      {mobile ? (
        <div className="dialog-h task-detail-head task-detail-phone-head">
          <div className="task-detail-editor-title">{mobileEditing && <h2>{t("Editar tarefa")}</h2>}</div>
          <div className="task-detail-tools">
            {mobileEditing && <button type="button" className="icon-btn task-detail-save" onClick={() => void saveEdit()}
              aria-label={t("Salvar alterações")} disabled={savingEdit || !title.trim()}><IconCheck /></button>}
            <div inert={switching}>{menu}</div>
          </div>
          <button type="button" className="icon-btn" onClick={() => void closeDetail()} aria-label={t("Fechar (Esc)")}><IconX /></button>
        </div>
      ) : (
        <div className="dialog-h task-detail-head" onContextMenu={contextMenu.onContextMenu}>
          <div className="crumb">
            {project?.inbox ? <IconInbox className="sm" /> : <ProjectGlyph id={task?.projectId} className="sm" />}
            <span>{project?.name}</span>
          </div>
          <div className="task-detail-tools">
            {taskNavigation}
            <div inert={switching}>{menu}</div>
            <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Fechar (Esc)")} data-autofocus><IconX /></button>
          </div>
        </div>
      )}
      <div ref={reveal} className="task-detail-body" inert={switching} aria-busy={(switching || (!task && !query.error)) || undefined} {...(!mobileEditing ? fileDrop.dropProps : {})}>
        {body}
        {fileDrop.dragging && <DropOverlay target={task?.title ?? ""} />}
      </div>
      {task && !switching && (
        <>
          {/* Time and repetition are at the foot of the date picker, which also opens from them. */}
          {(["date", "time", "repeat"] as const).map((key) => (
            <Popover key={key} anchor={anchors.current[key] ?? null} open={pop === key} onClose={closePop} label={t("Data")} side="beside" sheet>
              <DatePicker value={task.dueDate} reference={app.reference} onClose={closePop} allowClear={!task.recurrence}
                schedule={taskSchedule(app, task)}
                onPick={(date) => void save({ dueDate: date }, date ? t("Agendada para {0}", [dateInSentence(dateLabel(date, app.reference))]) : t("Data removida"))} />
            </Popover>
          ))}
          <Popover anchor={anchors.current.deadline ?? null} open={pop === "deadline"} onClose={closePop} label={t("Prazo")} side="beside" sheet>
            <DatePicker value={task.deadline} reference={app.reference} onClose={closePop} clearLabel={t("Sem prazo")}
              onPick={(deadline) => void save({ deadline }, deadline ? t("Prazo: {0}", [dateInSentence(dateLabel(deadline, app.reference))]) : t("Prazo removido"))} />
          </Popover>
          <Popover anchor={anchors.current.priority ?? null} open={pop === "priority"} onClose={closePop} label={t("Prioridade")} sheet>
            <PriorityMenu value={task.priority} onPick={(priority) => { closePop(); if (priority !== task.priority) void save({ priority }); }} />
          </Popover>
          <Popover anchor={anchors.current.labels ?? null} open={pop === "labels"} onClose={closePop} label={t("Etiquetas")} sheet>
            <LabelPicker selected={task.labels.map((label) => label.id)} onChange={(update) => void changeLabels(update)} />
          </Popover>
        </>
      )}
      <Dialog open={!!task && !!manualLink} onClose={() => setManualLink(null)} title={t("Copiar link para a tarefa")}>
        <div className="dialog-b">
          <input className="input" aria-label={t("Link da tarefa")} value={manualLink ?? ""} readOnly data-autofocus
            onFocus={(event) => event.currentTarget.select()} />
        </div>
      </Dialog>
      {actions.moveDialog}
    </Dialog>
  );
}

type SectionAdd = {
  ref: (node: HTMLButtonElement | null) => void;
  label: string;
  expanded: boolean;
  onClick: () => void;
};

/** Bloco do painel lateral: título em cima, valor embaixo, + quando ainda não há valor. */
function Section({ title, add, note, last, children }: { title: string; add?: SectionAdd; note?: string; last?: boolean; children?: React.ReactNode }) {
  return (
    <section className={`d-sec${last ? " last" : ""}`} aria-label={title}>
      <h3 className="d-sec-h">
        {add ? (
          <button type="button" ref={add.ref} className="d-val" aria-label={add.label} aria-haspopup="dialog"
            aria-expanded={add.expanded} onClick={add.onClick}>
            {title}
            <IconPlus />
          </button>
        ) : title}
      </h3>
      {children}
      {note && <p className="hint">{note}</p>}
    </section>
  );
}

function TaskDetailSkeleton({ mobile }: { mobile: boolean }) {
  const title = <><SkeletonBlock width={22} height={22} round /><SkeletonBlock width="60%" height={24} /></>;
  if (mobile) return <Skeleton>
    <div className="md-body">
      <div className="md-card">
        <div className="md-title">{title}</div>
        <SkeletonRows kind="text" rows={2} />
        <div className="md-row"><SkeletonBlock width={112} /><SkeletonBlock width={70} /></div>
        <div className="md-row"><SkeletonBlock width={88} /></div>
      </div>
      <SkeletonRows heading rows={2} />
    </div>
  </Skeleton>;
  return <Skeleton>
    <div className="td-columns">
      <div className="td-main">
        <div className="td-title">{title}</div>
        <div className="td-desc"><SkeletonRows kind="text" rows={2} /></div>
        <SkeletonRows heading rows={2} />
      </div>
      <div className="d-side"><SkeletonRows kind="detail" rows={4} /></div>
    </div>
  </Skeleton>;
}
