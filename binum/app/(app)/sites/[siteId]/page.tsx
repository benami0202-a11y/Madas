import Link from "next/link";
import { requireSite } from "@/lib/auth";
import { getCatalog, getSiteStock } from "@/lib/data";
import { getT } from "@/lib/i18n/server";
import { Badge, Empty, Flash, PageHeader, Stat, StatusBadge } from "@/components/ui";
import { TypeImage } from "@/components/TypeImage";
import { CONDITION, INSPECTION_STATUS, OWNERSHIP, ROUTINE_STATUS, TRACKING, fmtDate } from "@/lib/format";

type SP = { q?: string; cat?: string; filter?: string; error?: string; ok?: string };

export default async function SitePage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<SP> }) {
  const { siteId } = await params;
  const sp = await searchParams;
  const { site, perms, supabase } = await requireSite(siteId);
  const t = await getT();
  const [{ categories, types }, stock, { data: incoming }, { data: lastCheck }] = await Promise.all([
    getCatalog(supabase, { siteId }),
    getSiteStock(supabase, siteId),
    supabase.from("transfers").select("id").eq("to_site_id", siteId).in("status", ["shipped", "in_transit"]),
    supabase.from("site_checks").select("check_date").eq("site_id", siteId).eq("status", "submitted").order("check_date", { ascending: false }).limit(1).maybeSingle(),
  ]);

  const q = (sp.q ?? "").trim();
  const rows = types
    .map((ty) => {
      const units = stock.units.filter((u) => u.equipment_type_id === ty.id);
      const qty = ty.tracking === "individual" ? units.length
        : stock.balances.filter((b) => b.equipment_type_id === ty.id).reduce((s, b) => s + b.quantity, 0);
      const unavailable = units.filter((u) => !u.available).length;
      const attention = units.filter((u) => ["overdue", "failed", "requires_inspection"].includes(u.inspection_status) || u.routine_status !== "checked").length;
      return { ty, units, qty, unavailable, attention };
    })
    .filter((r) => (!q || r.ty.label.toLowerCase().includes(q.toLowerCase()) || r.ty.name.includes(q)) && (!sp.cat || r.ty.category_id === sp.cat))
    .filter((r) => sp.filter === "all" ? true : sp.filter === "unavailable" ? r.unavailable > 0 : sp.filter === "attention" ? r.attention > 0 : r.qty > 0 || r.ty.status === "pending");

  const base = `/sites/${siteId}`;
  const qs = (o: Partial<SP>) => {
    const p = new URLSearchParams();
    const m = { q: sp.q, cat: sp.cat, filter: sp.filter, ...o };
    Object.entries(m).forEach(([k, v]) => v && p.set(k, v));
    return `${base}?${p}`;
  };
  const totalUnits = stock.units.length;
  const totalQty = stock.balances.reduce((s, b) => s + b.quantity, 0);
  const unavailable = stock.units.filter((u) => !u.available).length;
  const notChecked = stock.units.filter((u) => u.routine_status !== "checked").length;
  const overdue = stock.units.filter((u) => u.inspection_status === "overdue").length;

  const actions = [
    perms.canEdit && { href: `${base}/count`, label: t("ספירה"), icon: "📋", primary: true },
    (perms.canEdit || perms.canInspect) && { href: `${base}/checks`, label: t("בדיקה שוטפת"), icon: "🔎", primary: true },
    perms.canEdit && { href: `${base}/receive`, label: t("קליטת ציוד"), icon: "➕" },
    { href: `${base}/inspections`, label: t("בדיקות תקינות"), icon: "✅" },
    { href: `${base}/faults`, label: t("תקלות"), icon: "🔧" },
    { href: `${base}/transfers`, label: `${t("העברות")}${incoming?.length ? ` (${incoming.length})` : ""}`, icon: "🚚" },
    { href: `/reports?site=${siteId}`, label: t("דוחות"), icon: "📄" },
  ].filter(Boolean) as { href: string; label: string; icon: string; primary?: boolean }[];

  return (
    <>
      <PageHeader icon="🏗️" title={site.name} subtitle={<>{site.code}{site.is_demo && <> · <Badge tone="orange">{t("אתר דוגמה פיקטיבי")}</Badge></>}</>} />
      <Flash sp={sp} />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        <Stat label={t("יחידות במעקב פרטני")} value={totalUnits} icon="🛠️" />
        <Stat label={t("פריטים במעקב כמותי")} value={totalQty} icon="📦" />
        <Stat label={t("לא זמין לשימוש")} value={unavailable} tone={unavailable ? "red" : "green"} icon="⛔" href={qs({ filter: "unavailable" })} />
        <Stat label={t("לא נבדקו בבדיקה השוטפת")} value={notChecked} tone={notChecked ? "yellow" : "green"} icon="🔎" href={`${base}/checks`} />
      </div>
      <div className="text-sm text-slate-600 mb-3">
        {t("בדיקה שוטפת אחרונה")}: <b>{lastCheck ? fmtDate(lastCheck.check_date) : t("לא בוצעה")}</b>
        {overdue > 0 && <> · <Badge tone="red">{t("{n} בדיקות באיחור", { n: overdue })}</Badge></>}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 mb-5">
        {actions.map((a) => (
          <Link key={a.href} href={a.href} className={a.primary ? "btn-primary flex-col !gap-0.5 !py-2" : "btn-secondary flex-col !gap-0.5 !py-2"}>
            <span aria-hidden className="text-xl">{a.icon}</span><span className="text-sm">{a.label}</span>
          </Link>
        ))}
      </div>

      <div className="card p-3 mb-3">
        <form className="flex flex-wrap gap-2 items-end" action={base}>
          <div className="flex-1 min-w-40"><label className="label">{t("חיפוש")}</label><input className="input" name="q" defaultValue={q} placeholder={t("שם ציוד")} /></div>
          <div className="min-w-40"><label className="label">{t("קטגוריה")}</label>
            <select className="input" name="cat" defaultValue={sp.cat ?? ""}>
              <option value="">{t("הכל")}</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>
          <input type="hidden" name="filter" value={sp.filter ?? ""} />
          <button className="btn-secondary"><span aria-hidden>🔍</span> {t("חיפוש")}</button>
        </form>
        <div className="flex flex-wrap gap-2 mt-3">
          {[["", t("קיים באתר")], ["unavailable", t("לא זמין")], ["attention", t("דורש טיפול")], ["all", t("כל הקטלוג")]].map(([v, l]) => (
            <Link key={v} href={qs({ filter: v || undefined })} className={`chip ${(sp.filter ?? "") === v ? "chip-on" : "chip-off"}`}>{l}</Link>
          ))}
        </div>
      </div>

      {!rows.length && (
        <Empty>
          {t("אין ציוד שתואם לסינון.")}
          {perms.canEdit && <div className="mt-3"><Link href={`${base}/receive`} className="btn-primary"><span aria-hidden>➕</span> {t("קליטת ציוד")}</Link></div>}
        </Empty>
      )}
      <ul className="space-y-2">
        {rows.map(({ ty, units, qty, unavailable }) => (
          <li key={ty.id} className="card p-3">
            <div className="flex gap-3 items-center">
              <TypeImage url={ty.imageUrl} sourceUrl={ty.image_source_url} alt={ty.label} illustration={ty.image_is_illustration} />
              <div className="flex-1 min-w-0">
                <div className="font-semibold">{ty.label} {ty.status === "pending" && <Badge tone="orange">{t("ממתין לאישור קטלוג")}</Badge>}</div>
                <div className="text-xs text-slate-500">{t(TRACKING[ty.tracking])}</div>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {unavailable > 0 && <Badge tone="red">{t("{n} לא זמינים", { n: unavailable })}</Badge>}
                </div>
              </div>
              <div className="text-center rounded-xl bg-slate-50 px-3 py-1.5">
                <div className="text-2xl font-bold tabular-nums">{qty}</div>
                <div className="text-xs text-slate-500">{t(ty.unit_label)}</div>
              </div>
            </div>
            {units.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-sm text-brand-600">{t("יחידות")} ({units.length})</summary>
                <div className="overflow-x-auto mt-2">
                  <table className="table">
                    <thead><tr><th>{t("מזהה")}</th><th>{t("מיקום")}</th><th>{t("בעלות")}</th><th>{t("מצב")}</th><th>{t("בדיקה שוטפת")}</th><th>{t("בדיקה אחרונה")}</th><th>{t("בדיקה")}</th><th>{t("בדיקה הבאה")}</th><th>{t("תיקון אחרון")}</th></tr></thead>
                    <tbody>
                      {units.map((u) => (
                        <tr key={u.id}>
                          <td><Link className="link font-mono" href={`/units/${u.id}`}>{u.code}</Link></td>
                          <td>{u.location || "—"}</td>
                          <td>{t(OWNERSHIP[u.ownership])}</td>
                          <td><StatusBadge map={CONDITION} value={u.condition} /></td>
                          <td><StatusBadge map={ROUTINE_STATUS} value={u.routine_status} /> <span className="text-xs text-slate-500">{fmtDate(u.last_check_at)}</span></td>
                          <td>{fmtDate(u.last_inspected_at)}</td>
                          <td><StatusBadge map={INSPECTION_STATUS} value={u.inspection_status} /></td>
                          <td>{fmtDate(u.next_due)}</td>
                          <td>{fmtDate(u.last_repair_at)}</td>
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
