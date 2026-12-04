import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { type Filters, inTransit, isMissing, loadBalances, loadUnits, missingDocUnits, openFaults } from "./metrics";
import { CONDITION, FAULT_STATUS, INSPECTION_STATUS, OWNERSHIP, RESULT, ROUTINE_STATUS, TRANSFER_STATUS, fmtDate, fmtDateTime } from "./format";
import { LOCALES, type Locale } from "./i18n/config";
import { localName, makeT } from "./i18n/translate";

export type Section = { title: string; columns: string[]; rows: (string | number)[][]; widths?: number[] };
export type Report = { title: string; subtitle: string; sections: Section[]; dir?: "rtl" | "ltr"; noData?: string };

export const REPORTS: Record<string, { label: string; needsManagement?: boolean }> = {
  site_inventory: { label: "מלאי לפי אתר" },
  company_inventory: { label: "מלאי מרוכז (כל האתרים)", needsManagement: true },
  routine: { label: "בדיקות שוטפות ותיקונים" },
  faulty: { label: "ציוד לא תקין ותקלות פתוחות" },
  inspections: { label: "בדיקות ומסמכים חסרים" },
  transfers: { label: "יומן העברות" },
};

type Named = { name: string; name_i18n?: Record<string, string> | null } | null | undefined;

