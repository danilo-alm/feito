import { FlatList, StyleSheet, View } from "react-native";
import { Text } from "./text";
import { fonts, useColors } from "./theme";
import sections from "../licenses.generated.json";

/**
 * Licenças de terceiros, como o `licenses` do web e do desktop: o que vai no app, gerado por
 * `scripts/licenses.mjs`. Cada texto aparece uma vez, com os pacotes a que se aplica, numa lista
 * que só desenha o que está na tela.
 */
export function Licenses() {
  const colors = useColors();
  return (
    <FlatList data={sections} keyExtractor={(item) => item.names[0]!} contentInsetAdjustmentBehavior="automatic" showsVerticalScrollIndicator={false}
      style={{ backgroundColor: colors.bg }} contentContainerStyle={styles.list} initialNumToRender={4} windowSize={5}
      ListHeaderComponent={(
        <Text style={[styles.intro, { color: colors.text2 }]}>
          {"Feito includes the software and fonts below, under their own licenses. Their source code, unmodified, is available at https://www.npmjs.com by name and version."}
        </Text>
      )}
      renderItem={({ item }) => (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Text style={[styles.names, { color: colors.text }]}>{item.names.join("\n")}</Text>
          <View style={[styles.rule, { backgroundColor: colors.line }]} />
          <Text style={[styles.text, { color: colors.text2 }]} selectable>{item.text}</Text>
        </View>
      )} />
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, paddingBottom: 48, gap: 12 },
  intro: { fontFamily: fonts.text, fontSize: 13, lineHeight: 18, paddingHorizontal: 4, paddingBottom: 4 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  names: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18 },
  rule: { height: StyleSheet.hairlineWidth },
  text: { fontFamily: "Menlo", fontSize: 11, lineHeight: 15 },
});
