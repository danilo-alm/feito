import { useState } from "react";
import { continueList } from "@feito/ui/client/markdown-lists";

/**
 * Props for a multiline field with Markdown in it: a line break at the end of a list item starts the next item,
 * and one on an empty item ends the list. The cursor is placed once after each continuation, then let go.
 */
export function useListContinuation(value: string, onChange: (text: string) => void) {
  const [selection, setSelection] = useState<{ start: number; end: number } | undefined>();
  return {
    selection,
    onSelectionChange: () => {
      if (selection) setSelection(undefined);
    },
    onChangeText: (text: string) => {
      const continued = continueList(value, text);
      if (!continued) { onChange(text); return; }
      onChange(continued.text);
      setSelection({ start: continued.cursor, end: continued.cursor });
    },
  };
}
