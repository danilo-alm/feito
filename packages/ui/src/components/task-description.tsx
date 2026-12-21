"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type TextareaHTMLAttributes } from "react";
import { continueMarkdownBlock, formatDescription, indentDescription, type DescriptionFormat, type TextSelection } from "../client/description-formatting";
import { DESCRIPTION_LONG } from "../client/description-collapse";
import { selectedSource } from "../client/description-selection";
import { lastInputModality } from "../client/focus-modality";
import { IconBold, IconBulletList, IconCode, IconHeading, IconItalic, IconLink, IconNumberList, IconQuote, IconStrike, IconTaskList } from "./icons";
import { useT } from "./language";
import { useSpellcheck } from "../client/device-preferences";
import { Collapse, motionEasing, motionMs } from "./motion";
import { TaskMarkdown } from "./task-markdown";
import { useAutoGrow, useIsTouch } from "./ui";

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "children" | "onChange" | "onBlur"> & {
  value: string;
  defaultPreview?: boolean;
  /** Mostra a barra de formatação; só o popup de detalhes a usa. */
  toolbar?: boolean;
  /** Recolhe a prévia longa atrás de "Ver mais"; só o popup de detalhes a usa. */
  collapsible?: boolean;
  onValueChange: (value: string) => void;
  onCommit?: () => void;
  onEdit?: () => void;
  editing?: boolean;
};

const formats = [
  ["heading", "Título de nível 1", IconHeading], ["bold", "Negrito", IconBold],
  ["italic", "Itálico", IconItalic], ["strike", "Tachado", IconStrike], ["link", "Inserir link", IconLink],
  ["list", "Lista com marcadores", IconBulletList], ["ordered", "Lista numerada", IconNumberList], ["task", "Lista de tarefas", IconTaskList],
  ["quote", "Citação", IconQuote], ["code", "Código", IconCode],
] as const;

