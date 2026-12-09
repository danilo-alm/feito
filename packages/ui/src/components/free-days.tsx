"use client";
import type { ReactNode } from "react";
import { useEditorOpen } from "../client/editor-store";
import { dayParts, shortDate } from "../client/dates";
import { useT } from "./language";
import { IconPlus, IconUpcoming } from "./icons";
import { CreateSlot, useStartCreate } from "./task-editor";
import { Link } from "../navigation";

/** Um botão por dia livre, que abre o editor de criação já com a data. O `id` é a âncora usada pela faixa dos dias. */
function FreeDayButtons({ dates, scrollMargin }: { dates: string[]; scrollMargin: number }) {
  const t = useT();
  const startCreate = useStartCreate();
  return (
    <div className="free-days-grid">
      {dates.map((date) => {
        const { weekday, day } = dayParts(date);
        return (
          <button key={date} id={`day-${date}`} type="button" className="free-day" style={{ scrollMarginTop: scrollMargin }}
            aria-label={t("Adicionar tarefa em {0}", [shortDate(date)])} onClick={() => startCreate(`add:day:${date}`, { dueDate: date })}>
            <IconPlus className="sm" aria-hidden="true" /><span className="w">{weekday}</span>{day}
          </button>
        );
      })}
    </div>
  );
}

/** O editor do dia aberto aparece sob os botões, no mesmo cartão das tarefas. */
function FreeDayEditor({ dates }: { dates: string[] }) {
  return <>{dates.map((date) => <FreeDayEditorSlot key={date} date={date} />)}</>;
}

function FreeDayEditorSlot({ date }: { date: string }) {
  const open = useEditorOpen(`add:day:${date}`);
  if (!open) return null;
  return <div className="task-card free-days-editor"><CreateSlot slot={`add:day:${date}`} defaults={{ dueDate: date }} /></div>;
}

/** Dias seguidos sem nada planejado viram um só bloco, em vez de um título e um aviso por dia. */
export function FreeDays({ title, dates, scrollMargin }: { title: ReactNode; dates: string[]; scrollMargin: number }) {
  const t = useT();
  return (
    <section className="free-days" aria-label={t("Dias livres")}>
      <div className="free-days-h">
        <h2>{title}</h2>
        <span>{dates.length === 1 ? t("Dia livre.") : t("{0} dias livres.", [dates.length])}</span>
      </div>
      <FreeDayButtons dates={dates} scrollMargin={scrollMargin} />
      <FreeDayEditor dates={dates} />
    </section>
  );
}

/** A semana inteira sem nada planejado. O mascote segue no passeio pela borda de baixo; aqui fica só o ícone da tela. */
export function FreeWeek({ dates, inbox, scrollMargin }: { dates: string[]; inbox?: number; scrollMargin: number }) {
  const t = useT();
  const startCreate = useStartCreate();
  return (
    <section className="free-week" aria-labelledby="free-week-title">
      <span className="free-week-icon" aria-hidden="true"><IconUpcoming /></span>
      <h2 id="free-week-title">{t("Semana livre por enquanto")}</h2>
      <p>{t("Nada planejado para estes sete dias. Planeje algo ou aproveite o respiro.")}</p>
      <div className="free-week-actions">
        <button type="button" className="btn primary lg" onClick={() => startCreate(`add:day:${dates[0]}`, { dueDate: dates[0] })}>
          {t("Planejar uma tarefa")}
        </button>
        {!!inbox && <Link href="/inbox" className="btn lg">{t("Ver a Entrada · {0}", [inbox])}</Link>}
      </div>
      <FreeDayButtons dates={dates} scrollMargin={scrollMargin} />
      <FreeDayEditor dates={dates} />
    </section>
  );
}
