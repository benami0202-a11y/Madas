import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { type Filters, inTransit, isMissing, latestCountGaps, loadBalances, loadUnits, missingDocUnits, openFaults } from "@/lib/metrics";
import { Empty, StatusBadge } from "@/components/ui";
import { ROUTINE_STATUS, CONDITION, FAULT_STATUS, INSPECTION_STATUS, OWNERSHIP, TRANSFER_STATUS, fmtDate, fmtDateTime } from "@/lib/format";
import { getLocale, getT } from "@/lib/i18n/server";
import { localName } from "@/lib/i18n/translate";
import { getTypeLabels } from "@/lib/data";

/** Renders the exact rows a dashboard number was computed from. Data comes through RLS. */
export async function MetricTable({ supabase, metric, f, siteNames }: { supabase: SupabaseClient; metric: string; f: Filters; siteNames: Map<string, string> }) {
  const t = await getT();
  const locale = await getLocale();
  const tl = await getTypeLabels();
  const ln = (r: { name: string; name_i18n?: Record<string, string> | null } | null | undefined) => localName(locale, r);
  const site = (id: string) => siteNames.get(id) ?? "—";
  if (["units", "unavailable", "overdue", "due_soon", "missing", "missing_docs", "routine"].includes(metric)) {
    let units = await loadUnits(supabase, f);
    if (metric === "unavailable") units = units.filter((u) => !u.available);
    if (metric === "overdue" || metric === "due_soon") units = units.filter((u) => u.inspection_status === metric);
    if (metric === "routine") units = units.filter((u) => u.routine_status !== "checked");
    if (metric === "missing") units = units.filter((u) => isMissing(u.inspection_status));
    if (metric === "missing_docs") { const m = await missingDocUnits(supabase, units); units = units.filter((u) => u.last_inspection_id && m.has(u.last_inspection_id)); }
    if (!units.length) return <Empty>{t("אין פריטים.")}</Empty>;
    return (
      <div className="card overflow-x-auto"><div className="p-2 text-sm text-slate-600">{units.length} {t("שורות")}</div>
        <table className="table">
          <thead><tr><th>{t("מזהה")}</th><th>{t("פריט")}</th><th>{t("אתר")}</th><th>{t("מיקום")}</th><th>{t("בעלות")}</th><th>{t("מצב")}</th><th>{t("בדיקה")}</th><th>{t("בדיקה הבאה")}</th><th>{t("בדיקה שוטפת")}</th><th>{t("תיקון אחרון")}</th><th>{t("קבלה")}</th></tr></thead>
          <tbody>{units.map((u) => (
            <tr key={u.id}>
              <td><Link className="link font-mono" href={`/units/${u.id}`}>{u.code}</Link></td><td>{tl.get(u.equipment_type_id) ?? u.type_name}</td><td>{site(u.site_id)}</td><td>{u.location || "—"}</td>
              <td>{t(OWNERSHIP[u.ownership])}</td><td><StatusBadge map={CONDITION} value={u.condition} /></td><td><StatusBadge map={INSPECTION_STATUS} value={u.inspection_status} /></td>
              <td>{fmtDate(u.next_due)}</td><td><StatusBadge map={ROUTINE_STATUS} value={u.routine_status} /> <span className="text-xs text-slate-500">{fmtDate(u.last_check_at)}</span></td><td>{fmtDate(u.last_repair_at)}</td><td>{fmtDate(u.received_at)}</td>
            </tr>))}</tbody>
        </table>
      </div>
    );
  }
  if (metric === "quantity") {
    const rows = await loadBalances(supabase, f);
    if (!rows.length) return <Empty>{t("אין יתרות.")}</Empty>;
    return (
      <div className="card overflow-x-auto"><table className="table">
        <thead><tr><th>{t("פריט")}</th><th>{t("אתר")}</th><th>{t("מיקום")}</th><th>{t("כמות")}</th><th>{t("עודכן")}</th></tr></thead>
        <tbody>{rows.map((b) => <tr key={b.site_id + b.equipment_type_id + b.location}><td>{ln(b.equipment_type)}</td><td><Link className="link" href={`/sites/${b.site_id}`}>{site(b.site_id)}</Link></td><td>{b.location || "—"}</td><td className="font-bold">{b.quantity} {t(b.equipment_type.unit_label)}</td><td>{fmtDateTime(b.updated_at)}</td></tr>)}</tbody>
      </table></div>
    );
  }
  if (metric === "faults") {
    const rows = await openFaults(supabase, f);
    if (!rows.length) return <Empty>{t("אין תקלות פתוחות.")}</Empty>;
    return (
      <div className="card overflow-x-auto"><table className="table">
        <thead><tr><th>{t("תאריך")}</th><th>{t("פריט")}</th><th>{t("מזהה")}</th><th>{t("אתר")}</th><th>{t("תיאור")}</th><th>{t("אחראי")}</th><th>{t("סטטוס")}</th></tr></thead>
        <tbody>{rows.map((x) => <tr key={x.id}><td>{fmtDate(x.reported_at)}</td><td>{ln(x.unit?.equipment_type)}</td><td><Link className="link font-mono" href={`/units/${x.unit_id}`}>{x.unit?.code}</Link></td><td>{site(x.site_id)}</td><td>{x.description}</td><td>{x.responsible || "—"}</td><td><StatusBadge map={FAULT_STATUS} value={x.status} /></td></tr>)}</tbody>
      </table></div>
    );
  }
  if (metric === "gaps") {
    const rows = await latestCountGaps(supabase, f);
    if (!rows.length) return <Empty>{t("אין פערים פתוחים בספירות האחרונות.")}</Empty>;
    return (
      <div className="card overflow-x-auto"><table className="table">
        <thead><tr><th>{t("אתר")}</th><th>{t("פריט")}</th><th>{t("מיקום")}</th><th>{t("ביתרה")}</th><th>{t("נספר")}</th><th>{t("פער")}</th><th>{t("ספירה")}</th></tr></thead>
        <tbody>{rows.map((l) => <tr key={l.count_id + l.equipment_type_id + l.location}><td>{site(l.count.site_id)}</td><td>{ln(l.equipment_type)}</td><td>{l.location || "—"}</td><td>{l.system_qty_at_submit}</td><td>{l.counted_qty}</td><td className="font-bold">{l.counted_qty - l.system_qty_at_submit}</td>
          <td><Link className="link" href={`/sites/${l.count.site_id}/count/${l.count_id}`}>{fmtDate(l.count.submitted_at)} · {l.count.counted_by_name}</Link></td></tr>)}</tbody>
      </table></div>
    );
  }
  if (metric === "in_transit") {
    const rows = await inTransit(supabase, f);
    if (!rows.length) return <Empty>{t("אין ציוד בהעברה.")}</Empty>;
    return (
      <div className="card overflow-x-auto"><table className="table">
        <thead><tr><th>{t("פריט")}</th><th>{t("מזהה / כמות")}</th><th>{t("מאתר")}</th><th>{t("לאתר")}</th><th>{t("יצא")}</th><th>{t("סטטוס")}</th></tr></thead>
        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
        <tbody>{rows.map((l: any, i: number) => <tr key={i}><td>{ln(l.equipment_type)}</td><td>{l.unit_id ? <Link className="link font-mono" href={`/units/${l.unit_id}`}>{l.unit?.code}</Link> : `× ${l.quantity}`}</td>
          <td>{site(l.transfer.from_site_id)}</td><td>{site(l.transfer.to_site_id)}</td><td>{fmtDateTime(l.transfer.shipped_at)}</td><td><StatusBadge map={TRANSFER_STATUS} value={l.transfer.status} /></td></tr>)}</tbody>
      </table></div>
    );
  }
  return <Empty>{t("מדד לא מוכר.")}</Empty>;
}
