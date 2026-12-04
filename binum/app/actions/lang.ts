"use server";
import { cookies } from "next/headers";
import { isLocale } from "@/lib/i18n/config";

export async function setLanguage(lang: string) {
  if (!isLocale(lang)) return;
  (await cookies()).set("lang", lang, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
}
