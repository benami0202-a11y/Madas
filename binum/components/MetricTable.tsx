import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { type Filters, inTransit, isMissing, latestCountGaps, loadBalances, loadUnits, missingDocUnits, openFaults } from "@/lib/metrics";
import { Empty, StatusBadge } from "@/components/ui";
import { CONDITION, FAULT_STATUS, INSPECTION_STATUS, OWNERSHIP, TRANSFER_STATUS, fmtDate, fmtDateTime } from "@/lib/format";

/** Renders the exact rows a dashboard number was computed from. Data comes through RLS. */
export async function MetricTable({ supabase, metric, f, siteNames }: { supabase: SupabaseClient; metric: string; f: Filters; siteNames: Map<string, string> }) {
  const site = (id: string) => siteNames.get(id) ?? "—";
  if (["units", "unavailable", "overdue", "due_soon", "missing", "missing_docs"].includes(metric)) {
    let units = await loadUnits(supabase, f);
    if (metric === "unavailable") units = units.filter((u) => !u.available);
    if (metric === "overdue" || metric === "due_soon") units = units.filter((u) => u.inspection_status === metric);
    if (metric === "missing") units = units.filter((u) => isMissing(u.inspection_status));
    if (metric === "missing_docs") { const m = await missingDocUnits(supabase, units); units = units.filter((u) => u.last_inspection_id && m.has(u.last_inspection_id)); }
    if (!units.length) return <Empty>אין פריטים.</Empty>;
    return (
      <div className="card overflow-x-auto"><div className="p-2 text-sm text-slate-600">{units.length} שורות</div>
        <table className="table">
          <thead><tr><th>מזהה</th><th>פריט</th><th>אתר</th><th>מיקום</th><th>בעלות</th><th>מצב</th><th>בדיקה</th><th>בדיקה הבאה</th><th>קבלה</th></tr></thead>
          <tbody>{units.map((u) => (
            <tr key={u.id}>
              <td><Link className="link font-mono" href={`/units/${u.id}`}>{u.code}</Link></td><td>{u.type_name}</td><td>{site(u.site_id)}</td><td>{u.location || "—"}</td>
              <td>{OWNERSHIP[u.ownership]}</td><td><StatusBadge map={CONDITION} value={u.condition} /></td><td><StatusBadge map={INSPECTION_STATUS} value={u.inspection_status} /></td>
              <td>{fmtDate(u.next_due)}</td><td>{fmtDate(u.received_at)}</td>
            </tr>))}</tbody>
        </table>
      </div>
    );
  }
  if (metric === "quantity") {
    const rows = await loadBalances(supabase, f);
    if (!rows.length) return <Empty>אין יתרות.</Empty>;
    return (
      <div className="card overflow-x-auto"><table className="table">
        <thead><tr><th>פריט</th><th>אתר</th><th>מיקום</th><th>כמות</th><th>עודכן</th></tr></thead>
        <tbody>{rows.map((b) => <tr key={b.site_id + b.equipment_type_id + b.location}><td>{b.equipment_type.name}</td><td><Link className="link" href={`/sites/${b.site_id}`}>{site(b.site_id)}</Link></td><td>{b.location || "—"}</td><td className="font-bold">{b.quantity} {b.equipment_type.unit_label}</td><td>{fmtDateTime(b.updated_at)}</td></tr>)}</tbody>
      </table></div>
    );
  }
  if (metric === "faults") {
    const rows = await openFaults(supabase, f);
    if (!rows.length) return <Empty>אין תקלות פתוחות.</Empty>;
    return (
      <div className="card overflow-x-auto"><table className="table">
        <thead><tr><th>תאריך</th><th>פריט</th><th>מזהה</th><th>אתר</th><th>תיאור</th><th>אחראי</th><th>סטטוס</th></tr></thead>
        <tbody>{rows.map((x) => <tr key={x.id}><td>{fmtDate(x.reported_at)}</td><td>{x.unit?.equipment_type?.name}</td><td><Link className="link font-mono" href={`/units/${x.unit_id}`}>{x.unit?.code}</Link></td><td>{site(x.site_id)}</td><td>{x.description}</td><td>{x.responsible || "—"}</td><td><StatusBadge map={FAULT_STATUS} value={x.status} /></td></tr>)}</tbody>
      </table></div>
    );
  }
  if (metric === "gaps") {
    const rows = await latestCountGaps(supabase, f);
    if (!rows.length) return <Empty>אין פערים פתוחים בספירות האחרונות.</Empty>;
    return (
      <div className="card overflow-x-auto"><table className="table">
        <thead><tr><th>אתר</th><th>פריט</th><th>מיקום</th><th>ביתרה</th><th>נספר</th><th>פער</th><th>ספירה</th></tr></thead>
        <tbody>{rows.map((l) => <tr key={l.count_id + l.equipment_type_id + l.location}><td>{site(l.count.site_id)}</td><td>{l.equipment_type?.name}</td><td>{l.location || "—"}</td><td>{l.system_qty_at_submit}</td><td>{l.counted_qty}</td><td className="font-bold">{l.counted_qty - l.system_qty_at_submit}</td>
          <td><Link className="link" href={`/sites/${l.count.site_id}/count/${l.count_id}`}>{fmtDate(l.count.submitted_at)} · {l.count.counted_by_name}</Link></td></tr>)}</tbody>
      </table></div>
    );
  }
  if (metric === "in_transit") {
    const rows = await inTransit(supabase, f);
    if (!rows.length) return <Empty>אין ציוד בהעברה.</Empty>;
    return (
      <div className="card overflow-x-auto"><table className="table">
        <thead><tr><th>פריט</th><th>מזהה / כמות</th><th>מאתר</th><th>לאתר</th><th>יצא</th><th>סטטוס</th></tr></thead>
        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
        <tbody>{rows.map((l: any, i: number) => <tr key={i}><td>{l.equipment_type?.name}</td><td>{l.unit_id ? <Link className="link font-mono" href={`/units/${l.unit_id}`}>{l.unit?.code}</Link> : `× ${l.quantity}`}</td>
          <td>{site(l.transfer.from_site_id)}</td><td>{site(l.transfer.to_site_id)}</td><td>{fmtDateTime(l.transfer.shipped_at)}</td><td><StatusBadge map={TRANSFER_STATUS} value={l.transfer.status} /></td></tr>)}</tbody>
      </table></div>
    );
  }
  return <Empty>מדד לא מוכר.</Empty>;
}
