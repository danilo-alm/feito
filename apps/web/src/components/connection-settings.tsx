"use client";

import { useT } from "@feito/ui/components/language";

import { useState } from "react";
import { api } from "@feito/ui/client/api";
import { IconLink } from "@feito/ui/components/icons";
import { SettingsLinkRow } from "@feito/ui/components/settings";
import { ConnectionDialog, type ServerFound } from "@feito/ui/components/connection-dialog";
import { browserRouter } from "@/browser/navigation";
import { workspace } from "@/browser/client";

/**
 * The browser's account lives at the page's own server. Another address is another server, which the
 * browser opens to sign in there; this one keeps its copy and queue.
 */
async function probe(origin: string): Promise<ServerFound> {
  if (origin !== window.location.origin) return { origin, elsewhere: true };
  const reply = await fetch("/api/health/live", { cache: "no-store" });
  const body = await reply.json().catch(() => null) as { status?: unknown; version?: unknown } | null;
  if (!reply.ok || body?.status !== "ok") throw new Error("Este endereço responde, mas não parece ser um Feito.");
  return { origin, version: typeof body.version === "string" ? body.version : undefined };
}

/** The account page's "Connection" row and the dialog it opens. */
export function ConnectionRow({ email }: { email: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);

  const connect = async (_origin: string, username: string, password: string) => {
    if (workspace.getStatus().pending && username.toLowerCase() !== email.toLowerCase()) {
      throw new Error(t("Sincronize as alterações pendentes antes de trocar a conta."));
    }
    const session = await api.auth.login(username, password);
    if (session.mustChangePassword) browserRouter.replace("/change-password");
  };

  return <>
    <SettingsLinkRow onClick={() => setOpen(true)} icon={<IconLink />} label={t("Conexão")} hint={t("Endereço, e-mail e senha")} />
    <ConnectionDialog open={open} onClose={() => setOpen(false)} editing={{ origin: window.location.origin, email }}
      probe={probe} connect={connect} openElsewhere={(origin) => window.location.assign(new URL("/sign-in?next=%2Faccount", origin).href)} />
  </>;
}
