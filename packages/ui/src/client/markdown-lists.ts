/** A Markdown list item: indentation, marker (`-`, `*`, `+`, `1.` or `1)`), an optional checkbox and the text. */
const ITEM = /^(\s*)([-*+]|(\d+)([.)]))(\s+)(\[[ xX]\]\s+)?(.*)$/;

/**
 * Continues a Markdown list when a line break is typed at the end of an item, as editors do: the new line gets
 * the next marker (the same bullet, the next number, an empty checkbox). A break on an empty item ends the
 * list instead, taking the marker away. `before` and `after` are the text around one typed line break; returns
 * the new text and where the cursor goes, or `null` when the break is not one to continue.
 */
export function continueList(before: string, after: string): { text: string; cursor: number } | null {
  if (after.length !== before.length + 1) return null;
  let at = 0;
  while (at < before.length && before[at] === after[at]) at += 1;
  if (after[at] !== "\n" || after.slice(at + 1) !== before.slice(at)) return null;
  // Next to other breaks it could be any of them: take the first, the one that ends the line above.
  while (at > 0 && before[at - 1] === "\n") at -= 1;
  const lineStart = before.lastIndexOf("\n", at - 1) + 1;
  const lineEnd = before.indexOf("\n", at);
  // Only a break at the end of the line continues it: one in the middle splits the text as typed.
  if (lineEnd !== -1 && lineEnd !== at) return null;
  if (lineEnd === -1 && at !== before.length) return null;
  const match = ITEM.exec(before.slice(lineStart, at));
  if (!match) return null;
  const [, indent = "", bullet = "", number, delimiter, space = " ", checkbox, text = ""] = match;
  if (!text.trim()) {
    // An empty item ends the list: the marker goes and the cursor stays on that line.
    const kept = before.slice(0, lineStart) + before.slice(at);
    return { text: kept, cursor: lineStart };
  }
  const marker = number !== undefined ? `${Number(number) + 1}${delimiter}` : bullet;
  const next = `\n${indent}${marker}${space}${checkbox ? "[ ] " : ""}`;
  return { text: before.slice(0, at) + next + before.slice(at), cursor: at + next.length };
}
