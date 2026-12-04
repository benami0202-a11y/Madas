import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSite } from "@/lib/auth";
import { getCatalog, getSiteStock } from "@/lib/data";
import { applyAdjustment, deleteDraft } from "@/app/actions/count";
import { CountForm, type CountItem } from "@/components/CountForm";
import { Badge, Empty, Flash, PageHeader } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { getTypeLabels } from "@/lib/data";

export default async function CountPage({ params, searchParams }: { params: Promise<{ siteId: string; countId: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const t = await getT();
  const tl = await getTypeLabels();
  const { siteId, countId } = await params;
  const sp = await searchParams;
  const { ctx, site, perms, supabase } = await requireSite(siteId);
  const { data: count } = await supabase.from("counts").select("*").eq("id", countId).eq("site_id", siteId).maybeSingle();
  if (!count) notFound();
  const [{ categories, types }, stock, { data: lines }, { data: checks }] = await Promise.all([
    getCatalog(supabase, { siteId }),
    getSiteStock(supabase, siteId),
    supabase.from("count_lines").select("*").eq("count_id", countId),
    supabase.from("count_unit_checks").select("*").eq("count_id", countId),
  ]);
  const base = `/sites/${siteId}/count`;

  if (count.status === "draft") {
    if (!perms.canEdit) return <Empty>{t("אין לך הרשאה לערוך ספירה באתר זה.")}</Empty>;
    const items: CountItem[] = types.map((ty) => {
      const units = stock.units.filter((u) => u.equipment_type_id === ty.id);
      const balLocs = stock.balances.filter((b) => b.equipment_type_id === ty.id && b.quantity > 0);
      const locs = ty.tracking === "quantity"
        ? (balLocs.length ? balLocs.map((b) => ({ location: b.location, prev: b.quantity })) : [{ location: "", prev: 0 }])
        : [{ location: "", prev: units.length }];
      return {
        typeId: ty.id, name: ty.label, categoryId: ty.category_id, tracking: ty.tracking, unitLabel: ty.unit_label,
        imageUrl: ty.imageUrl, sourceUrl: ty.image_source_url, pending: ty.status === "pending",
        registered: ty.tracking === "quantity" ? balLocs.length > 0 : units.length > 0,
        locations: locs,
        units: units.map((u) => ({ id: u.id, code: u.code, location: u.location, serial: u.serial_number, model: u.model })),
      };
    });
    return (
      <>
        <PageHeader title={t("ספירה חדשה")} subtitle={`${site.name} · ${fmtDate(count.count_date)}`} back={base}
          actions={<form action={deleteDraft}><input type="hidden" name="site_id" value={siteId} /><input type="hidden" name="count_id" value={countId} /><button className="btn-secondary btn-sm">{t("מחיקת טיוטה")}</button></form>} />
        <Flash sp={sp} />
        <CountForm
          countId={countId} siteId={siteId} categories={categories.map((c) => ({ id: c.id, name: c.label }))} items={items}
          defaultName={count.counted_by_name || ctx.profile.full_name}
          initialLines={(lines ?? []).map((l) => ({ equipment_type_id: l.equipment_type_id, location: l.location, counted_qty: l.counted_qty, note: l.note }))}
          initialChecks={(checks ?? []).map((c) => ({ unit_id: c.unit_id, found: c.found, note: c.note }))}
          proposeHref={`/sites/${siteId}/catalog/new?back=${encodeURIComponent(`${base}/${countId}`)}`}
        />
      </>
    );
  }

  // ---- submitted: gaps and follow-up -------------------------------------------------
  const typeById = new Map(types.map((ty) => [ty.id, ty]));
  const qtyLines = (lines ?? []).filter((l) => typeById.get(l.equipment_type_id)?.tracking === "quantity");
  const gaps = qtyLines.filter((l) => l.counted_qty !== null && l.counted_qty !== l.system_qty_at_submit);
  const uncounted = qtyLines.filter((l) => l.counted_qty === null);
  const unitIds = new Set(stock.units.map((u) => u.id));
  const { data: checkedUnits } = await supabase.from("v_units").select("id, code, type_name, equipment_type_id, location, lifecycle").in("id", (checks ?? []).map((c) => c.unit_id));
  const notFound_ = (checks ?? []).filter((c) => c.found === false);
  const notChecked = stock.units.filter((u) => !(checks ?? []).some((c) => c.unit_id === u.id && c.found !== null));
  const unitInfo = new Map((checkedUnits ?? []).map((u) => [u.id, u]));

  return (
    <>
      <PageHeader title={`${t("ספירה מ־")}${fmtDate(count.count_date)}`} subtitle={<>{site.name} {t("· סופר:")} {count.counted_by_name} {t("· הוגשה")} {fmtDateTime(count.submitted_at)}</>} back={base} />
      <Flash sp={sp} />
      <section className="card p-4 mb-4">
        <h2 className="font-bold text-lg mb-1">{t("פערי מלאי כמותי (")}{gaps.length})</h2>
        <p className="text-sm text-slate-600 mb-3">{t("הגשת הספירה לא שינתה יתרות. כדי לעדכן יתרה לפי הספירה, רשום התאמה עם סיבה. ההתאמה נשמרת ביומן התנועות.")}</p>
        {!gaps.length && <Empty>{t("לא נמצאו פערים בפריטים שנספרו.")}</Empty>}
        <ul className="space-y-3">
          {gaps.map((l) => {
            const ty = typeById.get(l.equipment_type_id);
            const d = l.counted_qty - (l.system_qty_at_submit ?? 0);
            return (
              <li key={l.equipment_type_id + l.location} className="border border-slate-200 rounded-xl p-3">
                <div className="flex flex-wrap items-center gap-2 justify-between">
                  <div className="font-semibold">{ty?.name ?? "?"}{l.location && <span className="text-slate-500"> · {l.location}</span>}</div>
                  <div className="text-sm">{t("ביתרה:")} <b>{l.system_qty_at_submit}</b> {t("· נספר:")} <b>{l.counted_qty}</b> · <Badge tone={d < 0 ? "red" : "yellow"}>{t("פער")} {d > 0 ? "+" : ""}{d}</Badge></div>
                </div>
                {l.note && <div className="text-sm text-slate-600 mt-1">{t("הערה:")} {l.note}</div>}
                {l.adjusted ? <div className="mt-2"><Badge tone="green">{t("בוצעה התאמה")}</Badge></div> : perms.canEdit && (
                  <form action={applyAdjustment} className="mt-2 flex flex-wrap gap-2">
                    <input type="hidden" name="site_id" value={siteId} /><input type="hidden" name="count_id" value={countId} />
                    <input type="hidden" name="type_id" value={l.equipment_type_id} /><input type="hidden" name="location" value={l.location} />
                    <input className="input flex-1 min-w-48" name="reason" required placeholder={t("סיבת ההתאמה (חובה)")} />
                    <button className="btn-primary">{t("עדכון יתרה ל־")}{l.counted_qty}</button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card p-4 mb-4">
        <h2 className="font-bold text-lg mb-2">{t("יחידות פרטניות")}</h2>
        <div className="text-sm mb-2">{t("זוהו:")} {(checks ?? []).filter((c) => c.found).length} {t("· לא נמצאו:")} {notFound_.length} {t("· לא נבדקו:")} {notChecked.length}</div>
        {notFound_.length > 0 && (
          <>
            <h3 className="font-semibold mt-2">{t("לא נמצאו בספירה")}</h3>
            <p className="text-sm text-slate-600 mb-2">{t("היחידות עדיין רשומות באתר. מכרטיס הפריט אפשר לבדוק ולסמן אותן כאבודות או גרועות, עם סיבה.")}</p>
            <ul className="text-sm space-y-1">
              {notFound_.map((c) => {
                const u = unitInfo.get(c.unit_id);
                return <li key={c.unit_id}><Link className="link font-mono" href={`/units/${c.unit_id}`}>{u?.code}</Link> {u && (tl.get(u.equipment_type_id) ?? u.type_name)} {u?.location && `· ${u.location}`} {!unitIds.has(c.unit_id) && <Badge>{t("כבר לא באתר")}</Badge>} {c.note && `— ${c.note}`}</li>;
              })}
            </ul>
          </>
        )}
      </section>

      {uncounted.length > 0 && (
        <section className="card p-4">
          <h2 className="font-bold text-lg mb-1">{t("טרם נספרו (")}{uncounted.length})</h2>
          <p className="text-sm text-slate-600">{t("פריטים שלא נספרו נשארים ביתרתם הקודמת. הם לא נחשבים כאפס.")}</p>
          <div className="text-sm mt-2">{uncounted.map((l) => typeById.get(l.equipment_type_id)?.name).join(" · ")}</div>
        </section>
      )}
    </>
  );
}
