import Link from "next/link";
import { requireManagement } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getCatalog } from "@/lib/data";
import { TypeImage } from "@/components/TypeImage";
import { Empty, PageHeader } from "@/components/ui";
import { getT } from "@/lib/i18n/server";

type Row = { equipment_type_id: string; site_id: string; site_name: string; site_code: string; available_qty: number; unavailable_qty: number; in_transit_to_site_qty: number; on_site_qty: number };

export default async function CompanyStockPage({ searchParams }: { searchParams: Promise<{ cat?: string; q?: string }> }) {
  const t = await getT();
  await requireManagement();
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data }, { categories, types }] = await Promise.all([
    supabase.from("v_type_site_stock").select("*"),
    getCatalog(supabase),
  ]);
  const rows = (data ?? []) as Row[];
  const list = types
    .filter((ty) => (!sp.cat || ty.category_id === sp.cat) && (!sp.q || (ty.name.includes(sp.q) || ty.label.toLowerCase().includes(sp.q.toLowerCase()))))
    .map((ty) => {
      const r = rows.filter((x) => x.equipment_type_id === ty.id);
      const sum = (k: keyof Row) => r.reduce((a, x) => a + Number(x[k]), 0);
      return { t: ty, sites: r.sort((a, b) => b.on_site_qty - a.on_site_qty), onSite: sum("on_site_qty"), available: sum("available_qty"), unavailable: sum("unavailable_qty"), transit: sum("in_transit_to_site_qty") };
    })
    .filter((x) => x.onSite + x.transit > 0);
  return (
    <>
      <PageHeader title={t("מלאי כולל בכל האתרים")} subtitle={t("ציוד בהעברה מוצג בעמודה נפרדת. הוא לא נספר באתר המקור ולא באתר היעד, כך שאין ספירה כפולה.")} />
      <form className="card p-3 mb-3 flex flex-wrap gap-2 items-end" action="/management/stock">
        <div className="flex-1 min-w-40"><label className="label">{t("חיפוש")}</label><input className="input" name="q" defaultValue={sp.q ?? ""} /></div>
        <div><label className="label">{t("קטגוריה")}</label><select className="input" name="cat" defaultValue={sp.cat ?? ""}><option value="">{t("הכל")}</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div>
        <button className="btn-secondary">{t("סינון")}</button>
      </form>
      {!list.length && <Empty>{t("אין מלאי רשום.")}</Empty>}
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>{t("סוג ציוד")}</th><th>{t("סה״כ באתרים")}</th><th>{t("זמין")}</th><th>{t("מושבת / לא זמין")}</th><th>{t("בהעברה")}</th><th>{t("פירוט לפי אתר")}</th></tr></thead>
          <tbody>
            {list.map(({ t: ty, sites, onSite, available, unavailable, transit }) => (
              <tr key={ty.id}>
                <td><div className="flex items-center gap-2"><TypeImage url={ty.imageUrl} sourceUrl={ty.image_source_url} alt={ty.label} size={44} illustration={false} /><span className="font-semibold">{ty.label}</span></div></td>
                <td className="text-lg font-bold">{onSite}</td>
                <td className="text-emerald-700 font-semibold">{available}</td>
                <td className={unavailable ? "text-red-700 font-semibold" : "text-slate-400"}>{unavailable}</td>
                <td className={transit ? "text-sky-700 font-semibold" : "text-slate-400"}>{transit}</td>
                <td>
                  <details>
                    <summary className="cursor-pointer text-brand-600 text-sm">{sites.length} {t("אתרים")}</summary>
                    <table className="table mt-1">
                      <thead><tr><th>{t("אתר")}</th><th>{t("באתר")}</th><th>{t("זמין")}</th><th>{t("לא זמין")}</th><th>{t("בדרך לאתר")}</th></tr></thead>
                      <tbody>{sites.map((s) => (
                        <tr key={s.site_id}><td><Link className="link" href={`/sites/${s.site_id}`}>{s.site_name}</Link></td><td>{s.on_site_qty}</td><td>{s.available_qty}</td><td>{s.unavailable_qty}</td><td>{s.in_transit_to_site_qty}</td></tr>
                      ))}</tbody>
                    </table>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
