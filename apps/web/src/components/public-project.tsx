"use client";

import { useReadReveal } from "@feito/ui/components/motion";
import { ScheduleSkeleton, ScreenSkeleton } from "@feito/ui/screens/skeletons";
import { translate as t } from "@feito/ui/client/locale";
import { useT } from "@feito/ui/components/language";

import Link from "next/link";
import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { api, ApiFailure } from "@feito/ui/client/api";
import { tagColor } from "@feito/ui/client/colors";
import { completedLabel, dateLabel, dayOfMonth, dueLabel, dueTone, FREQUENCY_LABEL } from "@feito/ui/client/dates";
import { useQuery } from "@feito/ui/client/store";
import { maxOverviewDepth, taskBranch, unnamedColumnTitle } from "@feito/ui/client/tree";
import type { Layout, PublicProjectPage, PublicTask, TaskItem } from "@feito/core/types";
import { TaskViewProvider, type TaskView } from "@feito/ui/components/app";
import { PageHeader, useTitleAboveView } from "@feito/ui/components/chrome";
import { DueIcon, IconDeadline, IconEye, IconFlag, IconRepeat, IconSub, IconTag, Logo } from "@feito/ui/components/icons";
import { TaskDescriptionExcerpt, TaskMarkdown } from "@feito/ui/components/task-markdown";
import { lazyScreen } from "@feito/ui/components/lazy-screen";
import { TaskRing } from "@feito/ui/components/task-row";
import { Dialog, useIsMobile } from "@feito/ui/components/ui";
import { ViewMenu } from "@feito/ui/components/view-menu";
import { useViewToolsSlot, ViewToolsProvider } from "@feito/ui/components/view-tools";

const ProjectCalendar = lazyScreen(async () => ({ default: (await import("@feito/ui/components/calendar")).ProjectCalendar }), () => <ScheduleSkeleton layout="calendar" />);
const TaskTable = lazyScreen(async () => ({ default: (await import("@feito/ui/components/project-table")).TaskTable }), () => <ScheduleSkeleton layout="table" />);

