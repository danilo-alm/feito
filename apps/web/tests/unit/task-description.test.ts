import { describe, expect, it } from "vitest";
import { taskDescriptionExcerpt } from "@feito/core/domain/task-description";

describe("taskDescriptionExcerpt", () => {
  it("returns the first non-empty line", () => {
    expect(taskDescriptionExcerpt("\n  \n Única linha ")).toBe("Única linha");
    expect(taskDescriptionExcerpt(" \n ")).toBeNull();
  });

  it("ends in an ellipsis when more lines follow", () => {
    expect(taskDescriptionExcerpt("Primeira\n\nSegunda")).toBe("Primeira…");
    expect(taskDescriptionExcerpt("Primeira\n  \n")).toBe("Primeira");
  });

  it("ends in an ellipsis when the first line is cut", () => {
    const long = "a".repeat(150);
    expect(taskDescriptionExcerpt(long)).toBe(`${"a".repeat(140)}…`);
    expect(taskDescriptionExcerpt("a".repeat(140))).toBe("a".repeat(140));
  });
});
