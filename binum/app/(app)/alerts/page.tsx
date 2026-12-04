import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { METRICS, filtersFrom, isMissing, loadUnits, missingDocUnits, openFaults, qsOf } from "@/lib/metrics";
import { MetricTable } from "@/components/MetricTable";
import { PageHeader } from "@/components/ui";
import { getT } from "@/lib/i18n/server";

const TABS = ["overdue", "routine", "due_soon", "faults", "missing_docs", "missing", "unavailable"] as const;

/** Alerts board: same view for everyone, scoped by RLS to the sites the user may see. */
export default async function AlertsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const t = await getT();
  await requireCtx();
  const sp = await searchParams;
  const f = filtersFrom(sp);
  const tab = (TABS as readonly string[]).includes(sp.tab) ? sp.tab : "overdue";
  const supabase = await createClient();
  const [{ data: sites }, units, faults] = await Promise.all([
    supabase.from("sites").select("id, name").order("name"), loadUnits(supabase, f), openFaults(supabase, f),
  ]);
  const md = await missingDocUnits(supabase, units);
  const counts: Record<string, number> = {
    overdue: units.filter((u) => u.inspection_status === "overdue").length,
    due_soon: units.filter((u) => u.inspection_status === "due_soon").length,
    faults: faults.length,
    missing_docs: units.filter((u) => u.last_inspection_id && md.has(u.last_inspection_id)).length,
    missing: units.filter((u) => isMissing(u.inspection_status)).length,
    unavailable: units.filter((u) => !u.available).length,
    routine: units.filter((u) => u.routine_status !== "checked").length,
  };
  const siteNames = new Map((sites ?? []).map((s) => [s.id, s.name]));
  return (
    <>
      <PageHeader title={t("בדיקות, תקלות ומסמכים")} subtitle={t("ספי ההתראה נקבעים לכל סוג ציוד בכללי הבדיקה של החברה. המערכת לא קובעת תדירות בעצמה.")} />
      <form className="card p-3 mb-3 flex gap-2 items-end flex-wrap" action="/alerts">
        <input type="hidden" name="tab" value={tab} />
        <div className="min-w-48"><label className="label">{t("אתר")}</label><select className="input" name="site" defaultValue={f.site ?? ""}><option value="">{t("כל האתרים שלי")}</option>{sites?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <button className="btn-secondary">{t("סינון")}</button>
      </form>
      <div className="flex gap-2 overflow-x-auto mb-3 text-sm">
        {TABS.map((ty) => (
          <Link key={ty} href={`/alerts?${qsOf(f, { tab: ty })}`} className={`rounded-xl px-3 py-2 border whitespace-nowrap ${tab === ty ? "bg-brand-600 text-white border-brand-600" : "bg-white"}`}>
            {t(METRICS[ty])} <b>({counts[ty]})</b>
          </Link>
        ))}
      </div>
      <MetricTable supabase={supabase} metric={tab} f={f} siteNames={siteNames} />
    </>
  );
}
