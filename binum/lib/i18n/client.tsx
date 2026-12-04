"use client";
import { createContext, useContext, useMemo } from "react";
import type { Locale } from "./config";
import { localName, makeT, type TFn } from "./translate";

const Ctx = createContext<Locale>("he");

export function I18nProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <Ctx.Provider value={locale}>{children}</Ctx.Provider>;
}
export function useLocale() {
  return useContext(Ctx);
}
export function useT(): TFn {
  const l = useContext(Ctx);
  return useMemo(() => makeT(l), [l]);
}
export function useLocalName() {
  const l = useContext(Ctx);
  return (row: Parameters<typeof localName>[1]) => localName(l, row);
}
/** Translate a static string inside a server component tree. */
export function T({ children, vars }: { children: string; vars?: Record<string, string | number> }) {
  return <>{useT()(children, vars)}</>;
}
