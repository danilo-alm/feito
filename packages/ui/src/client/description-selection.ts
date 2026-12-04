/**
 * Liga o texto formatado da descrição à fonte em Markdown. O renderizador grava em `data-source`, para cada
 * texto direto do elemento, o trecho de origem: `início-fim`, ou `~início-fim` quando só o elemento tem posição.
 */
type Point = { offset?: number };
type MarkdownNode = {
  type: string; value?: string; children?: MarkdownNode[];
  properties?: Record<string, unknown>; position?: { start: Point; end: Point };
};

const span = (node: MarkdownNode) => node.position?.start.offset === undefined || node.position.end.offset === undefined
  ? null : `${node.position.start.offset}-${node.position.end.offset}`;

export function markSource() {
  const visit = (node: MarkdownNode) => {
    const texts = (node.children ?? []).filter((child) => child.type === "text");
    if (node.type === "element" && texts.some((child) => child.value?.trim())) {
      const own = span(node);
      node.properties = {
        ...node.properties,
        "data-source": texts.map((child) => !child.value?.trim() ? "" : span(child) ?? (own ? `~${own}` : "")).join(","),
      };
    }
    node.children?.forEach(visit);
  };
  return visit;
}

/** Posição em `source` (o trecho de origem) da posição `offset` do texto exibido. */
export function sourceOffset(source: string, text: string, offset: number, exact: boolean) {
  const at = source.indexOf(text);
  if (at !== -1) return at + offset;
  // Escapes, entidades e recuos retirados: acompanha os caracteres na ordem em que aparecem na fonte.
  let position = !exact && /^(?:```|~~~)/.test(source) ? source.indexOf("\n") + 1 : 0;
  for (let index = 0; index < offset; index++) {
    const found = source.indexOf(text[index], position);
    if (found !== -1) position = found + 1;
  }
  return position;
}

function textSource(node: Text) {
  const parent = node.parentElement;
  const index = [...parent?.childNodes ?? []].filter((child) => child.nodeType === Node.TEXT_NODE).indexOf(node);
  const match = /^(~?)(\d+)-(\d+)$/.exec(parent?.getAttribute("data-source")?.split(",")[index] ?? "");
  return match && { node, exact: !match[1], from: Number(match[2]), to: Number(match[3]) };
}

/** Trecho da fonte que corresponde à seleção feita no texto formatado. */
export function selectedSource(root: HTMLElement, range: Range, value: string): { start: number; end: number } | null {
  const texts: NonNullable<ReturnType<typeof textSource>>[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = textSource(walker.currentNode as Text);
    if (text) texts.push(text);
  }
  const startOf = ({ node }: { node: Text }) => range.startContainer === node ? range.startOffset : 0;
  const endOf = ({ node }: { node: Text }) => range.endContainer === node ? range.endOffset : node.data.length;
  const selected = texts.filter((text) => range.intersectsNode(text.node) && startOf(text) < endOf(text));
  const first = selected[0];
  const last = selected.at(-1);
  if (!first || !last) return null;
  // Tudo selecionado inclui também os marcadores em volta, para que digitar substitua a descrição inteira.
  if (first === texts[0] && last === texts.at(-1) && !startOf(first) && endOf(last) === last.node.data.length) {
    return { start: 0, end: value.length };
  }
  const locate = (text: typeof first, offset: number) =>
    text.from + sourceOffset(value.slice(text.from, text.to), text.node.data, offset, text.exact);
  return { start: locate(first, startOf(first)), end: locate(last, endOf(last)) };
}
