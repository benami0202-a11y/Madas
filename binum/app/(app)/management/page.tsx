import Link from "next/link";
import { requireManagement } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { filtersFrom, inTransit, isMissing, latestCountGaps, loadBalances, loadUnits, openFaults, qsOf } from "@/lib/metrics";
import { FilterBar } from "@/components/FilterBar";
import { Badge, NumLink, PageHeader, Stat } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { getLocale, getT } from "@/lib/i18n/server";
import { localName } from "@/lib/i18n/translate";

export default async function ManagementPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const t = await getT();
  const locale = await getLocale();
  const ctx = await requireManagement();
  const mySites = ctx.memberships.filter((m) => m.site);
  const sp = await searchParams;
  const f = filtersFrom(sp);
  const supabase = await createClient();
  const [{ data: sites }, { data: types }, { data: cats }, units, balances, faults, gaps, transit, { data: summary }] = await Promise.all([
    supabase.from("sites").select("id, code, name, is_demo, active").eq("active", true).order("name"),
    supabase.from("equipment_types").select("id, name, name_i18n").eq("status", "approved").order("sort_order"),
    supabase.from("categories").select("id, name, name_i18n").order("sort_order"),
    loadUnits(supabase, f), loadBalances(supabase, f), openFaults(supabase, f), latestCountGaps(supabase, f), inTransit(supabase, f),
    supabase.from("v_site_summary").select("site_id, last_count_at, count_drafts"),
  ]);
  const sum = new Map((summary ?? []).map((s) => [s.site_id, s]));
  const rows = (sites ?? []).filter((s) => !f.site || s.id === f.site).map((s) => {
    const u = units.filter((x) => x.site_id === s.id);
    return {
      s,
      units: u.length,
      quantity: balances.filter((b) => b.site_id === s.id).reduce((a, b) => a + b.quantity, 0),
      unavailable: u.filter((x) => !x.available).length,
      overdue: u.filter((x) => x.inspection_status === "overdue").length,
      routine: u.filter((x) => x.routine_status !== "checked").length,
      due_soon: u.filter((x) => x.inspection_status === "due_soon").length,
      missing: u.filter((x) => isMissing(x.inspection_status)).length,
      faults: faults.filter((x) => x.site_id === s.id).length,
      gaps: gaps.filter((g) => g.count.site_id === s.id).length,
      lastCount: sum.get(s.id)?.last_count_at as string | null,
    };
  });
  const tot = (k: "units" | "quantity" | "unavailable" | "overdue" | "routine" | "faults" | "gaps") => rows.reduce((a, r) => a + r[k], 0);
  const L = (metric: string, site?: string) => `/management/list?${qsOf(f, { metric, ...(site ? { site } : {}) })}`;

  return (
    <>
      <PageHeader title={t("לוח הנהלה")} subtitle={t("תמונה מרוכזת מכל האתרים. לחיצה על מספר פותחת את הרשימה שממנה הוא חושב.")}
        actions={<Link className="btn-secondary btn-sm" href={`/reports?${qsOf(f)}`}>{t("ייצוא")}</Link>} />
      {mySites.length > 0 && (
        <div className="mb-4">
          <div className="text-sm font-semibold text-slate-600 mb-2">{t("האתרים שלי")}</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {mySites.map((m) => (
              <Link key={m.site_id} href={`/sites/${m.site_id}`} className="btn-primary !justify-start !py-3"><span aria-hidden>🏗️</span> {m.site!.name}</Link>
            ))}
            <Link href="/sites" className="btn-secondary !py-3"><span aria-hidden>🗂️</span> {t("כל האתרים")}</Link>
          </div>
        </div>
      )}
      <FilterBar action="/management" f={f} sites={sites ?? []} types={(types ?? []).map((x) => ({ ...x, label: localName(locale, x) }))} categories={(cats ?? []).map((x) => ({ ...x, label: localName(locale, x) }))} />
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2 mb-4">
        <Stat label={t("יחידות פרטניות")} value={tot("units")} href={L("units")} />
        <Stat label={t("ציוד כמותי")} value={tot("quantity")} href={L("quantity")} />
        <Stat label={t("לא זמין")} value={tot("unavailable")} href={L("unavailable")} tone={tot("unavailable") ? "red" : undefined} />
        <Stat label={t("בדיקות באיחור")} value={tot("overdue")} href={L("overdue")} tone={tot("overdue") ? "red" : undefined} />
        <Stat label={t("לא נבדקו בבדיקה השוטפת")} value={tot("routine")} href={L("routine")} tone={tot("routine") ? "yellow" : undefined} />
        <Stat label={t("תקלות פתוחות")} value={tot("faults")} href={L("faults")} tone={tot("faults") ? "red" : undefined} />
        <Stat label={t("פערי ספירה")} value={tot("gaps")} href={L("gaps")} tone={tot("gaps") ? "yellow" : undefined} />
        <Stat label={t("בהעברה")} value={transit.length} href={L("in_transit")} />
      </div>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>{t("אתר")}</th><th>{t("יחידות")}</th><th>{t("כמותי")}</th><th>{t("לא זמין")}</th><th>{t("באיחור")}</th><th>{t("בדיקה שוטפת חסרה")}</th><th>{t("מתקרבות")}</th><th>{t("חסר מידע")}</th><th>{t("תקלות")}</th><th>{t("פערי ספירה")}</th><th>{t("ספירה אחרונה")}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.s.id} className="hover:bg-slate-50">
                <td><Link className="link font-semibold" href={`/sites/${r.s.id}`}>{r.s.name}</Link> <span className="text-xs text-slate-500">{r.s.code}</span> {r.s.is_demo && <Badge tone="orange">{t("דמו")}</Badge>}</td>
                <td><NumLink n={r.units} href={L("units", r.s.id)} /></td>
                <td><NumLink n={r.quantity} href={L("quantity", r.s.id)} /></td>
                <td><NumLink n={r.unavailable} href={L("unavailable", r.s.id)} /></td>
                <td><NumLink n={r.overdue} href={L("overdue", r.s.id)} /></td>
                <td><NumLink n={r.routine} href={L("routine", r.s.id)} /></td>
                <td><NumLink n={r.due_soon} href={L("due_soon", r.s.id)} /></td>
                <td><NumLink n={r.missing} href={L("missing", r.s.id)} /></td>
                <td><NumLink n={r.faults} href={L("faults", r.s.id)} /></td>
                <td><NumLink n={r.gaps} href={L("gaps", r.s.id)} /></td>
                <td>{r.lastCount ? fmtDate(r.lastCount) : <Badge tone="orange">{t("לא הוגשה")}</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
