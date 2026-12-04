import type { Filters } from "@/lib/metrics";
import { getT } from "@/lib/i18n/server";

export async function FilterBar({ action, f, sites, types, categories, extra, showCondition = true }: {
  action: string; f: Filters; sites: { id: string; name: string }[]; types: { id: string; name: string; label?: string }[];
  categories: { id: string; name: string; label?: string }[]; extra?: React.ReactNode; showCondition?: boolean;
}) {
  const t = await getT();
  const active = [f.site, f.cat, f.type, f.ownership, f.condition, f.from, f.to].filter(Boolean).length;
  return (
    <details className="card mb-4 group" open={active > 0}>
      <summary className="cursor-pointer list-none flex items-center gap-2 p-3 font-semibold text-brand-700">
        <span aria-hidden>🔍</span>{t("סינון")}{active > 0 && <span className="rounded-full bg-brand-600 text-white text-xs px-2 py-0.5">{active}</span>}
        <span aria-hidden className="ms-auto text-slate-400 transition group-open:rotate-180">▾</span>
      </summary>
    <form action={action} className="px-3 pb-3 grid gap-2 grid-cols-2 md:grid-cols-4 lg:grid-cols-8 items-end [&>div]:min-w-0">
      {extra}
      <div className="col-span-2"><label className="label">{t("אתר")}</label>
        <select className="input" name="site" defaultValue={f.site ?? ""}><option value="">{t("כל האתרים")}</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
      <div><label className="label">{t("קטגוריה")}</label>
        <select className="input" name="cat" defaultValue={f.cat ?? ""}><option value="">{t("הכל")}</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.label ?? c.name}</option>)}</select></div>
      <div><label className="label">{t("סוג ציוד")}</label>
        <select className="input" name="type" defaultValue={f.type ?? ""}><option value="">{t("הכל")}</option>{types.map((ty) => <option key={ty.id} value={ty.id}>{ty.label ?? ty.name}</option>)}</select></div>
      <div><label className="label">{t("בעלות")}</label>
        <select className="input" name="ownership" defaultValue={f.ownership ?? ""}><option value="">{t("הכל")}</option><option value="binum">{t("בינום")}</option><option value="contractor">{t("קבלן")}</option><option value="rental">{t("שכירות")}</option></select></div>
      {showCondition && <div><label className="label">{t("מצב")}</label>
        <select className="input" name="condition" defaultValue={f.condition ?? ""}><option value="">{t("הכל")}</option><option value="available">{t("זמין")}</option><option value="unavailable">{t("לא זמין")}</option></select></div>}
      <div><label className="label">{t("מתאריך")}</label><input className="input min-w-0 w-full" type="date" name="from" defaultValue={f.from ?? ""} /></div>
      <div><label className="label">{t("עד תאריך")}</label><input className="input min-w-0 w-full" type="date" name="to" defaultValue={f.to ?? ""} /></div>
      <button className="btn-primary col-span-2 md:col-span-1">{t("סינון")}</button>
    </form>
    </details>
  );
}
