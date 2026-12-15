import type { Nodes, PhrasingContent, Root, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { memo, useMemo, type ReactNode } from "react";
import { Linking, StyleSheet, View, type TextStyle } from "react-native";
import { Text } from "./text";
import { fonts, useColors, type Colors } from "./theme";

const parse = (source: string): Root => fromMarkdown(source, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });

/** Only web links open; anything else stays plain text, as `defaultUrlTransform` does on the web. */
const safeUrl = (url: string) => /^(https?:|mailto:)/i.test(url) ? url : null;

function inline(nodes: PhrasingContent[], colors: Colors, key = ""): ReactNode[] {
  return nodes.map((node, index) => {
    const id = `${key}${index}`;
    switch (node.type) {
      case "text": return node.value;
      case "strong": return <Text key={id} style={{ fontFamily: fonts.semibold }}>{inline(node.children, colors, id)}</Text>;
      case "emphasis": return <Text key={id} style={{ fontStyle: "italic" }}>{inline(node.children, colors, id)}</Text>;
      case "delete": return <Text key={id} style={{ textDecorationLine: "line-through" }}>{inline(node.children, colors, id)}</Text>;
      case "inlineCode": return <Text key={id} style={[styles.code, { backgroundColor: colors.surfaceSunken }]}>{node.value}</Text>;
      case "break": return "\n";
      case "link": {
        const url = safeUrl(node.url);
        return (
          <Text key={id} style={url ? { color: colors.accentText, textDecorationLine: "underline" } : undefined}
            onPress={url ? () => void Linking.openURL(url) : undefined} accessibilityRole={url ? "link" : undefined}>
            {inline(node.children, colors, id)}
          </Text>
        );
      }
      case "image": return node.alt ?? "";
      default: return "value" in node && typeof node.value === "string" ? node.value : null;
    }
  });
}

function block(node: RootContent, colors: Colors, key: string, base: TextStyle): ReactNode {
  switch (node.type) {
    case "paragraph": return <Text key={key} style={base}>{inline(node.children, colors, key)}</Text>;
    case "heading":
      return <Text key={key} accessibilityRole="header"
        style={[base, { fontFamily: fonts.bold, fontSize: node.depth <= 2 ? 18 : 16, lineHeight: node.depth <= 2 ? 24 : 22 }]}>
        {inline(node.children, colors, key)}
      </Text>;
    case "list":
      return (
        <View key={key} style={styles.list}>
          {node.children.map((item, index) => (
            <View key={index} style={styles.item}>
              <Text style={[base, styles.marker, { color: colors.text2 }]}>
                {item.checked === true ? "☑" : item.checked === false ? "☐" : node.ordered ? `${(node.start ?? 1) + index}.` : "•"}
              </Text>
              <View style={styles.itemBody}>{item.children.map((child, at) => block(child, colors, `${key}.${index}.${at}`, base))}</View>
            </View>
          ))}
        </View>
      );
    case "blockquote":
      return (
        <View key={key} style={[styles.quote, { borderLeftColor: colors.lineStrong }]}>
          {node.children.map((child, index) => block(child, colors, `${key}.${index}`, { ...base, color: colors.text2 }))}
        </View>
      );
    case "code":
      return <Text key={key} style={[styles.code, styles.codeBlock, { backgroundColor: colors.surfaceSunken, color: colors.text }]}>{node.value}</Text>;
    case "thematicBreak": return <View key={key} style={[styles.rule, { backgroundColor: colors.line }]} />;
    case "table":
      return (
        <View key={key} style={[styles.table, { borderColor: colors.line }]}>
          {node.children.map((row, index) => (
            <View key={index} style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }]}>
              {row.children.map((cell, at) => (
                <Text key={at} style={[base, styles.cell, index === 0 && { fontFamily: fonts.semibold }]}>{inline(cell.children, colors)}</Text>
              ))}
            </View>
          ))}
        </View>
      );
    case "html": return <Text key={key} style={base}>{node.value}</Text>;
    default: return null;
  }
}

/** A task description written in Markdown, drawn with native text. HTML in it is shown as text, never run. */
export const Markdown = memo(function Markdown({ children }: { children: string }) {
  const colors = useColors();
  const root = useMemo(() => parse(children), [children]);
  const base: TextStyle = { fontFamily: fonts.text, fontSize: 15, lineHeight: 22, color: colors.text };
  return <View style={styles.document}>{root.children.map((node, index) => block(node, colors, String(index), base))}</View>;
});

function plain(node: Nodes): string {
  if ("value" in node && typeof node.value === "string") return node.value;
  if ("children" in node) return (node.children as Nodes[]).map(plain).join("");
  return "";
}

/** The one-line summary of a row: bold, italics, strikethrough and code, as `TaskDescriptionExcerpt`. */
export const MarkdownExcerpt = memo(function MarkdownExcerpt({ children, style }: { children: string; style: TextStyle }) {
  const colors = useColors();
  const content = useMemo(() => {
    const root = parse(children);
    return root.children.flatMap((node, index) => {
      if (node.type === "paragraph" || node.type === "heading") return inline(node.children, colors, `${index}.`);
      if (node.type === "list") return node.children.map(plain);
      return plain(node);
    });
  }, [children, colors]);
  return <Text style={style} numberOfLines={1}>{content}</Text>;
});

const styles = StyleSheet.create({
  document: { gap: 8 },
  list: { gap: 4 },
  item: { flexDirection: "row", gap: 8 },
  marker: { minWidth: 14 },
  itemBody: { flex: 1, gap: 4 },
  quote: { borderLeftWidth: 3, paddingLeft: 10, gap: 6 },
  code: { fontFamily: "Menlo", fontSize: 13 },
  codeBlock: { padding: 10, borderRadius: 8, overflow: "hidden" },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: 4 },
  table: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, overflow: "hidden" },
  row: { flexDirection: "row" },
  cell: { flex: 1, padding: 6, fontSize: 13, lineHeight: 18 },
});
