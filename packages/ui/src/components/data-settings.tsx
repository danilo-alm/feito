"use client";

import { useRef, useState } from "react";
import type { ImportPreview, ImportResult, RestoreDestination, RestoreMode, RestorePreferences } from "@feito/core/types";
import { importSources } from "@feito/core/domain/import-sources";
import { api, ApiFailure, errorMessage } from "../client/api";
import { formatBytes } from "../client/attachments";
import { translateMessage, translate as t } from "../client/locale";
import { useApp } from "./app";
import { IconAlert, IconDownload, IconUpload } from "./icons";
import { Monogram } from "./import-export-common";
import { useImportDialog } from "./import-export-dialogs";
import { useT } from "./language";
import { SettingsGroup, SettingsLinkRow, SettingsRow } from "./settings";
import { useToast } from "./ui";

function countsText(counts: NonNullable<ImportPreview["counts"]>) {
  return t("{0} projetos · {1} arquivados · {2} seções · {3} tarefas", [counts.projects, counts.archivedProjects, counts.sections, counts.tasks])
    + t(" ({0} concluídas) · {1} etiquetas · {2} ocorrências", [counts.completedTasks, counts.labels, counts.occurrences]);
}

/**
 * Importação de outros apps, backup e restauração do espaço aberto, na página Espaços de trabalho (desktop) ou Conta (web).
 * Sem `importsAvailable`, só a exportação da cópia local funciona.
 */
export function DataSettings({ importsAvailable, paused = false, attachments = false }: {
  importsAvailable: boolean; paused?: boolean;
  /** O backup do espaço aberto leva os anexos. */
  attachments?: boolean;
}) {
  const t = useT();
  const app = useApp();
  const [importDialog, openImport] = useImportDialog();
  const [exporting, setExporting] = useState(false);
  const exportBackup = async () => {
    if (exporting) return;
    setExporting(true);
    await app.run(api.portability.downloadBackup, { success: (saved) => saved ? t("“{0}” salvo em Downloads", [saved]) : "" });
    setExporting(false);
  };
  const names = importSources.map((source) => source.name).join(", ");
  return (
    <SettingsGroup id="dados" title={t("Dados deste espaço")}>
      <div className="set-card">
        {importsAvailable
          ? <SettingsLinkRow onClick={() => openImport()} icon={<Monogram name={importSources[0].name} small />}
            label={t("Importar do {0}", [names])} hint={t("Os projetos do arquivo entram como projetos novos.")} />
          : <SettingsRow icon={<IconUpload />} label={t("Importar do {0}", [names])} hint={paused ? t("Retome a sincronização para importar nesta conta.") : t("Conecte-se para importar nesta conta.")} />}
        <SettingsRow icon={<IconDownload />} label={t("Exportar backup")}
          hint={attachments ? t("As tarefas em JSON e, quando há anexos, um ZIP com tudo. Guarde em local privado.")
            : t("As tarefas em um arquivo JSON legível, sem os anexos. Guarde em local privado.")}
          control={<button type="button" className="btn" aria-disabled={exporting} onClick={() => void exportBackup()}>
            {exporting ? t("Exportando…") : t("Exportar")}</button>} />
        {importsAvailable ? <RestoreRow attachments={attachments} /> : <SettingsRow icon={<IconUpload />} label={t("Restaurar backup")} hint={paused ? t("Retome a sincronização para restaurar nesta conta.") : t("Conecte-se para restaurar nesta conta.")} />}
      </div>
      {importDialog}
    </SettingsGroup>
  );
}

