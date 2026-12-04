import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getCatalog } from "@/lib/data";
import { reviewProposal, saveType } from "@/app/actions/admin";
import { TypeImage } from "@/components/TypeImage";
import { Badge, Flash, PageHeader } from "@/components/ui";
import { INSPECTION_REQ, TRACKING } from "@/lib/format";
import { getT } from "@/lib/i18n/server";

export default async function AdminCatalog({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const t = await getT();
  await requireAdmin();
  const sp = await searchParams;
  const supabase = await createClient();
  const { categories, types } = await getCatalog(supabase, { includeInactive: true });
  const { data: sites } = await supabase.from("sites").select("id, name");
  const siteName = new Map((sites ?? []).map((s) => [s.id, s.name]));
  const pending = types.filter((ty) => ty.status === "pending");
  const typeForm = (ty?: (typeof types)[number]) => (
    <form action={saveType} className="grid gap-2 sm:grid-cols-6 items-end">
      {ty && <input type="hidden" name="id" value={ty.id} />}
      <div className="sm:col-span-2"><label className="label">{t("שם")}</label><input className="input" name="name" defaultValue={ty?.name} required /></div>
      <div><label className="label">{t("קטגוריה")}</label><select className="input" name="category_id" defaultValue={ty?.category_id}>{categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div>
      <div><label className="label">{t("מעקב")}</label><select className="input" name="tracking" defaultValue={ty?.tracking ?? "individual"}>{Object.entries(TRACKING).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></div>
      <div><label className="label">{t("נדרשת בדיקה (מדיניות)")}</label><select className="input" name="inspection_required" defaultValue={ty?.inspection_required ?? "unknown"}>{Object.entries(INSPECTION_REQ).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></div>
      <div><label className="label">{t("יחידה")}</label><input className="input" name="unit_label" defaultValue={ty?.unit_label ?? "יח׳"} /></div>
      {(["en", "ar", "ru"] as const).map((l) => (
        <div key={l} className="sm:col-span-2"><label className="label">{t("שם ב־{lang}", { lang: { en: "English", ar: "العربية", ru: "Русский" }[l] })}</label>
          <input className="input" name={`name_${l}`} defaultValue={ty?.name_i18n?.[l] ?? ""} dir={l === "ar" ? "rtl" : "ltr"} /></div>
      ))}
      <div className="sm:col-span-3"><label className="label">{t("קישור למקור התמונה")}</label><input className="input" name="image_source_url" defaultValue={ty?.image_source_url ?? ""} dir="ltr" /></div>
      <div className="sm:col-span-2"><label className="label">{t("החלפת תמונה")}</label><input className="input" type="file" name="image" accept="image/*" /></div>
      <div className="text-sm space-y-1">
        <label className="flex gap-2 items-center"><input type="checkbox" name="active" defaultChecked={ty?.active ?? true} /> {t("פעיל")}</label>
        <label className="flex gap-2 items-center"><input type="checkbox" name="image_is_illustration" defaultChecked={ty?.image_is_illustration ?? true} /> {t("תמונת המחשה")}</label>
        {ty?.image_path && <label className="flex gap-2 items-center"><input type="checkbox" name="remove_image" /> {t("הסרת תמונה")}</label>}
      </div>
      <button className="btn-primary sm:col-span-6">{ty ? t("שמירה") : t("הוספה לקטלוג")}</button>
    </form>
  );
  return (
    <>
      <PageHeader title={t("קטלוג ציוד")} subtitle={t("{n} סוגים מאושרים", { n: types.filter((ty) => ty.status === "approved").length })} back="/admin" />
      <Flash sp={sp} />
      <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        {t("התמונות בקטלוג ההתחלתי הן תמונות המחשה ממקורות חיצוניים. הקישור למקור מופיע ליד כל פריט. לפני שימוש מחוץ לחברה צריך לוודא הרשאת שימוש, או להחליף אותן בתמונות של בינום.")}
      </div>
      {pending.length > 0 && (
        <section className="card p-4 mb-4">
          <h2 className="font-bold mb-2">{t("הצעות מאתרים לאישור (")}{pending.length})</h2>
          <ul className="space-y-2">
            {pending.map((ty) => (
              <li key={ty.id} className="flex items-center gap-3 flex-wrap">
                <TypeImage url={ty.imageUrl} alt={ty.label} size={48} illustration={false} />
                <span className="font-semibold">{ty.label}</span><span className="text-sm text-slate-500">{t("מאתר:")} {siteName.get(ty.proposed_site_id!)}</span>
                <form action={reviewProposal}><input type="hidden" name="id" value={ty.id} /><input type="hidden" name="approve" value="1" /><button className="btn-primary btn-sm">{t("אישור לכל החברה")}</button></form>
                <form action={reviewProposal}><input type="hidden" name="id" value={ty.id} /><input type="hidden" name="approve" value="0" /><button className="btn-secondary btn-sm">{t("דחייה")}</button></form>
              </li>
            ))}
          </ul>
        </section>
      )}
      <details className="card p-4 mb-4"><summary className="font-bold cursor-pointer">{t("+ סוג ציוד חדש")}</summary><div className="mt-3">{typeForm()}</div></details>
      {categories.map((c) => (
        <section key={c.id} className="mb-6">
          <h2 className="font-bold text-lg mb-2">{c.label}</h2>
          <ul className="space-y-2">
            {types.filter((ty) => ty.category_id === c.id && ty.status === "approved").map((ty) => (
              <li key={ty.id} className="card p-3">
                <details>
                  <summary className="flex items-center gap-3 cursor-pointer list-none">
                    <TypeImage url={ty.imageUrl} sourceUrl={ty.image_source_url} alt={ty.label} size={56} illustration={ty.image_is_illustration} />
                    <div className="flex-1"><div className="font-semibold">{ty.catalog_no ? `${ty.catalog_no}. ` : ""}{ty.label} {!ty.active && <Badge>{t("לא פעיל")}</Badge>}</div>
                      <div className="text-xs text-slate-500">{t(TRACKING[ty.tracking])} {t("· בדיקה:")} {t(INSPECTION_REQ[ty.inspection_required])}</div></div>
                    <span className="text-sm text-brand-600">{t("עריכה")}</span>
                  </summary>
                  <div className="mt-3">{typeForm(ty)}</div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
