"use client";

import { useApp } from "@feito/ui/components/app";
import { useT } from "@feito/ui/components/language";
import { SyncQueue } from "@feito/ui/components/sync-queue";
import { useToast } from "@feito/ui/components/ui";
import { Link } from "@feito/ui/navigation";
import { useWorkspaceStatus, workspace } from "@/browser/client";
import { syncLabels } from "./sync-labels";

const retry = () => { void workspace.sync({ force: true }); };

export function useDiscardRejected() {
  const t = useT();
  const app = useApp();
  const toast = useToast();
  return async (id: string) => {
    const confirmed = await app.confirm({
      title: t("Descartar a alteração rejeitada?"), body: t("A sincronização vai continuar com as outras alterações da fila."),
      confirmLabel: t("Descartar alteração"), danger: true,
    });
    if (confirmed) await workspace.discardRejected(id).catch(() => {
      toast(t("Não foi possível descartar a alteração. Tente de novo."), { bad: true });
    });
  };
}

/** A fila da conta aberta neste navegador. */
export function AccountQueue({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const status = useWorkspaceStatus();
  const discard = useDiscardRejected();
  return (
    <SyncQueue open={open} onClose={onClose} read={workspace.queue} version={status} label={t(syncLabels[status.sync])}
      syncing={status.sync === "syncing"} blocked={status.blocked} error={status.sync === "login" ? undefined : status.error} offline={status.sync === "offline"} sending={status.sending}
      onSync={retry} onDiscard={discard}
      action={status.sync === "login" && <Link className="btn" href="/sign-in?reauthenticate=1&next=%2Faccount">{t("Entrar novamente")}</Link>} />
  );
}
