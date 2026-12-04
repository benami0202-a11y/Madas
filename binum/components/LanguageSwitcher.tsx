"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { setLanguage } from "@/app/actions/lang";
import { LOCALES, type Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/client";

export function LanguageSwitcher({ tone = "dark" }: { tone?: "dark" | "light" }) {
  const current = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label className="relative inline-flex items-center">
      <span className="sr-only">Language / שפה</span>
      <span aria-hidden className="pointer-events-none absolute start-2 text-sm">🌐</span>
      <select
        value={current}
        disabled={pending}
        onChange={(e) => start(async () => { await setLanguage(e.target.value); router.refresh(); })}
        className={`appearance-none rounded-lg ps-7 pe-2 py-1.5 text-sm font-medium cursor-pointer ${tone === "dark" ? "bg-white/10 text-white hover:bg-white/20 [&>option]:text-slate-900" : "bg-white border border-slate-300 text-slate-700"}`}
      >
        {(Object.keys(LOCALES) as Locale[]).map((l) => <option key={l} value={l}>{LOCALES[l].label}</option>)}
      </select>
    </label>
  );
}
