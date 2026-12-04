"use client";
/* eslint-disable @next/next/no-img-element */
import { useT } from "@/lib/i18n/client";

export function TypeImage({ url, sourceUrl, alt, size = 72, illustration = true }: { url?: string; sourceUrl?: string | null; alt: string; size?: number; illustration?: boolean }) {
  const t = useT();
  const box = { width: size, height: size };
  const img = url ? (
    <img src={url} alt={alt} style={box} className="object-contain rounded-xl bg-white border border-slate-200 p-1" loading="lazy" />
  ) : (
    <div style={box} className="flex items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-[11px] text-slate-500 text-center leading-tight p-1">
      {t("תמונה חסרה")}
    </div>
  );
  return (
    <figure className="shrink-0 flex flex-col items-center">
      {url && sourceUrl ? (
        <a href={sourceUrl} target="_blank" rel="noopener noreferrer" title={t("פתיחת מקור התמונה")}>{img}</a>
      ) : img}
      {url && illustration && <figcaption className="text-[10px] text-slate-400 mt-0.5">{t("תמונת המחשה")}</figcaption>}
    </figure>
  );
}
