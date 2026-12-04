import { requireCtx } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { REPORTS } from "@/lib/reports";
import { filtersFrom, qsOf } from "@/lib/metrics";
import { PageHeader } from "@/components/ui";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const ctx = await requireCtx();
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: sites } = await supabase.from("sites").select("id, name").eq("active", true).order("name");
  const f = filtersFrom(sp);
  const site = f.site ?? (!ctx.isManagement ? sites?.[0]?.id : undefined);
  return (
    <>
      <PageHeader title="דוחות וייצוא" subtitle="הדוחות כוללים רק נתונים שמותר לך לראות, בדיוק כמו במסכים." />
      <form className="card p-3 mb-4 flex flex-wrap gap-2 items-end" action="/reports">
        <div className="min-w-56"><label className="label">אתר</label>
          <select className="input" name="site" defaultValue={site ?? ""}>
            {ctx.isManagement && <option value="">כל האתרים</option>}
            {sites?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div><label className="label">מתאריך</label><input className="input" type="date" name="from" defaultValue={f.from ?? ""} /></div>
        <div><label className="label">עד תאריך</label><input className="input" type="date" name="to" defaultValue={f.to ?? ""} /></div>
        <button className="btn-secondary">עדכון</button>
      </form>
      <ul className="grid gap-3 sm:grid-cols-2">
        {Object.entries(REPORTS).filter(([, d]) => !d.needsManagement || ctx.isManagement).map(([k, d]) => {
          const qs = qsOf({ ...f, site }, { report: k });
          return (
            <li key={k} className="card p-4">
              <div className="font-bold mb-3">{d.label}</div>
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
