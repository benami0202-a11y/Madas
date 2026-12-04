import type { Locale } from "./config";
import { MESSAGES } from "./messages";

export type Vars = Record<string, string | number | null | undefined>;
export type TFn = (key: string, vars?: Vars) => string;

/**
 * Source strings are Hebrew; they are also the keys. Missing translations fall back to Hebrew,
 * so nothing ever renders empty.
 */
export function makeT(locale: Locale): TFn {
  const dict = locale === "he" ? undefined : MESSAGES[locale];
  return (key, vars) => {
    let s = (dict && dict[key]) || key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v ?? ""));
    return s;
  };
}

/** Localised name of a catalog type / category (name_i18n jsonb), falling back to Hebrew. */
export function localName(locale: Locale, row: { name: string; name_i18n?: Record<string, string> | null } | null | undefined): string {
  if (!row) return "";
  return (locale !== "he" && row.name_i18n?.[locale]) || row.name;
}
