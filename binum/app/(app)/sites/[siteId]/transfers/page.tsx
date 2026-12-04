import Link from "next/link";
import { requireSite } from "@/lib/auth";
import { getCatalog, getSiteStock } from "@/lib/data";
import { issueQuantity, shipTransfer, transferStep } from "@/app/actions/site";
import { Empty, Flash, PageHeader, StatusBadge } from "@/components/ui";
import { TRANSFER_STATUS, fmtDateTime } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { getTypeLabels } from "@/lib/data";

export default async function TransfersPage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const t = await getT();
  const tl = await getTypeLabels();
  const { siteId } = await params;
  const sp = await searchParams;
  const { site, perms, supabase } = await requireSite(siteId);
  const [{ data: dir }, { data: transfers }, stock, { types }] = await Promise.all([
    supabase.rpc("site_directory"),
    supabase.from("transfers").select("*, lines:transfer_lines(id, quantity, unit_id, equipment_type_id, unit:units(code))")
      .or(`from_site_id.eq.${siteId},to_site_id.eq.${siteId}`).order("shipped_at", { ascending: false }).limit(100),
    getSiteStock(supabase, siteId),
    getCatalog(supabase, { siteId }),
  ]);
  const siteName = new Map<string, string>((dir ?? []).map((s: { id: string; name: string }) => [s.id, s.name]));
  const typeName = new Map<string, string>(types.map((ty) => [ty.id, ty.label]));
  const incoming = (transfers ?? []).filter((ty) => ty.to_site_id === siteId && ["shipped", "in_transit"].includes(ty.status));
  const others = (transfers ?? []).filter((ty) => !incoming.includes(ty));
  const describe = (ty: NonNullable<typeof transfers>[number]) =>
    ty.lines.map((l: { id: number; unit_id: string | null; unit: { code: string } | null; equipment_type_id: string; quantity: number }) =>
      l.unit_id ? `${typeName.get(l.equipment_type_id) ?? ""} ${l.unit?.code ?? ""}` : `${typeName.get(l.equipment_type_id) ?? ""} × ${l.quantity}`).join(" · ");
  const availableUnits = stock.units.filter((u) => u.lifecycle === "active");
  const qtyRows = stock.balances.filter((b) => b.quantity > 0);

  return (
    <>
      <PageHeader title={t("העברות בין אתרים")} subtitle={site.name} back={`/sites/${siteId}`} />
      <Flash sp={sp} />
      <p className="text-sm text-slate-600 mb-3">{t("שלבים:")} <b>{t("יצא")}</b> ← <b>{t("במעבר")}</b> ← <b>{t("התקבל")}</b>{t(". בזמן ההעברה הציוד לא נספר באף אחד מהאתרים. הוא משויך ליעד רק אחרי שהיעד מאשר קבלה.")}</p>

      <section className="card p-4 mb-4">
        <h2 className="font-bold text-lg mb-2">{t("ממתין לאישור קבלה באתר זה (")}{incoming.length})</h2>
        {!incoming.length && <Empty>{t("אין העברות נכנסות פתוחות.")}</Empty>}
        <ul className="space-y-3">
          {incoming.map((ty) => (
            <li key={ty.id} className="border rounded-xl p-3">
              <div className="flex justify-between flex-wrap gap-2"><span>{t("מ־")}<b>{siteName.get(ty.from_site_id) ?? t("אתר")}</b> · {fmtDateTime(ty.shipped_at)}</span><StatusBadge map={TRANSFER_STATUS} value={ty.status} /></div>
              <div className="text-sm mt-1">{describe(ty)}</div>
              {perms.canEdit && (
                <form action={transferStep} className="mt-2 flex flex-wrap gap-2">
                  <input type="hidden" name="site_id" value={siteId} /><input type="hidden" name="transfer_id" value={ty.id} /><input type="hidden" name="step" value="receive" />
                  <input className="input flex-1 min-w-32" name="location" placeholder={t("מיקום באתר")} />
                  <input className="input flex-1 min-w-32" name="notes" placeholder={t("הערות קבלה")} />
                  <button className="btn-primary">{t("אישור קבלה")}</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      </section>

      {perms.canEdit && (
        <details className="card p-4 mb-4">
          <summary className="font-bold text-lg cursor-pointer">{t("🚚 העברה חדשה מאתר זה")}</summary>
          <form action={shipTransfer} className="mt-3 space-y-3">
            <input type="hidden" name="site_id" value={siteId} />
            <div><label className="label">{t("אתר יעד")}</label>
              <select className="input" name="to_site_id" required defaultValue="">
                <option value="" disabled>{t("בחירת אתר")}</option>
                {(dir ?? []).filter((s: { id: string }) => s.id !== siteId).map((s: { id: string; name: string; code: string }) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
              </select>
            </div>
            {availableUnits.length > 0 && (
              <fieldset><legend className="label">{t("יחידות פרטניות")}</legend>
                <div className="grid sm:grid-cols-2 gap-1 max-h-72 overflow-y-auto border rounded-xl p-2">
                  {availableUnits.map((u) => (
                    <label key={u.id} className="flex items-center gap-2 text-sm p-1"><input type="checkbox" name="unit_ids" value={u.id} className="h-5 w-5" /> {tl.get(u.equipment_type_id) ?? u.type_name} <span className="font-mono text-xs">{u.code}</span></label>
                  ))}
                </div>
              </fieldset>
            )}
            {qtyRows.length > 0 && (
              <fieldset><legend className="label">{t("ציוד כמותי")}</legend>
                <div className="grid sm:grid-cols-2 gap-2">
                  {qtyRows.map((b) => (
                    <label key={b.equipment_type_id + b.location} className="flex items-center gap-2 text-sm">
                      <input className="input !w-20 !min-h-10 !py-1" type="number" min={0} max={b.quantity} name={`qty_${b.equipment_type_id}|${b.location}`} placeholder="0" />
                      {typeName.get(b.equipment_type_id)}{b.location && ` · ${b.location}`} <span className="text-slate-500">{t("(יש")} {b.quantity})</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <input className="input" name="notes" placeholder={t("הערות / מוביל")} />
            <button className="btn-primary w-full">{t("רישום יציאה")}</button>
          </form>
        </details>
      )}

      {perms.canEdit && qtyRows.length > 0 && (
        <details className="card p-4 mb-4">
          <summary className="font-bold cursor-pointer">{t("יציאת ציוד כמותי (לא להעברה בין אתרים)")}</summary>
          <form action={issueQuantity} className="mt-3 grid sm:grid-cols-4 gap-2">
            <input type="hidden" name="site_id" value={siteId} />
            <select className="input" name="type_id" required>{qtyRows.map((b) => <option key={b.equipment_type_id + b.location} value={b.equipment_type_id}>{typeName.get(b.equipment_type_id)} {t("(יש")} {b.quantity})</option>)}</select>
            <input className="input" type="number" name="quantity" min={1} required placeholder={t("כמות")} />
            <input className="input" name="reason" required placeholder={t("סיבה (נפגם, נצרך, הוחזר לספק…)")} />
            <button className="btn-secondary">{t("רישום יציאה")}</button>
          </form>
        </details>
      )}

      <section className="card p-4">
        <h2 className="font-bold text-lg mb-2">{t("היסטוריה")}</h2>
        {!others.length && <Empty>{t("אין העברות.")}</Empty>}
        <ul className="space-y-2">
          {others.map((ty) => {
            const out = ty.from_site_id === siteId;
            return (
              <li key={ty.id} className="border rounded-xl p-3">
                <div className="flex justify-between flex-wrap gap-2">
                  <span>{out ? <>{t("אל")} <b>{siteName.get(ty.to_site_id)}</b></> : <>{t("מ־")}<b>{siteName.get(ty.from_site_id)}</b></>} {t("· יצא")} {fmtDateTime(ty.shipped_at)}{ty.received_at && ` · ${t("התקבל")} ${fmtDateTime(ty.received_at)}`}</span>
                  <StatusBadge map={TRANSFER_STATUS} value={ty.status} />
                </div>
                <div className="text-sm mt-1">{describe(ty)}</div>
                {out && perms.canEdit && ["shipped", "in_transit"].includes(ty.status) && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {ty.status === "shipped" && (
                      <form action={transferStep}><input type="hidden" name="site_id" value={siteId} /><input type="hidden" name="transfer_id" value={ty.id} /><input type="hidden" name="step" value="in_transit" /><button className="btn-secondary btn-sm">{t("סימון ״במעבר״")}</button></form>
                    )}
                    <form action={transferStep} className="flex gap-2"><input type="hidden" name="site_id" value={siteId} /><input type="hidden" name="transfer_id" value={ty.id} /><input type="hidden" name="step" value="cancel" />
                      <input className="input !min-h-9 !py-1 text-sm" name="reason" required placeholder={t("סיבת ביטול")} /><button className="btn-secondary btn-sm">{t("ביטול")}</button></form>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <Link href={`/reports?site=${siteId}`} className="link text-sm mt-3 inline-block">{t("ייצוא יומן העברות")}</Link>
    </>
  );
}
