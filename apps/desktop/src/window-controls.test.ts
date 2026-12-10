import { describe, expect, it } from "vitest";
import { parseButtonLayout } from "./window-controls";

describe("parseButtonLayout", () => {
  it("keeps the usual layout when the system gives no value", () => {
    expect(parseButtonLayout(null)).toEqual({ start: [], end: ["minimize", "maximize", "close"] });
    expect(parseButtonLayout(undefined)).toEqual({ start: [], end: ["minimize", "maximize", "close"] });
  });

  it("reads GNOME's default, with only Close at the end", () => {
    expect(parseButtonLayout("appmenu:close")).toEqual({ start: [], end: ["close"] });
  });

  it("places the buttons at the start in the system's order", () => {
    expect(parseButtonLayout("close,minimize,maximize:")).toEqual({ start: ["close", "minimize", "maximize"], end: [] });
  });

  it("splits the buttons between both ends", () => {
    expect(parseButtonLayout("close:minimize,maximize")).toEqual({ start: ["close"], end: ["minimize", "maximize"] });
  });

  it("treats a value without a colon as the start", () => {
    expect(parseButtonLayout("close")).toEqual({ start: ["close"], end: [] });
  });

  it("ignores items the app does not draw, spaces and repeats", () => {
    expect(parseButtonLayout("icon, close ,spacer,close:menu,minimize")).toEqual({ start: ["close"], end: ["minimize"] });
    expect(parseButtonLayout(":")).toEqual({ start: [], end: [] });
  });
});