/** Página de leitura de um projeto compartilhado por link: sem sessão e sem controles de edição. */
export function PublicProjectView({ token }: { token: string }) {
  const t = useT();
  // undefined: o servidor usa project.view.showCompleted; depois vale a escolha do visitante (não é salva).
  const [includeCompleted, setIncludeCompleted] = useState<boolean | undefined>(undefined);
  // undefined: o layout salvo no projeto; depois vale a escolha do visitante (não é salva nem muda o projeto).
  const [pickedLayout, setPickedLayout] = useState<Layout | undefined>(undefined);
  const mobile = useIsMobile();
  const [openId, setOpenId] = useState<string | null>(null);
  const query = useQuery<PublicProjectPage>(`public:${token}:${includeCompleted ?? "default"}`,
    () => api.publicProject(token, includeCompleted));
  // Mantém a página anterior na tela enquanto a outra variante carrega.
  const [last, setLast] = useState<PublicProjectPage | undefined>(undefined);
  if (query.data && query.data !== last) setLast(query.data);
  const page = query.data ?? last;

  const reference = page?.referenceDate ?? "";
  const taskView = useMemo<TaskView>(() => ({ reference, openTask: setOpenId, openQuickAdd: () => {} }), [reference]);

  const content = useReadReveal<HTMLDivElement>(page ? true : query.error && !query.loading ? undefined : false, { key: token });
  const heading = useRef<HTMLHeadingElement>(null);
  const titleAboveView = useTitleAboveView(heading, content, { enabled: !!page, mobile });
  const viewTools = useViewToolsSlot(!mobile);

  const missing = query.error instanceof ApiFailure && query.error.code === "NOT_FOUND";
  if (missing || (query.error && !query.loading && !page)) {
    return (
      <PublicFrame>
        <div className="public-missing">
          <h1>{missing ? t("Link indisponível") : t("Não foi possível abrir o projeto")}</h1>
          <p>{missing
            ? t("Este link de projeto foi desativado ou não existe. Peça um link novo a quem compartilhou.")
            : t("Verifique a conexão e tente de novo.")}</p>
          {!missing && <button type="button" className="btn" onClick={() => void query.reload()}>{t("Tentar de novo")}</button>}
        </div>
      </PublicFrame>
    );
  }
  if (!page) return <PublicProjectSkeleton />;

  const tasks = new Map(page.tasks.map((task) => [task.id, task]));
  const showCompleted = includeCompleted ?? page.project.view.showCompleted;
  const view = { ...page.project.view, layout: pickedLayout ?? page.project.view.layout, showCompleted };
  // No celular não há Tabela: ela aparece como Lista.
  const layout = mobile && view.layout === "table" ? "list" : view.layout;
  const open = openId ? tasks.get(openId) ?? null : null;
  const props: LayoutProps = { page, tasks, onOpen: setOpenId };

  const tools = (visible: boolean) => (
    <>
      {visible && viewTools.target}
      <ViewMenu view={view} scope="shared" onChange={(patch) => {
        if (patch.layout) setPickedLayout(patch.layout);
        if (patch.showCompleted !== undefined) setIncludeCompleted(patch.showCompleted);
      }} />
    </>
  );

  return (
    <PublicFrame tools={tools(!mobile)} mobileTools={tools(mobile)} compactTitle={(
      <span className="compact-title" aria-hidden={!titleAboveView}><span>{page.project.name}</span></span>
    )}>
      <TaskViewProvider value={taskView}><ViewToolsProvider value={viewTools.slot}>
        <div className="project-content" ref={content}>
          <div className="project-head" style={{ padding: "4px 32px 0" }}>
            <div className={layout === "list" ? "col" : ""}>
              <div className="page-h">
                <h1 className="title" ref={heading}>{page.project.name}</h1>
                <span className="pub-badge"><IconEye />{t("Projeto compartilhado · só leitura")}</span>
              </div>
            </div>
          </div>
          {layout === "list" && <PublicList {...props} />}
          {layout === "board" && <PublicBoard {...props} />}
          {layout === "calendar" && <PublicCalendar {...props} mobile={mobile} />}
          {layout === "table" && <PublicTable {...props} />}
        </div>
      </ViewToolsProvider></TaskViewProvider>
      <Dialog open={!!open} onClose={() => setOpenId(null)} title={open?.title ?? ""}>
        {open && <PublicTaskDetail task={open} tasks={tasks} reference={page.referenceDate} onOpen={setOpenId} />}
      </Dialog>
    </PublicFrame>
  );
}

export function PublicProjectSkeleton() {
  return <PublicFrame><ScreenSkeleton header={false}><ScheduleSkeleton layout="list" /></ScreenSkeleton></PublicFrame>;
}

/** A mesma estrutura da tela do projeto, sem menu lateral nem barra de abas. */
function PublicFrame({ children, ...header }: {
  children: ReactNode; tools?: ReactNode; mobileTools?: ReactNode; compactTitle?: ReactNode;
}) {
  return (
    <div className="app public">
      <main id="conteudo" className="main">
        <PageHeader sidebar={false} crumb={<Link href="/" className="brand"><Logo />Feito</Link>} {...header} />
        {children}
      </main>
    </div>
  );
}

type LayoutProps = { page: PublicProjectPage; tasks: Map<string, PublicTask>; onOpen: (id: string) => void };

function sectionTitle(page: PublicProjectPage, sectionId: string | null) {
  return sectionId === null ? page.project.defaultSectionName : page.sections.find((section) => section.id === sectionId)?.name ?? t("Seção");
}

function roots(page: PublicProjectPage, tasks: Map<string, PublicTask>, sectionId: string | null) {
  const list = (page.groups.find((group) => group.sectionId === sectionId)?.rootIds ?? [])
    .map((id) => tasks.get(id)).filter((task): task is PublicTask => !!task);
  return { active: list.filter((task) => task.status === "active"), done: list.filter((task) => task.status === "completed") };
}

