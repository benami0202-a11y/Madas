import Link from "next/link";
import { requireSite } from "@/lib/auth";
import { getSiteStock } from "@/lib/data";
import { Empty, PageHeader, StatusBadge } from "@/components/ui";
import { INSPECTION_STATUS, fmtDate } from "@/lib/format";

const ORDER = ["overdue", "failed", "requires_inspection", "due_soon", "passed_next_unknown", "requirement_unknown", "passed", "not_applicable"];

export default async function InspectionsPage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<{ status?: string }> }) {
  const { siteId } = await params;
  const sp = await searchParams;
  const { site, supabase } = await requireSite(siteId);
  const { units } = await getSiteStock(supabase, siteId);
  const counts = Object.fromEntries(ORDER.map((s) => [s, units.filter((u) => u.inspection_status === s).length]));
  const list = units.filter((u) => !sp.status || u.inspection_status === sp.status)
    .sort((a, b) => ORDER.indexOf(a.inspection_status) - ORDER.indexOf(b.inspection_status) || (a.next_due ?? "9").localeCompare(b.next_due ?? "9"));
  return (
    <>
      <PageHeader title="בדיקות תקינות" subtitle={site.name} back={`/sites/${siteId}`} />
      <div className="flex flex-wrap gap-2 mb-3 text-sm">
        <Link href={`/sites/${siteId}/inspections`} className={`rounded-full px-3 py-1.5 border ${!sp.status ? "bg-brand-600 text-white" : "bg-white"}`}>הכל ({units.length})</Link>
        {ORDER.map((s) => counts[s] > 0 && (
          <Link key={s} href={`/sites/${siteId}/inspections?status=${s}`} className={`rounded-full px-3 py-1.5 border ${sp.status === s ? "bg-brand-600 text-white" : "bg-white"}`}>{INSPECTION_STATUS[s].label} ({counts[s]})</Link>
        ))}
      </div>
      {!list.length && <Empty>אין פריטים.</Empty>}
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>פריט</th><th>מזהה</th><th>סטטוס בדיקה</th><th>בדיקה אחרונה</th><th>בדיקה הבאה</th></tr></thead>
          <tbody>
            {list.map((u) => (
              <tr key={u.id}>
                <td>{u.type_name}</td>
                <td><Link className="link font-mono" href={`/units/${u.id}`}>{u.code}</Link></td>
                <td><StatusBadge map={INSPECTION_STATUS} value={u.inspection_status} /></td>
                <td>{fmtDate(u.last_inspected_at)}</td>
                <td>{fmtDate(u.next_due)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
