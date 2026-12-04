"use client";

import type { CompletedEntry, HistoryProject } from "@feito/core/types";
import { tagColor } from "../client/colors";
import { FREQUENCY_LABEL } from "../client/dates";
import { intlLocale } from "../client/locale";
import { useApp } from "./app";
import { IconCheck, IconInbox, IconRepeat } from "./icons";
import { useT } from "./language";
import { Glyph } from "./project-style";

/** Projetos arquivados não estão na navegação, então a cor vem do próprio histórico. */
export function historyProjectColor({ id, isInbox, color }: HistoryProject) {
  if (isInbox) return "var(--p4)";
  return color ? `var(--proj-${color})` : tagColor(id);
}

export function HistoryProjectGlyph({ project }: { project: HistoryProject }) {
  return project.isInbox ? <IconInbox className="ic-inbox" />
    : <Glyph icon={project.icon} style={{ color: historyProjectColor(project) }} />;
}

/** Uma conclusão no histórico. O título fica sem risco, porque a linha conta o que foi feito. */
export function CompletedEntryRow({ entry, project, timezone }: { entry: CompletedEntry; project?: HistoryProject; timezone: string }) {
  const t = useT();
  const app = useApp();
  const time = new Intl.DateTimeFormat(intlLocale(), { timeZone: timezone, hour: "2-digit", minute: "2-digit" })
    .format(new Date(entry.completedAt));
  return (
    <button type="button" className="done-entry" onClick={() => app.openTask(entry.taskId, [entry.taskId])}>
      <span className="done-entry-mark" aria-hidden="true"><IconCheck /></span>
      <span className="done-entry-body">
        <span className="done-entry-line">
          <span className="done-entry-title">{entry.title}</span>
          {project && <span className="t-origin">
            <HistoryProjectGlyph project={project} />
            <span className="t-origin-name">{project.isInbox ? t("Entrada") : project.name}</span>
          </span>}
        </span>
        <span className="t-meta">
          <span>{time}</span>
          {entry.recurrence && <span><IconRepeat className="ic-repeat" />{t(FREQUENCY_LABEL[entry.recurrence.frequency])}</span>}
          {entry.postponed > 0 && <span className="done-entry-late">
            {entry.postponed === 1 ? t("Adiada 1 vez") : t("Adiada {0} vezes", [entry.postponed])}
          </span>}
        </span>
      </span>
    </button>
  );
}
