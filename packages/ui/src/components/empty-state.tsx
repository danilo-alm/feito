"use client";
import type { ReactNode } from "react";
import completed from "../assets/empty/completed.webp";
import connection from "../assets/empty/connection.webp";
import focus from "../assets/empty/focus.webp";
import inbox from "../assets/empty/inbox.webp";
import label from "../assets/empty/label.webp";
import project from "../assets/empty/project.webp";
import search from "../assets/empty/search.webp";
import sync from "../assets/empty/sync.webp";
import today from "../assets/empty/today.webp";

/** O Next importa imagens como objeto com `src`; o Vite, do desktop, como URL. */
type Asset = string | { src: string };

const art = { completed, connection, focus, inbox, label, project, search, sync, today } satisfies Record<string, Asset>;

export type EmptyArt = keyof typeof art;

function source(asset: Asset) {
  return typeof asset === "string" ? asset : asset.src;
}

/** Tela vazia com ilustração. A imagem é decorativa: o título e o texto carregam o sentido. */
export function EmptyState({ image, title, children, className }: {
  image: EmptyArt; title?: ReactNode; children?: ReactNode; className?: string;
}) {
  return (
    <div className={className ? `empty empty-art ${className}` : "empty empty-art"}>
      <img src={source(art[image])} alt="" width={480} height={480} decoding="async" draggable={false} />
      {title && <strong>{title}</strong>}
      {children}
    </div>
  );
}
