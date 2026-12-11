import { describe, expect, it } from "vitest";
import { daysInMonth, durationAmount, durationUnit, monthStart, parseDueInput, parseDuration, timeEnd, timeRange } from "@feito/ui/client/dates";

// Quinta-feira, 19 de novembro de 2026.
const REF = "2026-11-19";

describe("parseDueInput", () => {
  it.each([
    ["hoje", "2026-11-19"],
    ["Amanhã", "2026-11-20"],
    ["fim de semana", "2026-11-21"],
    ["próxima semana", "2026-11-23"],
    ["sexta", "2026-11-20"],
    ["quinta-feira", "2026-11-26"],
    ["em 3 dias", "2026-11-22"],
    ["25/12", "2026-12-25"],
    ["10/1", "2027-01-10"],
    ["1/2/28", "2028-02-01"],
    ["25 dez", "2026-12-25"],
    ["5 de março", "2027-03-05"],
    ["jan 4 2028", "2028-01-04"],
    ["2027-01-04", "2027-01-04"],
  ])("%s → %s", (input, expected) => {
    expect(parseDueInput(input, REF, "pt-BR")).toBe(expected);
  });

  it.each(["", "banana", "31/02", "32 dez", "13/13"])("rejeita %j", (input) => {
    expect(parseDueInput(input, REF, "pt-BR")).toBeNull();
  });
});

describe("month helpers", () => {
  it("steps across years", () => {
    expect(monthStart(REF)).toBe("2026-11-01");
    expect(monthStart(REF, 2)).toBe("2027-01-01");
    expect(monthStart(REF, -11)).toBe("2025-12-01");
    expect(daysInMonth("2028-02-01")).toBe(29);
  });
});

describe("duration helpers", () => {
  it("reads the typed amount in the unit", () => {
    expect(parseDuration("", "hours")).toBeNull();
    expect(parseDuration("90", "minutes")).toBe(90);
    expect(parseDuration("1,5", "hours")).toBe(90);
    expect(parseDuration("0.25", "hours")).toBe(15);
    expect(parseDuration("24", "hours")).toBe(1440);
  });

  it.each([["0", "minutes"], ["25", "hours"], ["1441", "minutes"], ["1,2,3", "hours"], ["abc", "minutes"]] as const)("rejeita %j em %s", (text, unit) => {
    expect(parseDuration(text, unit)).toBeNaN();
  });

  it("shows the same duration in either unit", () => {
    expect(durationAmount(90, "hours", "pt-BR")).toBe("1,5");
    expect(durationAmount(90, "hours", "en")).toBe("1.5");
    expect(durationAmount(90, "minutes")).toBe("90");
    expect(durationAmount(1440, "minutes")).toBe("1440");
    expect(durationUnit(120)).toBe("hours");
    expect(durationUnit(45)).toBe("minutes");
    expect(durationUnit(null)).toBe("hours");
  });

  it("marks a range that ends the next day", () => {
    expect(timeEnd("14:30", 60)).toEqual({ end: "15:30", nextDay: false });
    expect(timeEnd("23:00", 60)).toEqual({ end: "00:00", nextDay: true });
    expect(timeRange("14:30", 60, "24h")).toBe("14:30 – 15:30");
    expect(timeRange("23:00", 120, "24h")).toBe("23:00 – 01:00 +1");
  });
});
