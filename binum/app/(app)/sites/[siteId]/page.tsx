import Link from "next/link";
import { requireSite } from "@/lib/auth";
import { getCatalog, getSiteStock } from "@/lib/data";
import { Badge, Empty, Flash, PageHeader, StatusBadge } from "@/components/ui";
import { TypeImage } from "@/components/TypeImage";
import { CONDITION, INSPECTION_STATUS, OWNERSHIP, TRACKING } from "@/lib/format";

type SP = { q?: string; cat?: string; filter?: string; error?: string; ok?: string };

export default async function SitePage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<SP> }) {
  const { siteId } = await params;
  const sp = await searchParams;
  const { site, perms, supabase } = await requireSite(siteId);
  const [{ categories, types }, stock, { data: incoming }] = await Promise.all([
    getCatalog(supabase, { siteId }),
    getSiteStock(supabase, siteId),
    supabase.from("transfers").select("id").eq("to_site_id", siteId).in("status", ["shipped", "in_transit"]),
  ]);

  const q = (sp.q ?? "").trim();
  const rows = types
    .map((t) => {
      const units = stock.units.filter((u) => u.equipment_type_id === t.id);
      const qty = t.tracking === "individual" ? units.length
        : stock.balances.filter((b) => b.equipment_type_id === t.id).reduce((s, b) => s + b.quantity, 0);
      const unavailable = units.filter((u) => !u.available).length;
      const attention = units.filter((u) => ["overdue", "failed", "requires_inspection"].includes(u.inspection_status)).length;
      return { t, units, qty, unavailable, attention };
    })
    .filter((r) => (!q || r.t.name.includes(q)) && (!sp.cat || r.t.category_id === sp.cat))
    .filter((r) => sp.filter === "all" ? true : sp.filter === "unavailable" ? r.unavailable > 0 : sp.filter === "attention" ? r.attention > 0 : r.qty > 0 || r.t.status === "pending");

  const base = `/sites/${siteId}`;
  const qs = (o: Partial<SP>) => {
    const p = new URLSearchParams();
    const m = { q: sp.q, cat: sp.cat, filter: sp.filter, ...o };
    Object.entries(m).forEach(([k, v]) => v && p.set(k, v));
    return `${base}?${p}`;
  };
  const totalUnits = stock.units.length;
  const totalQty = stock.balances.reduce((s, b) => s + b.quantity, 0);

  return (
    <>
      <PageHeader title={site.name} subtitle={<>{site.code}{site.is_demo && <> · <Badge tone="orange">אתר דוגמה פיקטיבי</Badge></>}</>} />
      <Flash sp={sp} />
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 mb-5">
        {perms.canEdit && <Link href={`${base}/count`} className="btn-primary">📋 ספירה</Link>}
        {perms.canEdit && <Link href={`${base}/receive`} className="btn-secondary">➕ קליטת ציוד</Link>}
        <Link href={`${base}/inspections`} className="btn-secondary">✅ בדיקות</Link>
        <Link href={`${base}/faults`} className="btn-secondary">🔧 תקלות</Link>
        <Link href={`${base}/transfers`} className="btn-secondary">🚚 העברות{incoming?.length ? ` (${incoming.length})` : ""}</Link>
        <Link href={`/reports?site=${siteId}`} className="btn-secondary">📄 דוחות</Link>
      </div>

      <div className="card p-3 mb-3">
        <form className="flex flex-wrap gap-2 items-end" action={base}>
          <div className="flex-1 min-w-40"><label className="label">חיפוש</label><input className="input" name="q" defaultValue={q} placeholder="שם ציוד" /></div>
          <div className="min-w-40"><label className="label">קטגוריה</label>
            <select className="input" name="cat" defaultValue={sp.cat ?? ""}>
              <option value="">הכל</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <input type="hidden" name="filter" value={sp.filter ?? ""} />
          <button className="btn-secondary">סינון</button>
        </form>
        <div className="flex flex-wrap gap-2 mt-3 text-sm">
          {[["", "קיים באתר"], ["unavailable", "לא זמין"], ["attention", "דורש טיפול בבדיקה"], ["all", "כל הקטלוג"]].map(([v, l]) => (
            <Link key={v} href={qs({ filter: v || undefined })} className={`rounded-full px-3 py-1.5 border ${(sp.filter ?? "") === v ? "bg-brand-600 text-white border-brand-600" : "bg-white border-slate-300"}`}>{l}</Link>
          ))}
        </div>
      </div>

      <div className="text-sm text-slate-600 mb-2">{totalUnits} יחידות במעקב פרטני · {totalQty} פריטים במעקב כמותי</div>
      {!rows.length && <Empty>אין ציוד שתואם לסינון.</Empty>}
      <ul className="space-y-2">
        {rows.map(({ t, units, qty, unavailable }) => (
          <li key={t.id} className="card p-3">
            <div className="flex gap-3 items-center">
              <TypeImage url={t.imageUrl} sourceUrl={t.image_source_url} alt={t.name} illustration={t.image_is_illustration} />
              <div className="flex-1 min-w-0">
                <div className="font-semibold">{t.name} {t.status === "pending" && <Badge tone="orange">ממתין לאישור קטלוג</Badge>}</div>
                <div className="text-xs text-slate-500">{TRACKING[t.tracking]}</div>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {unavailable > 0 && <Badge tone="red">{unavailable} לא זמינים</Badge>}
                </div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold">{qty}</div>
                <div className="text-xs text-slate-500">{t.unit_label}</div>
              </div>
            </div>
            {units.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-sm text-brand-600">יחידות ({units.length})</summary>
                <div className="overflow-x-auto mt-2">
                  <table className="table">
                    <thead><tr><th>מזהה</th><th>מיקום</th><th>בעלות</th><th>מצב</th><th>בדיקה</th><th>בדיקה הבאה</th></tr></thead>
                    <tbody>
                      {units.map((u) => (
                        <tr key={u.id}>
                          <td><Link className="link font-mono" href={`/units/${u.id}`}>{u.code}</Link></td>
                          <td>{u.location || "—"}</td>
                          <td>{OWNERSHIP[u.ownership]}</td>
                          <td><StatusBadge map={CONDITION} value={u.condition} /></td>
                          <td><StatusBadge map={INSPECTION_STATUS} value={u.inspection_status} /></td>
                          <td>{u.next_due ? u.next_due.split("-").reverse().join("/") : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
