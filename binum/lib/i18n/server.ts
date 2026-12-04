import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { DEFAULT_LOCALE, isLocale, type Locale } from "./config";
import { makeT } from "./translate";

export const getLocale = cache(async (): Promise<Locale> => {
  const v = (await cookies()).get("lang")?.value;
  return isLocale(v) ? v : DEFAULT_LOCALE;
});

export async function getT() {
  return makeT(await getLocale());
}
