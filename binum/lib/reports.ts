import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { type Filters, inTransit, isMissing, loadBalances, loadUnits, missingDocUnits, openFaults } from "./metrics";
import { CONDITION, FAULT_STATUS, INSPECTION_STATUS, OWNERSHIP, RESULT, TRANSFER_STATUS, fmtDate, fmtDateTime } from "./format";

export type Section = { title: string; columns: string[]; rows: (string | number)[][]; widths?: number[] };
export type Report = { title: string; subtitle: string; sections: Section[] };

export const REPORTS: Record<string, { label: string; needsManagement?: boolean }> = {
  site_inventory: { label: "מלאי לפי אתר" },
  company_inventory: { label: "מלאי מרוכז (כל האתרים)", needsManagement: true },
  faulty: { label: "ציוד לא תקין ותקלות פתוחות" },
  inspections: { label: "בדיקות ומסמכים חסרים" },
  transfers: { label: "יומן העברות" },
};

/** All data is read as the requesting user, so RLS limits every report exactly like the screens. */
export async function buildReport(supabase: SupabaseClient, kind: string, f: Filters, siteNames: Map<string, string>): Promise<Report> {
  const site = (id: string) => siteNames.get(id) ?? "—";
  const scope = f.site ? site(f.site) : "כל האתרים המורשים";
  const stamp = `הופק ${fmtDateTime(new Date())}`;

  if (kind === "site_inventory") {
    const [units, bal] = await Promise.all([loadUnits(supabase, f), loadBalances(supabase, f)]);
    return {
      title: "מלאי לפי אתר", subtitle: `${scope} · ${stamp}`,
      sections: [
        {
          title: `יחידות במעקב פרטני (${units.length}). כל שורה היא יחידה אחת`,
          columns: ["מזהה", "פריט", "אתר", "מיקום", "בעלות", "דגם", "מס׳ סידורי", "קבלה", "מצב", "בדיקה", "בדיקה הבאה"],
          widths: [9, 13, 12, 8, 6, 9, 9, 8, 9, 9, 8],
          rows: units.map((u) => [u.code, u.type_name, site(u.site_id), u.location, OWNERSHIP[u.ownership], u.model, u.serial_number, fmtDate(u.received_at), CONDITION[u.condition]?.label, INSPECTION_STATUS[u.inspection_status]?.label, fmtDate(u.next_due)]),
        },
        {
          title: `ציוד במעקב כמותי (${bal.length} שורות)`,
          columns: ["פריט", "אתר", "מיקום", "כמות", "יחידה"],
          widths: [30, 25, 20, 10, 15],
          rows: bal.map((b) => [b.equipment_type.name, site(b.site_id), b.location, b.quantity, b.equipment_type.unit_label]),
        },
      ],
    };
  }

  if (kind === "company_inventory") {
    const { data } = await supabase.from("v_type_site_stock").select("*").order("type_name");
    const rows = (data ?? []).filter((r) => !f.site || r.site_id === f.site);
    const byType = new Map<string, { name: string; tracking: string; on: number; av: number; un: number; tr: number }>();
    for (const r of rows) {
      const x = byType.get(r.equipment_type_id) ?? { name: r.type_name, tracking: r.tracking, on: 0, av: 0, un: 0, tr: 0 };
      x.on += r.on_site_qty; x.av += r.available_qty; x.un += r.unavailable_qty; x.tr += r.in_transit_to_site_qty;
      byType.set(r.equipment_type_id, x);
    }
    return {
      title: "מלאי מרוכז", subtitle: `${scope} · ${stamp} · ציוד בהעברה מוצג בנפרד ואינו נכלל ב״סה״כ באתרים״`,
      sections: [
        { title: "סיכום לפי סוג ציוד", columns: ["סוג ציוד", "סוג מעקב", "סה״כ באתרים", "זמין", "לא זמין", "בהעברה"], widths: [34, 14, 13, 13, 13, 13],
          rows: [...byType.values()].map((x) => [x.name, x.tracking === "individual" ? "פרטני" : "כמותי", x.on, x.av, x.un, x.tr]) },
        { title: "פירוט לפי אתר", columns: ["סוג ציוד", "אתר", "באתר", "זמין", "לא זמין", "בדרך לאתר"], widths: [30, 25, 11, 11, 11, 12],
          rows: rows.map((r) => [r.type_name, r.site_name, r.on_site_qty, r.available_qty, r.unavailable_qty, r.in_transit_to_site_qty]) },
      ],
    };
  }

  if (kind === "faulty") {
    const [units, faults] = await Promise.all([loadUnits(supabase, f), openFaults(supabase, f)]);
    const bad = units.filter((u) => !u.available);
    return {
      title: "ציוד לא תקין", subtitle: `${scope} · ${stamp}`,
      sections: [
        { title: `ציוד לא זמין לשימוש (${bad.length})`, columns: ["מזהה", "פריט", "אתר", "מיקום", "מצב", "בדיקה אחרונה", "תוצאה"], widths: [12, 20, 18, 12, 14, 12, 12],
          rows: bad.map((u) => [u.code, u.type_name, site(u.site_id), u.location, CONDITION[u.condition]?.label, fmtDate(u.last_inspected_at), u.last_result ? RESULT[u.last_result].label : "—"]) },
        { title: `תקלות פתוחות (${faults.length})`, columns: ["תאריך", "מזהה", "פריט", "אתר", "תיאור", "אחראי", "סטטוס"], widths: [9, 11, 15, 14, 27, 12, 12],
          rows: faults.map((x) => [fmtDate(x.reported_at), x.unit?.code ?? "", x.unit?.equipment_type?.name ?? "", site(x.site_id), x.description, x.responsible, FAULT_STATUS[x.status]?.label]) },
      ],
    };
  }

  if (kind === "inspections") {
    const units = await loadUnits(supabase, f);
    const md = await missingDocUnits(supabase, units);
    const attention = units.filter((u) => ["overdue", "due_soon", "failed"].includes(u.inspection_status) || isMissing(u.inspection_status));
    const docs = units.filter((u) => u.last_inspection_id && md.has(u.last_inspection_id));
    return {
      title: "בדיקות ומסמכים חסרים", subtitle: `${scope} · ${stamp}`,
      sections: [
        { title: `פריטים הדורשים טיפול בבדיקה (${attention.length})`, columns: ["מזהה", "פריט", "אתר", "סטטוס בדיקה", "בדיקה אחרונה", "בודק", "בדיקה הבאה"], widths: [11, 18, 16, 20, 11, 13, 11],
          rows: attention.map((u) => [u.code, u.type_name, site(u.site_id), INSPECTION_STATUS[u.inspection_status]?.label, fmtDate(u.last_inspected_at), u.last_inspector_name ?? "—", fmtDate(u.next_due)]) },
        { title: `חסרה תעודת בדיקה לבדיקה האחרונה (${docs.length})`, columns: ["מזהה", "פריט", "אתר", "בדיקה אחרונה", "בודק"], widths: [15, 25, 25, 15, 20],
          rows: docs.map((u) => [u.code, u.type_name, site(u.site_id), fmtDate(u.last_inspected_at), u.last_inspector_name ?? "—"]) },
      ],
    };
  }

  if (kind === "transfers") {
    let q = supabase.from("transfers").select("*, lines:transfer_lines(quantity, unit_id, unit:units(code), equipment_type:equipment_types(name))").order("shipped_at", { ascending: false }).limit(5000);
    if (f.site) q = q.or(`from_site_id.eq.${f.site},to_site_id.eq.${f.site}`);
    if (f.from) q = q.gte("shipped_at", f.from);
    if (f.to) q = q.lte("shipped_at", f.to + "T23:59:59");
    const { data } = await q;
    const transit = await inTransit(supabase, f);
    const rows = (data ?? []).flatMap((t) => t.lines.map((l: { quantity: number; unit_id: string | null; unit: { code: string } | null; equipment_type: { name: string } | null }) =>
      [fmtDateTime(t.shipped_at), site(t.from_site_id), site(t.to_site_id), l.equipment_type?.name ?? "", l.unit_id ? l.unit?.code ?? "" : "—", l.unit_id ? 1 : l.quantity, TRANSFER_STATUS[t.status]?.label, fmtDateTime(t.received_at)]));
    return {
      title: "יומן העברות", subtitle: `${scope} · ${stamp} · כרגע בהעברה: ${transit.length} שורות`,
      sections: [{ title: `העברות (${rows.length} שורות)`, columns: ["יצא", "מאתר", "לאתר", "פריט", "מזהה", "כמות", "סטטוס", "התקבל"], widths: [13, 15, 15, 17, 11, 6, 9, 14], rows }],
    };
  }
  throw new Error("דוח לא מוכר");
}
