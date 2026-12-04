"use client";
import type { Tone } from "@/lib/format";
import { useT } from "@/lib/i18n/client";

const TONES: Record<Tone, string> = {
  green: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  yellow: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-800 ring-red-200",
  gray: "bg-slate-100 text-slate-700 ring-slate-200",
  blue: "bg-sky-50 text-sky-800 ring-sky-200",
  orange: "bg-orange-50 text-orange-800 ring-orange-200",
};
const DOTS: Record<Tone, string> = {
  green: "bg-emerald-500", yellow: "bg-amber-500", red: "bg-red-500", gray: "bg-slate-400", blue: "bg-sky-500", orange: "bg-orange-500",
};

export function StatusBadge({ map, value }: { map: Record<string, { label: string; tone: Tone }>; value: string | null | undefined }) {
  const t = useT();
  const s = value ? map[value] : undefined;
  const tone = s?.tone ?? "gray";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset whitespace-nowrap ${TONES[tone]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${DOTS[tone]}`} aria-hidden />
      {s ? t(s.label) : value ?? "—"}
    </span>
  );
}
