import { useT } from "./language";
import { IconArrowUp } from "./icons";

/** Botão no canto da janela que abre o diálogo de atualização, no web e no desktop. */
export function UpdateNoticeButton({ onClick }: { onClick: () => void }) {
  const t = useT();
  return <button type="button" className="update-notice" aria-label={t("Nova versão disponível")} aria-haspopup="dialog" onClick={onClick}>
    <IconArrowUp />
    <span className="sync-status-label" aria-hidden="true">{t("Nova versão disponível")}</span>
  </button>;
}
