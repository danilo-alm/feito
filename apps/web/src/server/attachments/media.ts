import "server-only";

export function contentDisposition(name: string, inline: boolean) {
  const fallback = name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  const encoded = encodeURIComponent(name.toWellFormed())
    .replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${inline ? "inline" : "attachment"}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

/**
 * Reads a `Range` header with a single interval. Returns undefined when the whole file applies
 * (absent, malformed or several intervals) and null when the interval is not satisfiable.
 */
export function parseRange(header: string | null, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
  if (!match || (!match[1] && !match[2])) return undefined;
  const [first, last] = [match[1], match[2]].map((digits) => digits ? Number(digits) : undefined);
  if (first === undefined) {
    return last && size ? { start: Math.max(0, size - last), end: size - 1 } : null;
  }
  if (last !== undefined && last < first) return undefined;
  return first < size ? { start: first, end: Math.min(last ?? size - 1, size - 1) } : null;
}