export function TaskDescription({ value, defaultPreview = false, toolbar = false, collapsible = false, readOnly, onValueChange, onCommit, onEdit, editing = false, ...props }: Props) {
  const t = useT();
  const spellCheck = useSpellcheck();
  const generatedId = useId();
  const id = props.id ?? generatedId;
  const [preview, setPreview] = useState(defaultPreview && !!value);
  /** Foco pendente ao abrir a edição, com o trecho selecionado na prévia quando houver. */
  const focusEditor = useRef<{ start: number; end: number } | boolean>(false);
  const editor = useRef<HTMLTextAreaElement | null>(null);
  const input = useAutoGrow(value);
  const showingPreview = readOnly || (!editing && (onEdit ? defaultPreview : preview));
  const selection = useRef<{ start: number; end: number } | null>(null);
  const [limitError, setLimitError] = useState(false);
  const pointerActive = useRef(false);
  const previewPending = useRef(false);
  const pressedPreview = useRef(false);
  const touch = useIsTouch();
  const [long, setLong] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const clip = useRef<HTMLDivElement | null>(null);
  const content = useRef<HTMLDivElement | null>(null);
  const more = useRef<HTMLButtonElement | null>(null);
  /** Altura de onde a animação de abrir ou recolher parte. */
  const resizeFrom = useRef<number | null>(null);

  useLayoutEffect(() => {
    const element = content.current;
    if (!collapsible || !showingPreview || !element) return;
    const measure = () => setLong(element.offsetHeight > DESCRIPTION_LONG);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [collapsible, showingPreview, value]);

  useLayoutEffect(() => {
    const element = clip.current;
    const from = resizeFrom.current;
    resizeFrom.current = null;
    if (!element || from === null) return;
    const duration = motionMs("slow");
    // Recolher de muito longe deixaria o botão fora da tela.
    if (!expanded) more.current?.scrollIntoView?.({ block: "nearest" });
    if (duration) element.animate([{ maxHeight: `${from}px` }, { maxHeight: `${element.offsetHeight}px` }],
      { duration, easing: motionEasing("in-out") });
  }, [expanded]);

  const toggleExpanded = () => {
    resizeFrom.current = clip.current?.offsetHeight ?? null;
    setExpanded((current) => !current);
  };

  useEffect(() => {
    if (showingPreview) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const down = () => { pointerActive.current = true; };
    const up = () => {
      pointerActive.current = false;
      timer = setTimeout(() => { if (previewPending.current) setPreview(true); }, 0);
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    return () => {
      clearTimeout(timer);
      pointerActive.current = false;
      previewPending.current = false;
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
    };
  }, [showingPreview]);

  useLayoutEffect(() => {
    if (selection.current && editor.current) {
      editor.current.focus();
      editor.current.setSelectionRange(selection.current.start, selection.current.end);
      selection.current = null;
    }
  }, [value]);

  const format = (kind: DescriptionFormat) => {
    const element = editor.current;
    if (element) apply(element, formatDescription(value, element.selectionStart, element.selectionEnd, kind, t("texto")));
  };

  const apply = (element: HTMLTextAreaElement, result: TextSelection) => {
    if (result.value.length > (props.maxLength ?? 10_000)) { setLimitError(true); element.focus(); return; }
    setLimitError(false);
    selection.current = result;
    if (result.value === value) {
      element.focus();
      element.setSelectionRange(result.start, result.end);
      selection.current = null;
    } else {
      // A operação nativa mantém a formatação no histórico de desfazer do textarea.
      let from = 0;
      while (from < value.length && from < result.value.length && value[from] === result.value[from]) from++;
      let suffix = 0;
      while (suffix < value.length - from && suffix < result.value.length - from
        && value[value.length - suffix - 1] === result.value[result.value.length - suffix - 1]) suffix++;
      element.focus();
      element.setSelectionRange(from, value.length - suffix);
      if (typeof document.execCommand === "function") {
        const text = result.value.slice(from, result.value.length - suffix);
        if (text) document.execCommand("insertText", false, text);
        else document.execCommand("delete");
      }
      onValueChange(result.value);
    }
  };

  // Antes da pintura: a prévia que recebeu o foco pelo teclado não chega a aparecer selecionada.
  useLayoutEffect(() => {
    if (!showingPreview && focusEditor.current) {
      editor.current?.focus();
      if (focusEditor.current !== true) editor.current?.setSelectionRange(focusEditor.current.start, focusEditor.current.end);
      focusEditor.current = false;
    }
  }, [showingPreview, input]);

  /** Selecionar texto com o mouse na prévia abre a edição com o mesmo trecho selecionado na fonte. */
  const openEditor = () => { onEdit?.(); setPreview(false); };
  const editSelection = (preview: HTMLElement) => {
    document.addEventListener("mouseup", () => setTimeout(() => {
      // Depois do clique: um clique simples já abriu a edição por conta própria.
      const selected = window.getSelection();
      if (!preview.isConnected || !selected?.rangeCount || selected.isCollapsed) return;
      const source = selectedSource(preview, selected.getRangeAt(0), value);
      if (!source) return;
      focusEditor.current = source;
      openEditor();
    }, 0), { once: true });
  };

  return (
    <div className="task-description" onFocus={() => { previewPending.current = false; }} onKeyDown={(event) => {
      // Onde a edição é salva ao sair, Esc salva e volta à prévia sem fechar o diálogo em volta.
      // O foco vai para o diálogo, para a prévia não ficar com aparência de selecionada.
      if (event.key !== "Escape" || !onCommit || showingPreview) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.nativeEvent.isComposing) return;
      event.currentTarget.closest<HTMLElement>('[role="dialog"]')?.focus();
    }} onBlur={(event) => {
      if (event.currentTarget.contains(event.relatedTarget)) return;
      if (!showingPreview && !editing) {
        onCommit?.();
        // A barra não pode desaparecer entre pressionar e soltar o botão de salvar.
        if (pointerActive.current) previewPending.current = true;
        else setPreview(true);
      }
    }}>
      {showingPreview ? <div role="region" aria-label={t("Descrição")}
        className={[!readOnly && "task-description-preview", !value && "task-description-empty"].filter(Boolean).join(" ") || undefined}
        tabIndex={readOnly ? undefined : 0}
        // Sem texto não há o que selecionar. O CSS não basta no WebKit, que deixa o arraste começar aqui e marcar o título.
        onMouseDown={(event) => {
          if (!value) event.preventDefault();
          else if (!readOnly && event.button === 0 && (!touch || pressedPreview.current)) editSelection(event.currentTarget);
        }}
        onFocus={(event) => {
          // Pelo teclado (Tab a partir do título), o foco entra direto no texto editável, sem parar na prévia.
          // O mouse segue pelo clique, que preserva o trecho selecionado; o foco vindo de dentro (ex.: "Tentar de novo") fica.
          if (readOnly || event.target !== event.currentTarget || event.currentTarget.contains(event.relatedTarget)
            || lastInputModality() === "pointer") return;
          focusEditor.current = true;
          openEditor();
        }}
        onPointerDown={() => { pressedPreview.current = true; }}
        onPointerCancel={() => { pressedPreview.current = false; }}
        onClick={(event) => {
          // O clique que abriu a folha pode cair sob o dedo. Só um toque iniciado na prévia entra em edição.
          const pressed = pressedPreview.current;
          pressedPreview.current = false;
          if ((touch && event.detail > 0 && !pressed) || readOnly || (event.target as HTMLElement).closest("a") || !window.getSelection()?.isCollapsed) return;
          focusEditor.current = true;
          openEditor();
        }}
        onKeyDown={(event) => {
          if (readOnly || event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
          event.preventDefault();
          focusEditor.current = true;
          openEditor();
        }}>
        {value ? <div ref={clip} id={`${id}-text`} className="desc-clip" data-clipped={long && !expanded || undefined}
          onFocus={(event) => {
            // Um link abaixo do corte que recebe o foco pelo teclado precisa aparecer.
            if (long && !expanded && event.target.getBoundingClientRect().bottom > event.currentTarget.getBoundingClientRect().bottom) setExpanded(true);
          }}>
          <div ref={content}><TaskMarkdown>{value}</TaskMarkdown></div>
        </div> : <p className="hint">{t(readOnly ? "Sem descrição." : "Descrição")}</p>}
      </div> : <>
        <label htmlFor={id} className="sr-only">{t("Descrição")}</label>
        <textarea {...props} id={id} spellCheck={spellCheck} ref={(element) => { editor.current = element; input(element); }} value={value} rows={1} maxLength={10_000}
          onChange={(event) => { setLimitError(false); onValueChange(event.target.value); }}
          onKeyDown={(event) => {
            const shortcut = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
              ? ({ b: "bold", i: "italic", k: "link" } as const)[event.key.toLowerCase() as "b" | "i" | "k"] : undefined;
            if (shortcut) { event.preventDefault(); event.stopPropagation(); format(shortcut); return; }
            const composing = event.nativeEvent.isComposing;
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && !composing && onCommit) {
              // Salva e volta à prévia, como o Esc. Nos editores com botão, o formulário trata o atalho.
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.closest<HTMLElement>('[role="dialog"]')?.focus();
              return;
            }
            // O Tab recua o texto; Alt+F10 leva o foco à barra de formatação.
            if (event.key === "F10" && event.altKey && toolbar) {
              event.preventDefault();
              event.currentTarget.closest(".task-description")?.querySelector<HTMLElement>(".description-formatting button")?.focus();
              return;
            }
            if (event.key === "Tab" && !event.altKey && !event.ctrlKey && !event.metaKey && !composing) {
              const indented = value
                ? indentDescription(value, event.currentTarget.selectionStart, event.currentTarget.selectionEnd, event.shiftKey) : null;
              // Campo vazio, ou Shift+Tab sem recuo nos editores com botão: o Tab segue entre os campos.
              if (!indented && (!value || !onCommit)) return;
              event.preventDefault();
              event.stopPropagation();
              if (indented) apply(event.currentTarget, indented);
              return;
            }
            const plainEnter = event.key === "Enter" && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey
              && !composing;
            const block = plainEnter ? continueMarkdownBlock(value, event.currentTarget.selectionStart, event.currentTarget.selectionEnd) : null;
            if (block) { event.preventDefault(); event.stopPropagation(); apply(event.currentTarget, block); }
            else props.onKeyDown?.(event);
          }} />
        {limitError && <p className="hint" role="status">{t("A descrição atingiu o limite de {0} caracteres.", [props.maxLength ?? 10_000])}</p>}
      </>}
      {showingPreview && long && !!value && <button ref={more} type="button" className="desc-more"
        aria-expanded={expanded} aria-controls={`${id}-text`} onClick={toggleExpanded}>{t(expanded ? "Ver menos" : "Ver mais")}</button>}
      <Collapse open={toolbar && !showingPreview} appear={false}>
        <div className="description-formatting" role="group" aria-label={t("Formatação da descrição")} aria-keyshortcuts="Alt+F10">
          {formats.map(([kind, label, Icon]) => <button key={kind} type="button" className="icon-btn"
            aria-label={t(label)} data-tooltip={t(label)} aria-controls={id}
            onPointerDown={(event) => { if (event.pointerType === "mouse") event.preventDefault(); }}
            onClick={() => format(kind)}><Icon /></button>)}
        </div>
      </Collapse>
    </div>
  );
}
