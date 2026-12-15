import { forwardRef, type ComponentRef } from "react";
import {
  StyleSheet, Text as NativeText, TextInput as NativeTextInput,
  type StyleProp, type TextInputProps, type TextProps, type TextStyle,
} from "react-native";
import { useAmbience } from "../data/ambience";
import { fonts } from "./theme";

/**
 * The app's `Text` and `TextInput`: React Native's own, except that with the OpenDyslexic font every family
 * of the app becomes OpenDyslexic, as `--font-inter` does on the web. Its regular face stands in for the
 * regular and medium weights, its bold for the heavier ones and the titles.
 */
const DYSLEXIC: Record<string, string> = {
  [fonts.text]: fonts.dyslexic,
  [fonts.medium]: fonts.dyslexic,
  [fonts.greeting]: fonts.dyslexic,
  [fonts.semibold]: fonts.dyslexicBold,
  [fonts.bold]: fonts.dyslexicBold,
  [fonts.title]: fonts.dyslexicBold,
};

/** The family OpenDyslexic gives `family`, for the places that take a family name rather than a style. */
export function useFontFamily(family: string) {
  return useAmbience().titleFont === "dyslexic" ? DYSLEXIC[family] ?? family : family;
}

function useStyle(style: StyleProp<TextStyle>): StyleProp<TextStyle> {
  const dyslexic = useAmbience().titleFont === "dyslexic";
  if (!dyslexic || !style) return style;
  const family = StyleSheet.flatten(style)?.fontFamily;
  const replaced = family && DYSLEXIC[family];
  // The tighter tracking of the titles was drawn for Literata and Inter, as `.title` on the web.
  return replaced ? [style, { fontFamily: replaced, letterSpacing: 0 }] : style;
}

export const Text = forwardRef<ComponentRef<typeof NativeText>, TextProps>(function Text({ style, ...props }, ref) {
  return <NativeText ref={ref} {...props} style={useStyle(style)} />;
});

export const TextInput = forwardRef<ComponentRef<typeof NativeTextInput>, TextInputProps>(function TextInput({ style, ...props }, ref) {
  return <NativeTextInput ref={ref} {...props} style={useStyle(style)} />;
});
