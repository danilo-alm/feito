import { describe, expect, it } from "vitest";
import { continueList } from "@feito/ui/client/markdown-lists";

/** Types a line break at `at` and returns what the editor shows. */
const enter = (text: string, at = text.length) => continueList(text, `${text.slice(0, at)}\n${text.slice(at)}`);

describe("continueList", () => {
  it("continues bullets, numbers and checkboxes with the next marker", () => {
    expect(enter("- pão")).toEqual({ text: "- pão\n- ", cursor: 8 });
    expect(enter("* pão")).toEqual({ text: "* pão\n* ", cursor: 8 });
    expect(enter("9. pão")).toEqual({ text: "9. pão\n10. ", cursor: 11 });
    expect(enter("1) pão")).toEqual({ text: "1) pão\n2) ", cursor: 10 });
    expect(enter("- [x] pão")).toEqual({ text: "- [x] pão\n- [ ] ", cursor: 16 });
    expect(enter("Lista\n  - pão")).toEqual({ text: "Lista\n  - pão\n  - ", cursor: 18 });
  });

  it("continues an item in the middle of the text when the break is at its end", () => {
    expect(enter("- pão\nfim", 5)).toEqual({ text: "- pão\n- \nfim", cursor: 8 });
  });

  it("ends the list on an empty item", () => {
    expect(enter("- pão\n- ")).toEqual({ text: "- pão\n", cursor: 6 });
    expect(enter("1. pão\n2. ")).toEqual({ text: "1. pão\n", cursor: 7 });
  });

  it("leaves other breaks as typed", () => {
    expect(enter("texto")).toBeNull();
    expect(enter("- pão", 3)).toBeNull();
    expect(continueList("- pão", "- pão!")).toBeNull();
    expect(continueList("- pão", "- pã")).toBeNull();
  });
});
