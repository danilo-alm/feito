"use client";
import { useReadReveal } from "./motion";
import { ListSkeleton } from "./skeleton";
import { useEffect, useState } from "react";
import { useT } from "./language";
import { Dialog } from "./ui";

// Gerado por scripts/generate-licenses.mjs. O web o serve de public/, e o build do desktop inclui o mesmo arquivo.
const LICENSES_PATH = "/third-party-licenses.txt";

function LicensesText() {
  const t = useT();
  const [text, setText] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    fetch(LICENSES_PATH, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setText(await response.text());
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);
  const reveal = useReadReveal<HTMLPreElement>(text !== undefined ? true : failed ? undefined : false);
  if (failed) return (
    <div className="empty">
      <strong role="alert">{t("Não foi possível carregar as licenças.")}</strong>
      <button type="button" className="btn" onClick={() => setAttempt((value) => value + 1)}>{t("Tentar de novo")}</button>
    </div>
  );
  if (text === undefined) return <div className="licenses-text"><ListSkeleton rows={16} kind="text" /></div>;
  // Focável para rolar pelo teclado.
  return <pre ref={reveal} className="licenses-text" lang="en" tabIndex={0} role="region" aria-label={t("Licenças de terceiros")}>{text}</pre>;
}

export function LicensesButton() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="set-foot-action" aria-haspopup="dialog" onClick={() => setOpen(true)}>{t("Licenças")}</button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("Licenças de terceiros")} width={720}>
        <div className="dialog-b"><LicensesText /></div>
      </Dialog>
    </>
  );
}
