import Link from "next/link";
import type { Tone } from "@/lib/format";
import { T } from "@/lib/i18n/client";
export { StatusBadge } from "./StatusBadge";
export { Flash } from "./Flash";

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

/** Status chip: always text + colour (never colour alone). Pass already-translated text. */
export function Badge({ tone = "gray", children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset whitespace-nowrap ${TONES[tone]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${DOTS[tone]}`} aria-hidden />
      {children}
    </span>
  );
}

export function PageHeader({ title, subtitle, back, actions, icon }: { title: string; subtitle?: React.ReactNode; back?: string; actions?: React.ReactNode; icon?: string }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="flex items-center gap-3">
        {icon && <div aria-hidden className="hidden sm:flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-800 text-2xl shadow-lg shadow-brand-600/30">{icon}</div>}
        <div>
          {back && <Link href={back} className="text-sm text-brand-600 link"><span className="rtl:hidden">←</span><span className="ltr:hidden">→</span> <T>חזרה</T></Link>}
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">{title}</h1>
          {subtitle && <div className="text-sm text-slate-600 mt-0.5">{subtitle}</div>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-6 text-center text-slate-500">{children}</div>;
}

export function Stat({ label, value, href, tone, icon }: { label: string; value: React.ReactNode; href?: string; tone?: Tone; icon?: string }) {
  const color = tone === "red" ? "text-red-700" : tone === "yellow" ? "text-amber-700" : tone === "green" ? "text-emerald-700" : "text-slate-900";
  const bar = tone === "red" ? "bg-red-500" : tone === "yellow" ? "bg-amber-400" : tone === "green" ? "bg-emerald-500" : "bg-brand-500";
  const inner = (
    <div className={`card relative overflow-hidden p-4 h-full ${href ? "hover:-translate-y-0.5 hover:shadow-lg transition" : ""}`}>
      <span className={`absolute inset-y-0 start-0 w-1 ${bar}`} aria-hidden />
      <div className="flex items-center justify-between gap-2 text-sm text-slate-600"><span>{label}</span>{icon && <span aria-hidden className="text-lg">{icon}</span>}</div>
      <div className={`text-3xl font-bold mt-1 tabular-nums ${color}`}>{value}</div>
    </div>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

/** A count that opens the list it was computed from. */
export function NumLink({ n, href }: { n: number | string | null | undefined; href: string }) {
  const v = Number(n ?? 0);
  if (!v) return <span className="text-slate-400 tabular-nums">0</span>;
  return <Link href={href} className="font-semibold link tabular-nums">{v}</Link>;
}
