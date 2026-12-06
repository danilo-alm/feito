"use client";
import { useReadReveal } from "../components/motion";
import { ListSkeleton } from "../components/skeleton";
import { useT } from "../components/language";

import { use, useEffect } from "react";
import { api } from "../client/api";
import { useQuery } from "../client/store";
import { useTaskPagination } from "../client/task-pagination";
import type { LabelTasks } from "@feito/core/types";
import { useApp } from "../components/app";
import { PageHeader, PageTaskCount } from "../components/chrome";
import { FlatGroup } from "../components/flat-list";
import { IconMore } from "../components/icons";
import { useLabelMenu } from "../components/label-actions";
import { usePageFilter } from "../components/page-filter";
import { useTaskActions } from "../components/task-actions";
import { MenuButton, ReadFallback, useContextMenu, useIsMobile } from "../components/ui";
import { EmptyState } from "../components/empty-state";

export default function LabelPage({ params }: { params: Promise<{ id: string }> }) {
  const t = useT();
  const { id } = use(params);
  const app = useApp();
  const actions = useTaskActions();
  const label = app.nav?.labels.find((item) => item.id === id);
  const contextMenu = useContextMenu(!!label);
  const mobile = useIsMobile();
  const menu = useLabelMenu(label, true);
  const key = `label:${id}`;
  const query = useQuery<LabelTasks>(key, () => api.labels.tasks(id));
  const reveal = useReadReveal<HTMLDivElement>(query.data ? true : query.error ? undefined : false, { key });
  const pagination = useTaskPagination(key, query.data, "tasks", (cursor) => api.labels.tasks(id, cursor));

  const { cursor } = pagination;
  const filter = usePageFilter({ labelId: id });
  const tasks = filter.filter(pagination.tasks);
  // O filtro vale para a etiqueta inteira: traz as páginas que faltam.
  useEffect(() => {
    if (filter.active && cursor) void pagination.loadMore();
  }, [filter.active, cursor]);
  const tools = (visible: boolean) => label && (
    <MenuButton label={t("Ações da etiqueta")} items={menu} contextMenu={visible ? contextMenu : undefined}><IconMore /></MenuButton>
  );
  return (
    <>
      <PageHeader crumb={t("Etiqueta")} mobileTitle={label?.name} back="/browse" tools={tools(!mobile)} mobileTools={tools(mobile)} />
      {filter.field(query.data && tasks.length)}
      <div className="content">
        <div className="col">
          <div className="page-h" onContextMenu={contextMenu.onContextMenu}><h1 className="title">{label?.name ?? t("Etiqueta")}</h1>
            {query.data && <PageTaskCount count={tasks.length} more={Boolean(cursor)} />}</div>
          <div ref={reveal}>
            {!query.data ? <ReadFallback error={query.error} loading={query.loading} onRetry={query.reload} /> : (
              <FlatGroup tasks={tasks} actions={actions}
                empty={filter.active ? filter.empty : <EmptyState image="label" title={t("Nenhuma tarefa ativa")}>{t("Associe esta etiqueta a tarefas pelo detalhe.")}</EmptyState>} />
            )}
            {pagination.loading && <ListSkeleton rows={2} />}
            {pagination.error && <p className="hint" role="alert">{pagination.error}</p>}
            {cursor && <button type="button" className="btn" style={{ marginTop: 12 }} disabled={pagination.loading}
              onClick={() => void pagination.loadMore()}>{t("Carregar mais")}</button>}
          </div>
        </div>
      </div>
      {actions.moveDialog}
    </>
  );
}