function PublicList({ page, tasks, onOpen }: LayoutProps) {
  const t = useT();
  const block = (root: PublicTask) => Array.from(taskBranch(root, tasks, maxOverviewDepth), ({ task, depth }) => (
    <PublicTaskRow key={task.id} task={task} depth={depth} reference={page.referenceDate} onOpen={onOpen} />
  ));
  return (
    <div className="content">
      <div className="col">
        {page.groups.map((group) => {
          const { active, done } = roots(page, tasks, group.sectionId);
          const title = sectionTitle(page, group.sectionId);
          if (!title && !active.length && !done.length) return null;
          return (
            <section key={group.sectionId ?? "none"} className="list-group" aria-label={title ?? t("Tarefas do projeto")}>
              {title && <div className="sec-h">{title}<span className="count">{active.length}</span></div>}
              {active.flatMap(block)}
              {done.length > 0 && (
                <>
                  <div className="sec-h" style={{ color: "var(--text-2)", fontSize: 13, paddingTop: 12 }}>{t("Concluídas")}<span className="count">{done.length}</span></div>
                  {done.flatMap(block)}
                </>
              )}
            </section>
          );
        })}
        {page.tasks.length === 0 && <PublicEmpty />}
      </div>
    </div>
  );
}

function PublicBoard({ page, tasks, onOpen }: LayoutProps) {
  const t = useT();
  const block = (root: PublicTask) => Array.from(taskBranch(root, tasks, maxOverviewDepth), ({ task, depth }) => (
    <PublicTaskRow key={task.id} task={task} depth={depth} reference={page.referenceDate} onOpen={onOpen} card />
  ));
  return (
    <div className="board">
      {page.groups.map((group) => {
        const { active, done } = roots(page, tasks, group.sectionId);
        const name = sectionTitle(page, group.sectionId);
        const title = name ?? t(unnamedColumnTitle);
        return (
          <section key={group.sectionId ?? "none"} className="column" aria-label={t("Coluna {0}", [title])}>
            <div className="col-h" style={{ color: name === null ? "var(--text-2)" : undefined }}>
              {title}<span className="count">{active.length}</span>
            </div>
            <div className="col-body">
              {active.flatMap(block)}
              {done.length > 0 && (
                <>
                  <div className="sub" style={{ padding: "10px 6px 6px", fontWeight: 600 }}>{t("Concluídas ·")}{" "}{done.length}</div>
                  {done.flatMap(block)}
                </>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Completa o DTO público com os campos que só a edição usa, para os layouts compartilhados com o app. */
function readOnlyTasks(page: PublicProjectPage): TaskItem[] {
  return page.tasks.map((task) => ({ ...task, revision: 0, occurrenceId: null, projectId: page.project.id, attachmentCount: 0 }));
}

function PublicCalendar({ page, mobile }: LayoutProps & { mobile: boolean }) {
  const items = useMemo(() => readOnlyTasks(page), [page]);
  return <ProjectCalendar page={{ project: page.project, tasks: items }} archived mobile={mobile} />;
}

function PublicTable({ page }: LayoutProps) {
  const t = useT();
  const items = useMemo(() => readOnlyTasks(page), [page]);
  const byId = new Map(items.map((task) => [task.id, task]));
  const titled = page.sections.length > 0 || !!page.project.defaultSectionName;
  const groups = page.groups.flatMap((group) => {
    const roots = group.rootIds.map((id) => byId.get(id)).filter((task): task is TaskItem => !!task);
    const name = sectionTitle(page, group.sectionId);
    if (!name && !roots.length) return [];
    return [{ key: group.sectionId ?? "none", title: titled ? name ?? t(unnamedColumnTitle) : undefined, roots }];
  });
  return <TaskTable groups={groups} tasks={items} archived label={t("Tarefas do projeto")} empty={!items.length && <PublicEmpty />} />;
}

function PublicEmpty() {
  const t = useT();
  return <div className="empty"><strong>{t("Nenhuma tarefa por aqui")}</strong>{t("Este projeto ainda não tem tarefas visíveis.")}</div>;
}

function PublicMeta({ task, reference, showMoreSubtasks, showPriority }: {
  task: PublicTask; reference: string; showMoreSubtasks?: boolean; showPriority?: boolean;
}) {
  const t = useT();
  const due = dueLabel(task.dueDate, task.dueTime, reference);
  const active = task.status === "active";
  const dateLate = active && !!task.dueDate && task.dueDate < reference;
  const deadlineLate = active && !!task.deadline && task.deadline < reference;
  return (
    <span className={`t-meta p${task.priority}`}>
      {task.status === "completed" && task.completedAt
        ? <span>{completedLabel(task.completedAt, reference)}</span>
        : due && (
          <span className={`m-date tone-${dueTone(task.dueDate!, reference, dateLate)}`}>
            <DueIcon tone={dueTone(task.dueDate!, reference, dateLate)} day={dayOfMonth(task.dueDate!)} />{due}{dateLate && <span className="sr-only"> {" "}{t("(atrasada)")}</span>}
          </span>
        )}
      {active && task.deadline && (
        <span className={`m-date m-deadline tone-${dueTone(task.deadline, reference, deadlineLate)}`}
          aria-label={t("Prazo: {0}", [dateLabel(task.deadline, reference)]) + (deadlineLate ? t(" (vencido)") : "")}>
          <IconDeadline />{dateLabel(task.deadline, reference)}
        </span>
      )}
      {task.recurrence && <span><IconRepeat />{t(FREQUENCY_LABEL[task.recurrence.frequency])}</span>}
      {showMoreSubtasks ? <span className="m-task-details"><IconSub />{t("Ver subtarefas")}</span> : task.subtasks.total > 0 && (
        <span aria-label={t("{0} de {1} subtarefas concluídas", [task.subtasks.completed, task.subtasks.total])}>
          <IconSub />{task.subtasks.completed}/{task.subtasks.total}
        </span>
      )}
      {showPriority && task.priority < 4 && <span className="m-prio"><IconFlag />P{task.priority}</span>}
      {task.labels.map((label) => <span key={label.id}><IconTag style={{ color: tagColor(label.id) }} />{label.name}</span>)}
    </span>
  );
}

function PublicTaskRow({ task, depth, reference, onOpen, card }: {
  task: PublicTask; depth: number; reference: string; onOpen: (id: string) => void; card?: boolean;
}) {
  const classes = [card ? "card" : "task", depth > 0 ? "sub" : "", task.status === "completed" ? "done-t" : ""]
    .filter(Boolean).join(" ");
  return (
    <div className={classes} style={{ "--task-depth": depth } as CSSProperties}>
      <TaskRing task={task} />
      <div className="t-body">
        <button type="button" className="t-click" onClick={() => onOpen(task.id)}>
          <span className="t-title">{task.title}</span>
          {task.descriptionExcerpt && <TaskDescriptionExcerpt>{task.descriptionExcerpt}</TaskDescriptionExcerpt>}
          <PublicMeta task={task} reference={reference} showMoreSubtasks={depth === maxOverviewDepth && task.childIds.length > 0} />
        </button>
      </div>
    </div>
  );
}

function PublicTaskDetail({ task, tasks, reference, onOpen }: {
  task: PublicTask; tasks: Map<string, PublicTask>; reference: string; onOpen: (id: string) => void;
}) {
  const t = useT();
  const parent = task.parentId ? tasks.get(task.parentId) : undefined;
  const children = task.childIds.map((id) => tasks.get(id)).filter((child): child is PublicTask => !!child);
  return (
    <div className="dialog-b">
      {parent && (
        <button type="button" className="btn ghost" style={{ alignSelf: "flex-start", height: 30, padding: "0 8px", marginLeft: -8 }}
          onClick={() => onOpen(parent.id)}>
          <IconSub />{t("em")}{" "}{parent.title}
        </button>
      )}
      <div className="public-meta"><PublicMeta task={task} reference={reference} showPriority /></div>
      {task.description
        ? <TaskMarkdown>{task.description}</TaskMarkdown>
        : <p className="hint">{t("Sem descrição.")}</p>}
      {children.length > 0 && (
        <div>
          <div className="lbl" style={{ color: "var(--text-2)", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>{t("Subtarefas")}</div>
          <ul className="public-sub">
            {children.map((child) => (
              <li key={child.id} className={child.status === "completed" ? "done" : undefined}>
                <TaskRing task={child} />
                <button type="button" className="t-click" onClick={() => onOpen(child.id)}>
                  {child.status === "completed" && <span className="sr-only">{t("Concluída:")}{" "}</span>}
                  <span>{child.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
