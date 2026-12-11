import { describe, expect, it } from "vitest";
import { firstOccurrenceDate, nextOccurrenceDate, plannedDates, seriesContinues, validNominalDate } from "@feito/core/domain/recurrence";
import type { RecurrenceRule } from "@feito/core/validation/product";

const rule = (
  frequency: RecurrenceRule["frequency"], anchorDate: string, nominalDate = anchorDate,
  options: Pick<RecurrenceRule, "interval" | "basis" | "endsAtDeadline"> = {},
): RecurrenceRule => ({ frequency, anchorDate, nominalDate, time: null, ...options });

describe("anchored recurrence", () => {
  it("advances a daily task beyond the local completion date or a later effective date", () => {
    expect(nextOccurrenceDate(rule("daily", "2026-11-16"), "2026-11-16", "2026-11-17")).toBe("2026-11-18");
    expect(nextOccurrenceDate(rule("daily", "2026-11-16"), "2026-11-22", "2026-11-17")).toBe("2026-11-23");
  });

  it("does not reopen the nominal Monday after early completion on Sunday", () => {
    expect(nextOccurrenceDate(rule("weekly", "2026-11-16"), "2026-11-15", "2026-11-15")).toBe("2026-11-23");
    expect(nextOccurrenceDate(rule("weekly", "2026-11-16"), "2026-12-08", "2026-11-25")).toBe("2026-12-14");
  });

  it("preserves the monthly anchor across February in common and leap years", () => {
    for (const [year, day] of [[2027, 28], [2028, 29]]) {
      const january = `${year}-01-31`;
      const february = `${year}-02-${day}`;
      expect(nextOccurrenceDate(rule("monthly", january), january, january)).toBe(february);
      expect(nextOccurrenceDate(rule("monthly", january, february), february, february)).toBe(`${year}-03-31`);
    }
  });

  it("uses a later nominal day within the threshold month when available", () => {
    expect(nextOccurrenceDate(rule("monthly", "2027-01-31"), "2027-03-04", "2027-03-25")).toBe("2027-03-31");
    expect(nextOccurrenceDate(rule("monthly", "2027-01-31"), "2027-03-04", "2027-03-31")).toBe("2027-04-30");
  });
});

describe("recurrence options", () => {
  it("repeats on weekdays and starts a weekend series on Monday", () => {
    // 2026-11-20 is a Friday.
    expect(nextOccurrenceDate(rule("weekdays", "2026-11-16"), "2026-11-20", "2026-11-20")).toBe("2026-11-23");
    expect(nextOccurrenceDate(rule("weekdays", "2026-11-16"), "2026-11-17", "2026-11-17")).toBe("2026-11-18");
    expect(firstOccurrenceDate("weekdays", "2026-11-21")).toBe("2026-11-23");
    expect(firstOccurrenceDate("weekly", "2026-11-21")).toBe("2026-11-21");
    expect(validNominalDate(rule("weekdays", "2026-11-16", "2026-11-22"))).toBe(false);
  });

  it("keeps the anchor's rhythm with an interval", () => {
    expect(nextOccurrenceDate(rule("daily", "2026-11-16", "2026-11-16", { interval: 3 }), "2026-11-16", "2026-11-16")).toBe("2026-11-19");
    expect(nextOccurrenceDate(rule("weekly", "2026-11-16", "2026-11-16", { interval: 2 }), "2026-11-16", "2026-11-24")).toBe("2026-11-30");
    expect(nextOccurrenceDate(rule("monthly", "2027-01-31", "2027-01-31", { interval: 2 }), "2027-01-31", "2027-01-31")).toBe("2027-03-31");
    expect(validNominalDate(rule("weekly", "2026-11-16", "2026-11-23", { interval: 2 }))).toBe(false);
    expect(validNominalDate(rule("weekly", "2026-11-16", "2026-11-30", { interval: 2 }))).toBe(true);
    expect(validNominalDate(rule("monthly", "2027-01-31", "2027-02-28"))).toBe(true);
  });

  it("repeats every year on the anchor day, falling back to February 28", () => {
    expect(nextOccurrenceDate(rule("yearly", "2026-12-10"), "2026-12-10", "2026-12-10")).toBe("2027-12-10");
    expect(nextOccurrenceDate(rule("yearly", "2028-02-29"), "2028-02-29", "2028-02-29")).toBe("2029-02-28");
    expect(nextOccurrenceDate(rule("yearly", "2028-02-29", "2029-02-28"), "2029-02-28", "2029-02-28")).toBe("2030-02-28");
  });

  it("counts from the completion date when based on completion", () => {
    const completion = rule("weekly", "2026-11-16", "2026-11-16", { basis: "completion", interval: 2 });
    expect(nextOccurrenceDate(completion, "2026-11-16", "2026-11-19")).toBe("2026-12-03");
    expect(validNominalDate({ ...completion, nominalDate: "2026-12-03" })).toBe(true);
    expect([...plannedDates({ ...completion, nominalDate: "2026-12-03" }, "2026-11-01", "2026-12-31")]).toEqual(["2026-12-03"]);
  });

  it("ends after the last date on or before the deadline", () => {
    const ending = rule("daily", "2026-11-16", "2026-11-16", { endsAtDeadline: true });
    expect(seriesContinues(ending, "2026-11-20", "2026-11-20")).toBe(true);
    expect(seriesContinues(ending, "2026-11-21", "2026-11-20")).toBe(false);
    expect(seriesContinues(ending, "2026-11-21", null)).toBe(true);
    expect(seriesContinues(rule("daily", "2026-11-16"), "2026-11-21", "2026-11-20")).toBe(true);
  });

  it("lists the planned dates of a schedule", () => {
    expect([...plannedDates(rule("weekdays", "2026-11-19"), "2026-11-18", "2026-11-24")])
      .toEqual(["2026-11-19", "2026-11-20", "2026-11-23", "2026-11-24"]);
    expect([...plannedDates(rule("weekly", "2026-11-02", "2026-11-02", { interval: 2 }), "2026-11-10", "2026-12-31")])
      .toEqual(["2026-11-16", "2026-11-30", "2026-12-14", "2026-12-28"]);
  });
});
