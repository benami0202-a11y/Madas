import type { Locale } from "./config";
import { MESSAGES } from "./messages";

export type Vars = Record<string, string | number | null | undefined>;
export type TFn = (key: string, vars?: Vars) => string;

/**
 * Source strings are Hebrew; they are also the keys. Missing translations fall back to Hebrew,
 * so nothing ever renders empty.
 */
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Database messages carry values in place of "%" (e.g. a unit code); match them as patterns. */
const PATTERNS: Partial<Record<Locale, { re: RegExp; to: string }[]>> = {};
function patterns(locale: Locale) {
  if (!PATTERNS[locale]) {
    PATTERNS[locale] = Object.entries(MESSAGES[locale as "en"] ?? {})
      .filter(([k]) => k.includes("%"))
      .map(([k, v]) => ({ re: new RegExp("^" + k.split("%").map(esc).join("(.+?)") + "$"), to: v }));
  }
  return PATTERNS[locale]!;
}

export function makeT(locale: Locale): TFn {
  const dict = locale === "he" ? undefined : MESSAGES[locale];
  return (key, vars) => {
    let s = (dict && dict[key]) || "";
    if (!s && dict && key) {
      for (const p of patterns(locale)) {
        const m = key.match(p.re);
        if (m) { let i = 1; s = p.to.replace(/%/g, () => m[i++] ?? ""); break; }
      }
    }
    if (!s) s = key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v ?? ""));
    return s;
  };
}

/** Localised name of a catalog type / category (name_i18n jsonb), falling back to Hebrew. */
export function localName(locale: Locale, row: { name: string; name_i18n?: Record<string, string> | null } | null | undefined): string {
  if (!row) return "";
  return (locale !== "he" && row.name_i18n?.[locale]) || row.name;
}
