/**
 * Foco movido pelo código (abrir um diálogo ou menu, devolver o foco ao botão que o abriu) segue o último meio de
 * interação: depois do mouse ou do toque, o elemento recebe o foco sem o anel de foco; depois do teclado, o navegador
 * mostra o anel como de costume. Campos de texto mantêm o indicador, porque nele o foco é o próprio cursor.
 */
export type InputModality = "keyboard" | "pointer";

/** `focusVisible` ainda não está no lib.dom do TypeScript. */
type VisibleFocusOptions = FocusOptions & { focusVisible?: boolean };

type Focusable = { focus(options?: FocusOptions): void };

const MODIFIERS = new Set(["Alt", "AltGraph", "Control", "Meta", "Shift", "CapsLock", "Fn", "OS"]);
const NON_TEXT_INPUTS = new Set(["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"]);

function isTextEntry(element: Focusable) {
  const node = element as Partial<HTMLElement & HTMLInputElement>;
  const tag = node.tagName?.toLowerCase();
  if (tag === "textarea" || node.isContentEditable) return true;
  return tag === "input" && !NON_TEXT_INPUTS.has((node.type ?? "text").toLowerCase());
}

export function focusOptionsFor(modality: InputModality | null, element: Focusable, options?: FocusOptions): VisibleFocusOptions | undefined {
  if (modality !== "pointer" || isTextEntry(element)) return options;
  return { ...options, focusVisible: false };
}

export function watchInputModality(target: EventTarget) {
  let last: InputModality | null = null;
  const pointer = () => { last = "pointer"; };
  const key = (event: Event) => {
    if (!MODIFIERS.has((event as KeyboardEvent).key)) last = "keyboard";
  };
  const capture = { capture: true };
  target.addEventListener("pointerdown", pointer, capture);
  target.addEventListener("keydown", key, capture);
  return {
    last: () => last,
    focus(element: Focusable | null | undefined, options?: FocusOptions) {
      element?.focus(focusOptionsFor(last, element, options));
    },
    dispose() {
      target.removeEventListener("pointerdown", pointer, capture);
      target.removeEventListener("keydown", key, capture);
    },
  };
}

const modality = typeof document === "undefined" ? null : watchInputModality(document);

export const lastInputModality = () => modality?.last() ?? null;

/** Move o foco pelo código sem acender o anel de foco quando a interação veio do mouse ou do toque. */
export function moveFocus(element: Focusable | null | undefined, options?: FocusOptions) {
  if (modality) modality.focus(element, options);
  else element?.focus(options);
}