function RestoreRow({ attachments }: { attachments: boolean }) {
  const t = useT();
  const app = useApp();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [operationId, setOperationId] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [mode, setMode] = useState<RestoreMode>("merge");
  const [preferences, setPreferences] = useState<RestorePreferences>("current");

  const choose = async (picked: File | undefined) => {
    if (!picked) return;
    const id = crypto.randomUUID();
    setFile(picked);
    setPreview(null);
    setResult(null);
    setFailure(null);
    setOperationId(id);
    setMode("merge");
    setPreferences("current");
    setBusy(true);
    try {
      setPreview(await api.portability.preview(picked, id));
    } catch (error) {
      if (error instanceof ApiFailure && error.code === "IMPORT_INVALID") {
        setPreview({ schemaVersion: null, counts: null, errors: (error.details?.errors as ImportPreview["errors"]) ?? [], destination: unknownDestination, previewToken: null, expiresAt: null });
      } else {
        setFailure(errorMessage(error));
      }
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!file || !preview?.previewToken || !operationId) return;
    const { destination } = preview;
    // Num espaço vazio, o backup ocupa o lugar do conteúdo inicial, com as preferências dele. Se o espaço
    // ganhar tarefas depois da prévia, juntar não apaga nada.
    const options = destination.empty ? { mode: "merge" as const, preferences: "backup" as const }
      : { mode, preferences: mode === "replace" ? "backup" as const : preferences };
    const ok = await app.confirm(destination.empty ? {
      title: t("Restaurar este backup?"),
      body: t("O backup será restaurado neste espaço."),
      confirmLabel: t("Restaurar"),
    } : mode === "merge" ? {
      title: t("Juntar este backup?"),
      body: t("O conteúdo do backup entra neste espaço. Nada do que já existe é apagado."),
      confirmLabel: t("Juntar"),
    } : {
      title: t("Substituir este espaço?"),
      body: <>{replaceLoss(destination)}{" "}{t("Não dá para desfazer.")}</>,
      confirmLabel: t("Substituir"), danger: true,
    });
    if (!ok) return;
    setBusy(true);
    setFailure(null);
    try {
      setResult(await api.portability.confirm(file, preview.previewToken, operationId, options));
      toast(t("Backup restaurado"));
      void app.refresh();
    } catch (error) {
      if (error instanceof ApiFailure && error.code === "NETWORK_ERROR") {
        setFailure(t("A conexão caiu durante a importação. Verifique o resultado antes de tentar de novo."));
      } else {
        setFailure(error instanceof ApiFailure && error.code === "PREVIEW_EXPIRED" ? t("A prévia expirou. Escolha o arquivo de novo.") : errorMessage(error));
      }
    } finally {
      setBusy(false);
    }
  };

  const check = async () => {
    if (!operationId) return;
    try {
      setResult(await api.portability.operation(operationId));
      setFailure(null);
      void app.refresh();
    } catch {
      setFailure(t("Nenhuma importação concluída com esta operação. Você pode tentar de novo."));
    }
  };

  const extra = (preview || failure || result) && (
    <div className="set-status" role="status">
      {file && <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{file.name}</div>}
      {result ? (
        <div style={{ color: "var(--accent-text)", fontWeight: 600 }}>{t("Restaurado:")}{" "}{countsText(result.summary)}</div>
      ) : preview && (
        <>
          {preview.counts && <div className="sub">{t("Versão")}{" "}{preview.schemaVersion} · {countsText(preview.counts)}
            {preview.attachments && <> · {t("{0} com {1}", [preview.attachments.count === 1 ? t("1 anexo") : t("{0} anexos", [preview.attachments.count]), formatBytes(preview.attachments.size)])}</>} · {preview.errors.length} {" "}{t("erros")}</div>}
          {preview.errors.slice(0, 6).map((item) => (
            <div key={item.path + item.message} className="field-error"><code>{item.path || t("arquivo")}</code>: {translateMessage(item.message)}</div>
          ))}
          {preview.errors.length > 6 && <div className="field-error">{t("e mais")}{" "}{preview.errors.length - 6} {" "}{t("erros.")}</div>}
          {preview.previewToken && !preview.destination.empty && (
            <RestoreChoice destination={preview.destination} mode={mode} onMode={setMode} preferences={preferences}
              onPreferences={setPreferences} disabled={busy} />
          )}
        </>
      )}
      {failure && <div className="field-error" role="alert">{translateMessage(failure)}</div>}
      {!result && (preview?.previewToken || (failure && operationId)) && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {preview?.previewToken && <button type="button" className={`btn ${!preview.destination.empty && mode === "replace" ? "danger" : "primary"}`}
            disabled={busy} onClick={() => void confirm()}>
            {preview.destination.empty ? t("Restaurar") : mode === "merge" ? t("Juntar") : t("Substituir")}</button>}
          {failure && operationId && preview?.previewToken && <button type="button" className="btn ghost" onClick={() => void check()}>{t("Verificar resultado")}</button>}
        </div>
      )}
    </div>
  );

  return (
    <SettingsRow icon={<IconUpload />} label={t("Restaurar backup")}
      hint={t("Junta um arquivo do Feito a este espaço ou substitui o que há nele. Num espaço novo, o backup ocupa o lugar das tarefas iniciais.")}
      control={<>
        <input ref={fileInput} type="file" accept={`application/json,.json${attachments ? ",application/zip,.zip" : ""}`} className="sr-only" id="import-file" tabIndex={-1}
          aria-hidden="true" onChange={(event) => { void choose(event.target.files?.[0]); event.target.value = ""; }} />
        <button type="button" className="btn" disabled={busy} onClick={() => fileInput.current?.click()}>
          {busy && !preview ? t("Lendo arquivo…") : file ? t("Escolher outro arquivo") : t("Escolher arquivo")}
        </button>
      </>}
      extra={extra} />
  );
}

