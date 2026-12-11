"use client";
import type { Locale } from "@feito/core/types";
import { languages, translate } from "../client/locale";
import { useT } from "./language";
import { SelectMenu } from "./select-menu";

const options = languages.map((language) => ({ value: language.value, label: language.label, lang: language.value }));

/** Com `fill`, o campo ocupa a largura toda e a lista abre logo abaixo dele, com a mesma largura. */
export function LanguagePicker({ id, value, onChange, onReselect, fill = false, locales, interfaceLocale }: {
  id: string; value: Locale; onChange: (locale: Locale) => Promise<void>; onReselect?: () => void; fill?: boolean;
  locales?: readonly Locale[]; interfaceLocale?: Locale;
}) {
  const t = useT();
  return <SelectMenu id={id}
    label={interfaceLocale ? translate("Idioma", [], interfaceLocale) : t("Idioma")}
    closeLabel={interfaceLocale ? translate("Fechar (Esc)", [], interfaceLocale) : undefined}
    value={value} options={locales ? options.filter((option) => locales.includes(option.value)) : options}
    onChange={onChange} onReselect={onReselect} fill={fill} />;
}
