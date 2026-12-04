import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getCatalog } from "@/lib/data";
import { reviewProposal, saveType } from "@/app/actions/admin";
import { TypeImage } from "@/components/TypeImage";
import { Badge, Flash, PageHeader } from "@/components/ui";
import { INSPECTION_REQ, TRACKING } from "@/lib/format";

export default async function AdminCatalog({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const supabase = await createClient();
  const { categories, types } = await getCatalog(supabase, { includeInactive: true });
  const { data: sites } = await supabase.from("sites").select("id, name");
  const siteName = new Map((sites ?? []).map((s) => [s.id, s.name]));
  const pending = types.filter((t) => t.status === "pending");
  const typeForm = (t?: (typeof types)[number]) => (
    <form action={saveType} className="grid gap-2 sm:grid-cols-6 items-end">
      {t && <input type="hidden" name="id" value={t.id} />}
      <div className="sm:col-span-2"><label className="label">שם</label><input className="input" name="name" defaultValue={t?.name} required /></div>
      <div><label className="label">קטגוריה</label><select className="input" name="category_id" defaultValue={t?.category_id}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      <div><label className="label">מעקב</label><select className="input" name="tracking" defaultValue={t?.tracking ?? "individual"}>{Object.entries(TRACKING).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div><label className="label">נדרשת בדיקה (מדיניות)</label><select className="input" name="inspection_required" defaultValue={t?.inspection_required ?? "unknown"}>{Object.entries(INSPECTION_REQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div><label className="label">יחידה</label><input className="input" name="unit_label" defaultValue={t?.unit_label ?? "יח׳"} /></div>
      <div className="sm:col-span-3"><label className="label">קישור למקור התמונה</label><input className="input" name="image_source_url" defaultValue={t?.image_source_url ?? ""} dir="ltr" /></div>
      <div className="sm:col-span-2"><label className="label">החלפת תמונה</label><input className="input" type="file" name="image" accept="image/*" /></div>
      <div className="text-sm space-y-1">
        <label className="flex gap-2 items-center"><input type="checkbox" name="active" defaultChecked={t?.active ?? true} /> פעיל</label>
        <label className="flex gap-2 items-center"><input type="checkbox" name="image_is_illustration" defaultChecked={t?.image_is_illustration ?? true} /> תמונת המחשה</label>
        {t?.image_path && <label className="flex gap-2 items-center"><input type="checkbox" name="remove_image" /> הסרת תמונה</label>}
      </div>
      <button className="btn-primary sm:col-span-6">{t ? "שמירה" : "הוספה לקטלוג"}</button>
    </form>
  );
  return (
    <>
      <PageHeader title="קטלוג ציוד" subtitle={`${types.filter((t) => t.status === "approved").length} סוגים מאושרים`} back="/admin" />
      <Flash sp={sp} />
      <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        התמונות בקטלוג ההתחלתי הן תמונות המחשה ממקורות חיצוניים. הקישור למקור מופיע ליד כל פריט. לפני שימוש מחוץ לחברה צריך לוודא הרשאת שימוש, או להחליף אותן בתמונות של בינום.
      </div>
      {pending.length > 0 && (
        <section className="card p-4 mb-4">
          <h2 className="font-bold mb-2">הצעות מאתרים לאישור ({pending.length})</h2>
          <ul className="space-y-2">
            {pending.map((t) => (
              <li key={t.id} className="flex items-center gap-3 flex-wrap">
                <TypeImage url={t.imageUrl} alt={t.name} size={48} illustration={false} />
                <span className="font-semibold">{t.name}</span><span className="text-sm text-slate-500">מאתר: {siteName.get(t.proposed_site_id!)}</span>
                <form action={reviewProposal}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="approve" value="1" /><button className="btn-primary btn-sm">אישור לכל החברה</button></form>
                <form action={reviewProposal}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="approve" value="0" /><button className="btn-secondary btn-sm">דחייה</button></form>
              </li>
            ))}
          </ul>
        </section>
      )}
      <details className="card p-4 mb-4"><summary className="font-bold cursor-pointer">+ סוג ציוד חדש</summary><div className="mt-3">{typeForm()}</div></details>
      {categories.map((c) => (
        <section key={c.id} className="mb-6">
          <h2 className="font-bold text-lg mb-2">{c.name}</h2>
          <ul className="space-y-2">
            {types.filter((t) => t.category_id === c.id && t.status === "approved").map((t) => (
              <li key={t.id} className="card p-3">
                <details>
                  <summary className="flex items-center gap-3 cursor-pointer list-none">
                    <TypeImage url={t.imageUrl} sourceUrl={t.image_source_url} alt={t.name} size={56} illustration={t.image_is_illustration} />
                    <div className="flex-1"><div className="font-semibold">{t.catalog_no ? `${t.catalog_no}. ` : ""}{t.name} {!t.active && <Badge>לא פעיל</Badge>}</div>
                      <div className="text-xs text-slate-500">{TRACKING[t.tracking]} · בדיקה: {INSPECTION_REQ[t.inspection_required]}</div></div>
                    <span className="text-sm text-brand-600">עריכה</span>
                  </summary>
                  <div className="mt-3">{typeForm(t)}</div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
