import { notFound } from "next/navigation";
import { requireSite } from "@/lib/auth";
import { proposeType } from "@/app/actions/site";
import { Flash, PageHeader } from "@/components/ui";
import { getT } from "@/lib/i18n/server";

export default async function ProposeTypePage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<{ error?: string; back?: string }> }) {
  const t = await getT();
  const { siteId } = await params;
  const sp = await searchParams;
  const { site, perms, supabase } = await requireSite(siteId);
  if (!perms.canEdit) notFound();
  const { data: cats } = await supabase.from("categories").select("*").order("sort_order");
  const backTo = sp.back?.startsWith("/") ? sp.back : `/sites/${siteId}`;
  return (
    <>
      <PageHeader title={t("הוספת סוג ציוד שלא מופיע")} subtitle={site.name} back={backTo} />
      <Flash sp={sp} />
      <form action={proposeType} className="card p-4 space-y-3 max-w-xl">
        <input type="hidden" name="site_id" value={siteId} /><input type="hidden" name="back" value={backTo} />
        <p className="text-sm text-slate-600">{t("הפריט יופיע מיד באתר שלך. בשאר אתרי החברה הוא יופיע רק אחרי אישור של מנהל המערכת.")}</p>
        <div><label className="label">{t("שם בעברית")}</label><input className="input" name="name" required /></div>
        <div><label className="label">{t("קטגוריה")}</label><select className="input" name="category_id" required>{cats?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">{t("סוג מעקב")}</label><select className="input" name="tracking"><option value="individual">{t("פרטני (מזהה לכל יחידה)")}</option><option value="quantity">{t("כמותי")}</option></select></div>
          <div><label className="label">{t("יחידת מידה")}</label><input className="input" name="unit_label" defaultValue="יח׳" /></div>
        </div>
        <div><label className="label">{t("תמונה (אופציונלי)")}</label><input className="input" type="file" name="image" accept="image/*" capture="environment" /></div>
        <button className="btn-primary w-full">{t("הוספה")}</button>
      </form>
    </>
  );
}
