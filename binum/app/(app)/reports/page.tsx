import { requireCtx } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { REPORTS } from "@/lib/reports";
import { filtersFrom, qsOf } from "@/lib/metrics";
import { PageHeader } from "@/components/ui";
import { getT } from "@/lib/i18n/server";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const t = await getT();
  const ctx = await requireCtx();
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: sites } = await supabase.from("sites").select("id, name").eq("active", true).order("name");
  const f = filtersFrom(sp);
  const site = f.site ?? (!ctx.isManagement ? sites?.[0]?.id : undefined);
  return (
    <>
      <PageHeader title={t("דוחות וייצוא")} subtitle={t("הדוחות כוללים רק נתונים שמותר לך לראות, בדיוק כמו במסכים.")} />
      <form className="card p-3 mb-4 flex flex-wrap gap-2 items-end" action="/reports">
        <div className="min-w-56"><label className="label">{t("אתר")}</label>
          <select className="input" name="site" defaultValue={site ?? ""}>
            {ctx.isManagement && <option value="">{t("כל האתרים")}</option>}
            {sites?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div><label className="label">{t("מתאריך")}</label><input className="input" type="date" name="from" defaultValue={f.from ?? ""} /></div>
        <div><label className="label">{t("עד תאריך")}</label><input className="input" type="date" name="to" defaultValue={f.to ?? ""} /></div>
        <button className="btn-secondary">{t("עדכון")}</button>
      </form>
      <ul className="grid gap-3 sm:grid-cols-2">
        {Object.entries(REPORTS).filter(([, d]) => !d.needsManagement || ctx.isManagement).map(([k, d]) => {
          const qs = qsOf({ ...f, site }, { report: k });
          return (
            <li key={k} className="card p-4">
              <div className="font-bold mb-3">{t(d.label)}</div>
              <div className="flex gap-2">
                <a className="btn-primary flex-1" href={`/api/export?${qs}&format=pdf`}>PDF</a>
                <a className="btn-secondary flex-1" href={`/api/export?${qs}&format=xlsx`}>Excel</a>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
