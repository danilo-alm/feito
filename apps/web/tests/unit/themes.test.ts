import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { DARK_THEMES, LIGHT_THEMES } from "@feito/core/types";
import { themeName } from "@feito/ui/client/themes";

const css = readFileSync(new URL("../../../../packages/ui/src/globals.css", import.meta.url), "utf8");
const names = [...LIGHT_THEMES, ...DARK_THEMES];

function tokens(theme: string) {
  const block = new RegExp(`\\[data-theme="${theme}"\\]\\{\\n([^}]*)\\}`).exec(css)?.[1] ?? "";
  return {
    values: Object.fromEntries([...block.matchAll(/(--[\w-]+):([^;]+);/g)].map(([, name, value]) => [name, value])),
    scheme: /color-scheme:(\w+)/.exec(block)?.[1],
  };
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

it("gives every theme its own name", () => {
  expect(new Set(names.map((theme) => themeName(theme, (text) => text))).size).toBe(names.length);
});

it.each(names)("%s defines every token, its color scheme and readable text", (theme) => {
  const { values, scheme } = tokens(theme);
  expect(Object.keys(values).sort()).toEqual(Object.keys(tokens("feito-light").values).sort());
  expect(scheme).toBe((LIGHT_THEMES as readonly string[]).includes(theme) ? "light" : "dark");
  for (const [front, back] of [["--text", "--bg"], ["--text-2", "--bg"], ["--accent-text", "--bg"], ["--on-accent", "--accent"]]) {
    expect(contrast(values[front], values[back]), `${front} / ${back}`).toBeGreaterThanOrEqual(4.5);
  }
});
