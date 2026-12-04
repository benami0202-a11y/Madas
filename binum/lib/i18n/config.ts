export type Locale = "he" | "en" | "ar" | "ru";
export const LOCALES: Record<Locale, { label: string; dir: "rtl" | "ltr"; flag: string }> = {
  he: { label: "עברית", dir: "rtl", flag: "HE" },
  en: { label: "English", dir: "ltr", flag: "EN" },
  ar: { label: "العربية", dir: "rtl", flag: "AR" },
  ru: { label: "Русский", dir: "ltr", flag: "RU" },
};
export const DEFAULT_LOCALE: Locale = "he";
export const isLocale = (v: unknown): v is Locale => typeof v === "string" && v in LOCALES;
