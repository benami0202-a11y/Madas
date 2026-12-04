import Link from "next/link";
import { requireManagement } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { filtersFrom, inTransit, isMissing, latestCountGaps, loadBalances, loadUnits, openFaults, qsOf } from "@/lib/metrics";
import { FilterBar } from "@/components/FilterBar";
import { Badge, NumLink, PageHeader, Stat } from "@/components/ui";
import { fmtDate } from "@/lib/format";

export default async function ManagementPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireManagement();
  const sp = await searchParams;
  const f = filtersFrom(sp);
  const supabase = await createClient();
  const [{ data: sites }, { data: types }, { data: cats }, units, balances, faults, gaps, transit, { data: summary }] = await Promise.all([
    supabase.from("sites").select("id, code, name, is_demo, active").eq("active", true).order("name"),
    supabase.from("equipment_types").select("id, name").eq("status", "approved").order("sort_order"),
    supabase.from("categories").select("id, name").order("sort_order"),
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
      due_soon: u.filter((x) => x.inspection_status === "due_soon").length,
      missing: u.filter((x) => isMissing(x.inspection_status)).length,
      faults: faults.filter((x) => x.site_id === s.id).length,
      gaps: gaps.filter((g) => g.count.site_id === s.id).length,
      lastCount: sum.get(s.id)?.last_count_at as string | null,
    };
  });
  const tot = (k: "units" | "quantity" | "unavailable" | "overdue" | "faults" | "gaps") => rows.reduce((a, r) => a + r[k], 0);
  const L = (metric: string, site?: string) => `/management/list?${qsOf(f, { metric, ...(site ? { site } : {}) })}`;

  return (
    <>
      <PageHeader title="לוח הנהלה" subtitle="תמונה מרוכזת מכל האתרים. לחיצה על מספר פותחת את הרשימה שממנה הוא חושב."
        actions={<Link className="btn-secondary btn-sm" href={`/reports?${qsOf(f)}`}>ייצוא</Link>} />
      <FilterBar action="/management" f={f} sites={sites ?? []} types={types ?? []} categories={cats ?? []} />
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2 mb-4">
        <Stat label="יחידות פרטניות" value={tot("units")} href={L("units")} />
        <Stat label="ציוד כמותי" value={tot("quantity")} href={L("quantity")} />
        <Stat label="לא זמין" value={tot("unavailable")} href={L("unavailable")} tone={tot("unavailable") ? "red" : undefined} />
        <Stat label="בדיקות באיחור" value={tot("overdue")} href={L("overdue")} tone={tot("overdue") ? "red" : undefined} />
        <Stat label="תקלות פתוחות" value={tot("faults")} href={L("faults")} tone={tot("faults") ? "red" : undefined} />
        <Stat label="פערי ספירה" value={tot("gaps")} href={L("gaps")} tone={tot("gaps") ? "yellow" : undefined} />
        <Stat label="בהעברה" value={transit.length} href={L("in_transit")} />
      </div>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>אתר</th><th>יחידות</th><th>כמותי</th><th>לא זמין</th><th>באיחור</th><th>מתקרבות</th><th>חסר מידע</th><th>תקלות</th><th>פערי ספירה</th><th>ספירה אחרונה</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.s.id} className="hover:bg-slate-50">
                <td><Link className="link font-semibold" href={`/sites/${r.s.id}`}>{r.s.name}</Link> <span className="text-xs text-slate-500">{r.s.code}</span> {r.s.is_demo && <Badge tone="orange">דמו</Badge>}</td>
                <td><NumLink n={r.units} href={L("units", r.s.id)} /></td>
                <td><NumLink n={r.quantity} href={L("quantity", r.s.id)} /></td>
                <td><NumLink n={r.unavailable} href={L("unavailable", r.s.id)} /></td>
                <td><NumLink n={r.overdue} href={L("overdue", r.s.id)} /></td>
                <td><NumLink n={r.due_soon} href={L("due_soon", r.s.id)} /></td>
                <td><NumLink n={r.missing} href={L("missing", r.s.id)} /></td>
                <td><NumLink n={r.faults} href={L("faults", r.s.id)} /></td>
                <td><NumLink n={r.gaps} href={L("gaps", r.s.id)} /></td>
                <td>{r.lastCount ? fmtDate(r.lastCount) : <Badge tone="orange">לא הוגשה</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
