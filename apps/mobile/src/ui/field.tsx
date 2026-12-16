import { SymbolView, type SFSymbol } from "expo-symbols";
import { useState, type ComponentRef, type Ref } from "react";
import { Pressable, StyleSheet, View, type TextInputProps } from "react-native";
import { TextInput } from "./text";
import { useT } from "./i18n";
import { fonts, useColors, SIZES } from "./theme";

/**
 * The one framed text field of the app: a 40-point capsule on the surface, a line border that turns to
 * the accent with a soft ring while it has focus, an optional icon before the text and a clear button
 * while there is text to clear.
 */
export function Field({ ref, icon, clearable = true, style, onFocus, onBlur, onChangeText, value, editable = true, ...props }:
  Omit<TextInputProps, "ref"> & { ref?: Ref<ComponentRef<typeof TextInput>>; icon?: SFSymbol; clearable?: boolean }) {
  const t = useT();
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  const showClear = clearable && editable && focused && !!value;
  return (
    <View style={[styles.ring, { borderColor: focused ? colors.accentSoft : "transparent" }, style]}>
      <View style={[styles.field, { backgroundColor: colors.surface, borderColor: focused ? colors.accent : colors.lineStrong },
        !editable && { opacity: 0.6 }, icon ? styles.withIcon : null, showClear ? styles.withClear : null]}>
        {icon && <SymbolView name={icon} size={16} tintColor={colors.text2} />}
        <TextInput ref={ref} {...props} value={value} editable={editable} onChangeText={onChangeText}
          placeholderTextColor={colors.text3} selectionColor={colors.accent}
          onFocus={(event) => { setFocused(true); onFocus?.(event); }}
          onBlur={(event) => { setFocused(false); onBlur?.(event); }}
          style={[styles.input, { color: colors.text }, !value && styles.placeholder]} />
        {showClear && (
          <Pressable onPress={() => onChangeText?.("")} accessibilityRole="button" accessibilityLabel={t("Limpar")}
            hitSlop={6} style={styles.clear}>
            <SymbolView name="xmark.circle.fill" size={17} tintColor={colors.text3} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // The ring is 3 points outside the border, as `box-shadow: 0 0 0 3px` on the canvas.
  ring: { borderWidth: 3, borderRadius: 23, margin: -3 },
  field: { flexDirection: "row", alignItems: "center", gap: 10, height: SIZES.fieldHeight, borderWidth: 1, borderRadius: SIZES.fieldRadius, paddingHorizontal: 14 },
  withIcon: { paddingLeft: 12 },
  withClear: { paddingRight: 4 },
  input: { flex: 1, minWidth: 0, height: 38, padding: 0, fontFamily: fonts.text, fontSize: 15 },
  // iOS draws the placeholder lower than the typed text in this font; a line height centers the placeholder,
  // but pushes typed text down, so it only applies while the field is empty.
  placeholder: { lineHeight: 20 },
  clear: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
});
