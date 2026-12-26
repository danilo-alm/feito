import type { Locale } from "../types";

// Cada idioma aparece com o próprio nome, para ser reconhecível em qualquer interface.
export const languages: readonly { value: Locale; label: string }[] = [
  { value: "pt-BR", label: "Português (Brasil)" },
  { value: "pt-PT", label: "Português (Portugal)" },
  { value: "en", label: "English" },
  { value: "es", label: "Español" },
  { value: "fr", label: "Français" },
  { value: "it", label: "Italiano" },
  { value: "de", label: "Deutsch" },
  { value: "ja", label: "日本語" },
  { value: "pl", label: "Polski" },
  { value: "zh", label: "简体中文" },
];
