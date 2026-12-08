"use client";
import type { Locale } from "@feito/core/types";
import { languages } from "../client/locale";
import { useT } from "./language";
import { SelectMenu } from "./select-menu";

const options = languages.map((language) => ({ value: language.value, label: language.label, lang: language.value }));

/** Com `fill`, o campo ocupa a largura toda e a lista abre logo abaixo dele, com a mesma largura. */
export function LanguagePicker({ id, value, onChange, onReselect, fill = false }: {
  id: string; value: Locale; onChange: (locale: Locale) => Promise<void>; onReselect?: () => void; fill?: boolean;
}) {
  const t = useT();
  return <SelectMenu id={id} label={t("Idioma")} value={value} options={options} onChange={onChange} onReselect={onReselect} fill={fill} />;
}
