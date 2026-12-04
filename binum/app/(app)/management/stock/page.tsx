import Link from "next/link";
import { requireManagement } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getCatalog } from "@/lib/data";
import { TypeImage } from "@/components/TypeImage";
import { Empty, PageHeader } from "@/components/ui";

type Row = { equipment_type_id: string; site_id: string; site_name: string; site_code: string; available_qty: number; unavailable_qty: number; in_transit_to_site_qty: number; on_site_qty: number };

export default async function CompanyStockPage({ searchParams }: { searchParams: Promise<{ cat?: string; q?: string }> }) {
  await requireManagement();
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data }, { categories, types }] = await Promise.all([
    supabase.from("v_type_site_stock").select("*"),
    getCatalog(supabase),
  ]);
  const rows = (data ?? []) as Row[];
  const list = types
    .filter((t) => (!sp.cat || t.category_id === sp.cat) && (!sp.q || t.name.includes(sp.q)))
    .map((t) => {
      const r = rows.filter((x) => x.equipment_type_id === t.id);
      const sum = (k: keyof Row) => r.reduce((a, x) => a + Number(x[k]), 0);
      return { t, sites: r.sort((a, b) => b.on_site_qty - a.on_site_qty), onSite: sum("on_site_qty"), available: sum("available_qty"), unavailable: sum("unavailable_qty"), transit: sum("in_transit_to_site_qty") };
    })
    .filter((x) => x.onSite + x.transit > 0);
  return (
    <>
      <PageHeader title="מלאי כולל בכל האתרים" subtitle="ציוד בהעברה מוצג בעמודה נפרדת. הוא לא נספר באתר המקור ולא באתר היעד, כך שאין ספירה כפולה." />
      <form className="card p-3 mb-3 flex flex-wrap gap-2 items-end" action="/management/stock">
        <div className="flex-1 min-w-40"><label className="label">חיפוש</label><input className="input" name="q" defaultValue={sp.q ?? ""} /></div>
        <div><label className="label">קטגוריה</label><select className="input" name="cat" defaultValue={sp.cat ?? ""}><option value="">הכל</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <button className="btn-secondary">סינון</button>
      </form>
      {!list.length && <Empty>אין מלאי רשום.</Empty>}
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>סוג ציוד</th><th>סה״כ באתרים</th><th>זמין</th><th>מושבת / לא זמין</th><th>בהעברה</th><th>פירוט לפי אתר</th></tr></thead>
          <tbody>
            {list.map(({ t, sites, onSite, available, unavailable, transit }) => (
              <tr key={t.id}>
                <td><div className="flex items-center gap-2"><TypeImage url={t.imageUrl} sourceUrl={t.image_source_url} alt={t.name} size={44} illustration={false} /><span className="font-semibold">{t.name}</span></div></td>
                <td className="text-lg font-bold">{onSite}</td>
                <td className="text-emerald-700 font-semibold">{available}</td>
                <td className={unavailable ? "text-red-700 font-semibold" : "text-slate-400"}>{unavailable}</td>
                <td className={transit ? "text-sky-700 font-semibold" : "text-slate-400"}>{transit}</td>
                <td>
                  <details>
                    <summary className="cursor-pointer text-brand-600 text-sm">{sites.length} אתרים</summary>
                    <table className="table mt-1">
                      <thead><tr><th>אתר</th><th>באתר</th><th>זמין</th><th>לא זמין</th><th>בדרך לאתר</th></tr></thead>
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