/** All data is read as the requesting user, so RLS limits every report exactly like the screens. */
export async function buildReport(supabase: SupabaseClient, kind: string, f: Filters, siteNames: Map<string, string>, locale: Locale = "he"): Promise<Report> {
  const t = makeT(locale);
  const ln = (r: Named) => localName(locale, r);
  const L = (m: Record<string, { label: string }>, k: string | null | undefined) => (k && m[k] ? t(m[k].label) : "—");
  const site = (id: string) => siteNames.get(id) ?? "—";
  const scope = f.site ? site(f.site) : t("כל האתרים המורשים");
  const stamp = `${t("הופק")} ${fmtDateTime(new Date())}`;
  const base = { dir: LOCALES[locale].dir, noData: t("אין נתונים") };
  const typeNames = async () => {
    const { data } = await supabase.from("equipment_types").select("id, name, name_i18n");
    const m = new Map((data ?? []).map((x) => [x.id as string, ln(x)]));
    return (id: string, fallback: string) => m.get(id) ?? fallback;
  };

  if (kind === "site_inventory") {
    const [units, bal, tn] = await Promise.all([loadUnits(supabase, f), loadBalances(supabase, f), typeNames()]);
    return {
      ...base, title: t("מלאי לפי אתר"), subtitle: `${scope} · ${stamp}`,
      sections: [
        {
          title: t("יחידות במעקב פרטני ({n}). כל שורה היא יחידה אחת", { n: units.length }),
          columns: ["מזהה", "פריט", "אתר", "מיקום", "בעלות", "מס׳ סידורי", "מצב", "בדיקה", "בדיקה הבאה", "בדיקה שוטפת", "תיקון אחרון"].map((c) => t(c)),
          widths: [9, 13, 11, 8, 6, 9, 8, 10, 8, 10, 8],
          rows: units.map((u) => [u.code, tn(u.equipment_type_id, u.type_name), site(u.site_id), u.location, t(OWNERSHIP[u.ownership] ?? ""), u.serial_number, L(CONDITION, u.condition), L(INSPECTION_STATUS, u.inspection_status), fmtDate(u.next_due), `${L(ROUTINE_STATUS, u.routine_status)} ${fmtDate(u.last_check_at)}`.replace(/ —$/, ""), fmtDate(u.last_repair_at)]),
        },
        {
          title: t("ציוד במעקב כמותי ({n} שורות)", { n: bal.length }),
          columns: ["פריט", "אתר", "מיקום", "כמות", "יחידה"].map((c) => t(c)),
          widths: [30, 25, 20, 10, 15],
          rows: bal.map((b) => [ln(b.equipment_type), site(b.site_id), b.location, b.quantity, t(b.equipment_type.unit_label)]),
        },
      ],
    };
  }

  if (kind === "company_inventory") {
    const [{ data }, tn] = await Promise.all([supabase.from("v_type_site_stock").select("*").order("type_name"), typeNames()]);
    const rows = (data ?? []).filter((r) => !f.site || r.site_id === f.site);
    const byType = new Map<string, { name: string; tracking: string; on: number; av: number; un: number; tr: number }>();
    for (const r of rows) {
      const x = byType.get(r.equipment_type_id) ?? { name: tn(r.equipment_type_id, r.type_name), tracking: r.tracking, on: 0, av: 0, un: 0, tr: 0 };
      x.on += r.on_site_qty; x.av += r.available_qty; x.un += r.unavailable_qty; x.tr += r.in_transit_to_site_qty;
      byType.set(r.equipment_type_id, x);
    }
    return {
      ...base, title: t("מלאי מרוכז"), subtitle: `${scope} · ${stamp} · ${t("ציוד בהעברה מוצג בנפרד ואינו נכלל ב״סה״כ באתרים״")}`,
      sections: [
        { title: t("סיכום לפי סוג ציוד"), columns: ["סוג ציוד", "סוג מעקב", "סה״כ באתרים", "זמין", "לא זמין", "בהעברה"].map((c) => t(c)), widths: [34, 14, 13, 13, 13, 13],
          rows: [...byType.values()].map((x) => [x.name, x.tracking === "individual" ? t("פרטני") : t("כמותי"), x.on, x.av, x.un, x.tr]) },
        { title: t("פירוט לפי אתר"), columns: ["סוג ציוד", "אתר", "באתר", "זמין", "לא זמין", "בדרך לאתר"].map((c) => t(c)), widths: [30, 25, 11, 11, 11, 12],
          rows: rows.map((r) => [tn(r.equipment_type_id, r.type_name), r.site_name, r.on_site_qty, r.available_qty, r.unavailable_qty, r.in_transit_to_site_qty]) },
      ],
    };
  }

  if (kind === "routine") {
    const [units, tn] = await Promise.all([loadUnits(supabase, f), typeNames()]);
    let q = supabase.from("site_checks").select("id, site_id, check_date, checked_by_name, submitted_at, items:site_check_items(result)")
      .eq("status", "submitted").order("check_date", { ascending: false }).limit(2000);
    if (f.site) q = q.eq("site_id", f.site);
    if (f.from) q = q.gte("check_date", f.from);
    if (f.to) q = q.lte("check_date", f.to);
    const { data: checks } = await q;
    let fq = supabase.from("faults").select("reported_at, repaired_at, closed_at, description, repair_notes, site_id, unit:units(code, equipment_type_id, equipment_type:equipment_types(name, name_i18n))")
      .not("repaired_at", "is", null).order("repaired_at", { ascending: false }).limit(5000);
    if (f.site) fq = fq.eq("site_id", f.site);
    if (f.from) fq = fq.gte("repaired_at", f.from);
    if (f.to) fq = fq.lte("repaired_at", f.to);
    const { data: repairs } = await fq;
    const notChecked = units.filter((u) => u.routine_status !== "checked");
    return {
      ...base, title: t("בדיקות שוטפות ותיקונים"), subtitle: `${scope} · ${stamp}`,
      sections: [
        { title: t("יחידות שלא נבדקו בבדיקה השוטפת בתקופה ({n})", { n: notChecked.length }), columns: ["מזהה", "פריט", "אתר", "מיקום", "סטטוס", "בדיקה שוטפת אחרונה", "בודק"].map((c) => t(c)), widths: [12, 20, 18, 12, 14, 13, 11],
          rows: notChecked.map((u) => [u.code, tn(u.equipment_type_id, u.type_name), site(u.site_id), u.location, L(ROUTINE_STATUS, u.routine_status), fmtDate(u.last_check_at), u.last_check_by ?? "—"]) },
        { title: t("בדיקות שוטפות שהוגשו ({n})", { n: checks?.length ?? 0 }), columns: ["תאריך", "אתר", "בודק", "תקין", "לא תקין", "לא נבדק"].map((c) => t(c)), widths: [15, 25, 24, 12, 12, 12],
          rows: (checks ?? []).map((c) => {
            const it = (c.items ?? []) as { result: string | null }[];
            return [fmtDate(c.check_date), site(c.site_id), c.checked_by_name || "—", it.filter((i) => i.result === "ok").length, it.filter((i) => i.result === "not_ok").length, it.filter((i) => !i.result).length];
          }) },
        { title: t("תיקונים ({n})", { n: repairs?.length ?? 0 }), columns: ["תאריך תיקון", "מזהה", "פריט", "אתר", "תקלה", "תיעוד התיקון", "דווחה", "נסגרה"].map((c) => t(c)), widths: [10, 10, 14, 13, 18, 17, 9, 9],
          rows: ((repairs ?? []) as unknown as { reported_at: string; repaired_at: string; closed_at: string | null; description: string; repair_notes: string; site_id: string; unit: { code: string; equipment_type: Named } | null }[])
            .map((r) => [fmtDate(r.repaired_at), r.unit?.code ?? "", ln(r.unit?.equipment_type), site(r.site_id), r.description, r.repair_notes, fmtDate(r.reported_at), fmtDate(r.closed_at)]) },
      ],
    };
  }

  if (kind === "faulty") {
    const [units, faults, tn] = await Promise.all([loadUnits(supabase, f), openFaults(supabase, f), typeNames()]);
    const bad = units.filter((u) => !u.available);
    return {
      ...base, title: t("ציוד לא תקין"), subtitle: `${scope} · ${stamp}`,
      sections: [
        { title: t("ציוד לא זמין לשימוש ({n})", { n: bad.length }), columns: ["מזהה", "פריט", "אתר", "מיקום", "מצב", "בדיקה אחרונה", "תוצאה"].map((c) => t(c)), widths: [12, 20, 18, 12, 14, 12, 12],
          rows: bad.map((u) => [u.code, tn(u.equipment_type_id, u.type_name), site(u.site_id), u.location, L(CONDITION, u.condition), fmtDate(u.last_inspected_at), L(RESULT, u.last_result)]) },
        { title: t("תקלות פתוחות ({n})", { n: faults.length }), columns: ["תאריך", "מזהה", "פריט", "אתר", "תיאור", "אחראי", "סטטוס"].map((c) => t(c)), widths: [9, 11, 15, 14, 27, 12, 12],
          rows: faults.map((x) => [fmtDate(x.reported_at), x.unit?.code ?? "", ln(x.unit?.equipment_type), site(x.site_id), x.description, x.responsible, L(FAULT_STATUS, x.status)]) },
      ],
    };
  }

  if (kind === "inspections") {
    const [units, tn] = await Promise.all([loadUnits(supabase, f), typeNames()]);
    const md = await missingDocUnits(supabase, units);
    const attention = units.filter((u) => ["overdue", "due_soon", "failed"].includes(u.inspection_status) || isMissing(u.inspection_status));
    const docs = units.filter((u) => u.last_inspection_id && md.has(u.last_inspection_id));
    return {
      ...base, title: t("בדיקות ומסמכים חסרים"), subtitle: `${scope} · ${stamp}`,
      sections: [
        { title: t("פריטים הדורשים טיפול בבדיקה ({n})", { n: attention.length }), columns: ["מזהה", "פריט", "אתר", "סטטוס בדיקה", "בדיקה אחרונה", "בודק", "בדיקה הבאה"].map((c) => t(c)), widths: [11, 18, 16, 20, 11, 13, 11],
          rows: attention.map((u) => [u.code, tn(u.equipment_type_id, u.type_name), site(u.site_id), L(INSPECTION_STATUS, u.inspection_status), fmtDate(u.last_inspected_at), u.last_inspector_name ?? "—", fmtDate(u.next_due)]) },
        { title: t("חסרה תעודת בדיקה לבדיקה האחרונה ({n})", { n: docs.length }), columns: ["מזהה", "פריט", "אתר", "בדיקה אחרונה", "בודק"].map((c) => t(c)), widths: [15, 25, 25, 15, 20],
          rows: docs.map((u) => [u.code, tn(u.equipment_type_id, u.type_name), site(u.site_id), fmtDate(u.last_inspected_at), u.last_inspector_name ?? "—"]) },
      ],
    };
  }

  if (kind === "transfers") {
    let q = supabase.from("transfers").select("*, lines:transfer_lines(quantity, unit_id, unit:units(code), equipment_type:equipment_types(name, name_i18n))").order("shipped_at", { ascending: false }).limit(5000);
    if (f.site) q = q.or(`from_site_id.eq.${f.site},to_site_id.eq.${f.site}`);
    if (f.from) q = q.gte("shipped_at", f.from);
    if (f.to) q = q.lte("shipped_at", f.to + "T23:59:59");
    const { data } = await q;
    const transit = await inTransit(supabase, f);
    const rows = (data ?? []).flatMap((tr) => tr.lines.map((l: { quantity: number; unit_id: string | null; unit: { code: string } | null; equipment_type: Named }) =>
      [fmtDateTime(tr.shipped_at), site(tr.from_site_id), site(tr.to_site_id), ln(l.equipment_type), l.unit_id ? l.unit?.code ?? "" : "—", l.unit_id ? 1 : l.quantity, L(TRANSFER_STATUS, tr.status), fmtDateTime(tr.received_at)]));
    return {
      ...base, title: t("יומן העברות"), subtitle: `${scope} · ${stamp} · ${t("כרגע בהעברה: {n} שורות", { n: transit.length })}`,
      sections: [{ title: t("העברות ({n} שורות)", { n: rows.length }), columns: ["יצא", "מאתר", "לאתר", "פריט", "מזהה", "כמות", "סטטוס", "התקבל"].map((c) => t(c)), widths: [13, 15, 15, 17, 11, 6, 9, 14], rows }],
    };
  }
  throw new Error("דוח לא מוכר");
}


