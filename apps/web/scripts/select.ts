import { emitKeypressEvents, type Key } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { stripVTControlCharacters, styleText } from "node:util";
import { searchTerms } from "@feito/core/domain/timezones";

type Option<Value extends string> = { value: Value; label: string; detail: string; /** Already folded by `fold`. */ search: string };
type Input = Readable & { isRaw?: boolean; setRawMode?: (raw: boolean) => unknown };
type Output = Writable & { columns?: number; rows?: number };

const PAGE = 10;

/** Terminal list chosen with the arrow keys. Typing filters it. Returns undefined when the person cancels. */
export function select<Value extends string>({ title, options, initial, input, output }: {
  title: string; options: readonly Option<Value>[]; initial?: Value; input: Input; output: Output;
}): Promise<Value | undefined> {
  let query = "";
  let visible = options;
  let active = Math.max(0, options.findIndex(({ value }) => value === initial));
  let drawn = 0;

  // A line that wraps would break the count of lines to erase.
  const fit = (text: string) => [...text].slice(0, (output.columns || 80) - 1).join("");
  const draw = (lines: string[]) => {
    output.write(`${drawn ? `\x1b[${drawn}A` : ""}\r\x1b[J${lines.map((line) => `${line}\n`).join("")}`);
    drawn = lines.length;
  };
  const render = () => {
    const page = Math.max(1, Math.min(PAGE, (output.rows || 24) - 4));
    const start = Math.max(0, Math.min(active - Math.floor(page / 2), visible.length - page));
    const rows = visible.slice(start, start + page).map((option, index) => {
      const selected = start + index === active;
      const line = fit(`${selected ? "›" : " "} ${option.label}  ${option.detail}`);
      return selected ? styleText(["bold", "cyan"], line, { validateStream: false }) : line;
    });
    draw([
      fit(`${title}: ${query}`),
      ...(rows.length ? rows : [fit("  Nada encontrado.")]),
      fit(`  ${visible.length} de ${options.length} · digite para filtrar · ↑↓ para mover · Enter para escolher`),
    ]);
  };
  const filter = (text: string) => {
    query = text;
    const terms = searchTerms(query);
    visible = options.filter(({ search }) => terms.every((term) => search.includes(term)));
    active = 0;
  };

  return new Promise((resolve) => {
    const wasRaw = !!input.isRaw;
    const finish = (option?: Option<Value>) => {
      input.off("keypress", onKey);
      input.off("end", onEnd);
      input.setRawMode?.(wasRaw);
      input.pause();
      draw(option ? [fit(`${title}: ${option.label} (${option.value})`)] : []);
      output.write("\x1b[?25h");
      resolve(option?.value);
    };
    const onEnd = () => finish();
    const onKey = (text: string | undefined, key: Key) => {
      const last = visible.length - 1;
      if (key.ctrl && (key.name === "c" || key.name === "d")) return finish();
      if (key.name === "escape") {
        if (!query) return finish();
        filter("");
      } else if (key.name === "return" || key.name === "enter") {
        if (visible[active]) return finish(visible[active]);
      } else if (key.name === "up") active = active > 0 ? active - 1 : Math.max(0, last);
      else if (key.name === "down") active = active < last ? active + 1 : 0;
      else if (key.name === "pageup") active = Math.max(0, active - PAGE);
      else if (key.name === "pagedown") active = Math.max(0, Math.min(last, active + PAGE));
      else if (key.name === "home") active = 0;
      else if (key.name === "end") active = Math.max(0, last);
      else if (key.name === "backspace") filter([...query].slice(0, -1).join(""));
      else if (key.ctrl && key.name === "u") filter("");
      else if (text && !key.ctrl && !key.meta && stripVTControlCharacters(text) === text && text >= " ") filter(query + text);
      render();
    };
    emitKeypressEvents(input);
    input.setRawMode?.(true);
    input.on("keypress", onKey);
    input.once("end", onEnd);
    input.resume();
    output.write("\x1b[?25l");
    render();
  });
}