/** Destino de uma prévia que falhou: nada para escolher. */
const unknownDestination: RestoreDestination = { empty: true, projects: 0, tasks: 0, attachments: 0, sharedProjects: 0, matchingLabels: 0 };

/** O que substituir apaga, numa frase. */
function replaceLoss({ projects, tasks, attachments, sharedProjects }: RestoreDestination) {
  const parts = [t("Apaga {0} projetos e {1} tarefas deste espaço, com comentários e histórico.", [projects, tasks])];
  if (attachments) parts.push(t("Os {0} anexos também são apagados.", [attachments]));
  if (sharedProjects) parts.push(t("Os links públicos de {0} projetos param de funcionar.", [sharedProjects]));
  return parts.join(" ");
}

/** Num espaço com tarefas: juntar ou substituir e, ao juntar, quais preferências ficam. */
function RestoreChoice({ destination, mode, onMode, preferences, onPreferences, disabled }: {
  destination: RestoreDestination; mode: RestoreMode; onMode: (mode: RestoreMode) => void;
  preferences: RestorePreferences; onPreferences: (preferences: RestorePreferences) => void; disabled: boolean;
}) {
  const t = useT();
  const option = <T extends string>(name: string, value: T, current: T, pick: (value: T) => void, label: string, hint: string) => (
    <label>
      <input type="radio" name={name} value={value} checked={current === value} disabled={disabled} onChange={() => pick(value)} />
      <span className="set-text"><span className="set-label">{label}</span><span>{hint}</span></span>
    </label>
  );
  const merged = destination.matchingLabels
    ? t("{0} etiquetas do backup já existem aqui e viram uma só.", [destination.matchingLabels]) : "";
  return (
    <>
      <fieldset className="choice-pick">
        <legend>{t("Este espaço não está vazio. Como restaurar?")}</legend>
        {option("restore-mode", "merge", mode, onMode, t("Juntar a este espaço"),
          [t("Mantém o que existe e acrescenta o backup. A Entrada do backup vai para o fim da sua."), merged].filter(Boolean).join(" "))}
        {option("restore-mode", "replace", mode, onMode, t("Substituir este espaço"), replaceLoss(destination))}
      </fieldset>
      {mode === "merge" ? (
        <fieldset className="choice-pick">
          <legend>{t("Preferências")}</legend>
          {option("restore-preferences", "current", preferences, onPreferences, t("Manter as atuais"),
            t("Tema, idioma, fuso horário e o resto continuam como estão."))}
          {option("restore-preferences", "backup", preferences, onPreferences, t("Usar as do backup"),
            t("Troca as preferências deste espaço pelas do arquivo."))}
        </fieldset>
      ) : (destination.attachments > 0 || destination.sharedProjects > 0) && (
        <div style={{ display: "flex", gap: 8, color: "var(--late)", fontWeight: 600, alignItems: "flex-start" }}>
          <IconAlert className="sm" style={{ marginTop: 2 }} />
          {t("Exporte um backup deste espaço antes, se quiser guardar o que há nele.")}
        </div>
      )}
    </>
  );
}
