"use client";
import type { AccountMenu } from "@feito/ui/components/app";
import { translate } from "@feito/ui/client/locale";
import { workspace } from "@/browser/client";
import { browserRouter } from "@/browser/navigation";
import { discardMessage } from "./sync-labels";

/** Sair pelo menu do nome: apaga a cópia da conta neste navegador e confirma antes de descartar alterações não enviadas. */
export function browserSignOut(epoch: string): NonNullable<AccountMenu["signOut"]> {
  return async ({ confirm }) => {
    const { pending } = await workspace.logout(false, epoch);
    if (pending) {
      const confirmed = await confirm({
        title: translate("Sair e descartar alterações?"), body: discardMessage(pending),
        confirmLabel: translate("Sair e descartar"), danger: true,
      });
      if (!confirmed) return;
      await workspace.logout(true, epoch);
    }
    browserRouter.replace("/sign-in");
  };
}
