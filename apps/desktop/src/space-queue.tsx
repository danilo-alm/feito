import { useCallback } from "react";
import { translate } from "@feito/ui/client/locale";
import { useT } from "@feito/ui/components/language";
import { SyncQueue } from "@feito/ui/components/sync-queue";
import { useToast } from "@feito/ui/components/ui";
import { desktop } from "./data/native";
import type { DesktopStatus } from "./data/desktop";
import type { Confirm } from "./space-storage";

const syncLabels = {
  paused: "Sincronização pausada",
  current: "Sincronizado",
  syncing: "Sincronizando",
  disconnected: "Desconectado",
};

export function openSpaceState(status: DesktopStatus): keyof typeof syncLabels {
  if (status.server?.syncPaused) return "paused";
  if (status.sync === "current") return status.server?.pending ? "syncing" : "current";
  return status.sync === "syncing" ? "syncing" : "disconnected";
}

export function openSpaceLabel(status: DesktopStatus) {
  const compatibility = status.version?.compatibility.status;
  if (compatibility === "incompatible" && !status.server?.syncPaused) return translate("Versão incompatível");
  const label = translate(syncLabels[openSpaceState(status)]);
  return compatibility === "server-behind" ? `${label} · ${translate("Servidor desatualizado")}` : label;
}

const retry = () => { void desktop.sync(); };

/** A fila de uma conta deste computador. Só a do espaço aberto é enviada. */
export function SpaceQueue({ origin, status, confirm, open, onClose }: {
  origin: string; status: DesktopStatus; confirm?: Confirm; open: boolean; onClose: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const read = useCallback(() => desktop.queue(origin), [origin]);
  const shared = { open, onClose, read, version: status };
  const discard = async (id: string) => {
    if (await confirm?.({
      title: t("Descartar a alteração rejeitada?"),
      body: t("O Feito vai restaurar o valor do servidor e continuar com as próximas alterações da fila."),
      confirmLabel: t("Descartar alteração"),
      danger: true,
    })) await desktop.discardRejected(id).catch(() => {
      toast(t("Não foi possível descartar a alteração. Tente de novo."), { bad: true });
    });
  };
  if (status.active !== "server" || status.server?.origin !== origin) {
    const pending = status.servers.find((server) => server.origin === origin)?.pending;
    return <SyncQueue {...shared} label={pending ? t("Abra este espaço para enviar a fila.") : undefined} syncing={false} onDiscard={discard} />;
  }
  return (
    <SyncQueue {...shared} label={openSpaceLabel(status)} syncing={status.sync === "syncing"} blocked={status.blocked}
      error={status.sync === "login" ? undefined : status.error} offline={status.sync === "offline"} sending={status.sending}
      onSync={status.sync === "login" || status.server.syncPaused ? undefined : retry} onDiscard={discard} />
  );
}
