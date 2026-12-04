import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { UnitRow } from "./data";

export type Filters = { site?: string; type?: string; ownership?: string; condition?: string; from?: string; to?: string; cat?: string };

export const METRICS: Record<string, string> = {
  units: "יחידות פרטניות באתר",
  quantity: "ציוד כמותי (יתרות)",
  unavailable: "ציוד לא זמין",
  overdue: "בדיקות באיחור",
  due_soon: "בדיקות מתקרבות",
  missing: "חסר מידע / דורש בדיקה",
  faults: "תקלות פתוחות",
  gaps: "פערי מלאי בספירה האחרונה",
  in_transit: "ציוד בהעברה",
  missing_docs: "מסמכים חסרים",
  routine: "לא נבדקו בבדיקה השוטפת",
};

export function filtersFrom(sp: Record<string, string | undefined>): Filters {
  const f: Filters = {};
  for (const k of ["site", "type", "ownership", "condition", "from", "to", "cat"] as const) if (sp[k]) f[k] = sp[k];
  return f;
}
export function qsOf(f: Filters, extra: Record<string, string> = {}) {
  const p = new URLSearchParams();
  Object.entries({ ...f, ...extra }).forEach(([k, v]) => v && p.set(k, v));
  return p.toString();
}

/** Active units visible to the caller (RLS), with dashboard filters applied. */
export async function loadUnits(supabase: SupabaseClient, f: Filters) {
  let q = supabase.from("v_units").select("*").eq("lifecycle", "active");
  if (f.site) q = q.eq("site_id", f.site);
  if (f.type) q = q.eq("equipment_type_id", f.type);
  if (f.cat) q = q.eq("category_id", f.cat);
  if (f.ownership) q = q.eq("ownership", f.ownership);
  if (f.condition === "unavailable") q = q.eq("available", false);
  if (f.condition === "available") q = q.eq("available", true);
  if (f.from) q = q.gte("received_at", f.from);
  if (f.to) q = q.lte("received_at", f.to);
  const { data, error } = await q.order("code").limit(20000);
  if (error) throw error;
  return (data ?? []) as (UnitRow & { category_id: string; requires_certificate: boolean | null; last_inspection_id: string | null })[];
}

export async function loadBalances(supabase: SupabaseClient, f: Filters) {
  if (f.ownership || f.condition === "unavailable") return []; // quantity stock has no ownership/condition per item
  let q = supabase.from("stock_balances").select("*, equipment_type:equipment_types(name, name_i18n, category_id, unit_label)").gt("quantity", 0);
  if (f.site) q = q.eq("site_id", f.site);
  if (f.type) q = q.eq("equipment_type_id", f.type);
  const { data } = await q.limit(20000);
  return (data ?? []).filter((b) => !f.cat || b.equipment_type?.category_id === f.cat) as {
    site_id: string; equipment_type_id: string; location: string; quantity: number; updated_at: string;
    equipment_type: { name: string; category_id: string; unit_label: string };
  }[];
}

export const isMissing = (s: string) => ["requires_inspection", "requirement_unknown", "passed_next_unknown"].includes(s);

/** Units whose latest inspection needs a certificate (per rule) and has none attached. */
export async function missingDocUnits(supabase: SupabaseClient, units: { last_inspection_id: string | null; requires_certificate: boolean | null }[]) {
  const need = units.filter((u) => u.requires_certificate && u.last_inspection_id);
  if (!need.length) return new Set<string>();
  const ids = need.map((u) => u.last_inspection_id!);
  const have = new Set<string>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await supabase.from("documents").select("inspection_id").in("inspection_id", ids.slice(i, i + 300));
    (data ?? []).forEach((d) => have.add(d.inspection_id));
  }
  return new Set(need.filter((u) => !have.has(u.last_inspection_id!)).map((u) => u.last_inspection_id!));
}

export async function openFaults(supabase: SupabaseClient, f: Filters) {
  let q = supabase.from("faults").select("*, unit:units(code, ownership, equipment_type_id, equipment_type:equipment_types(name, name_i18n, category_id))").neq("status", "closed").order("reported_at");
  if (f.site) q = q.eq("site_id", f.site);
  if (f.from) q = q.gte("reported_at", f.from);
  if (f.to) q = q.lte("reported_at", f.to);
  const { data } = await q;
  return (data ?? []).filter((x) =>
    (!f.type || x.unit?.equipment_type_id === f.type) && (!f.ownership || x.unit?.ownership === f.ownership) &&
    (!f.cat || x.unit?.equipment_type?.category_id === f.cat));
}

/** Gap lines of the latest submitted count of each visible site. */
export async function latestCountGaps(supabase: SupabaseClient, f: Filters) {
  let q = supabase.from("counts").select("id, site_id, submitted_at, counted_by_name").eq("status", "submitted").order("submitted_at", { ascending: false });
  if (f.site) q = q.eq("site_id", f.site);
  const { data: counts } = await q.limit(2000);
  const latest = new Map<string, { id: string; site_id: string; submitted_at: string; counted_by_name: string }>();
  for (const c of counts ?? []) if (!latest.has(c.site_id)) latest.set(c.site_id, c);
  const ids = [...latest.values()].map((c) => c.id);
  if (!ids.length) return [];
  const { data: lines } = await supabase.from("count_lines").select("*, equipment_type:equipment_types(name, name_i18n, category_id)").in("count_id", ids).not("counted_qty", "is", null);
  const byId = new Map([...latest.values()].map((c) => [c.id, c]));
  return (lines ?? [])
    .filter((l) => l.counted_qty !== l.system_qty_at_submit && !l.adjusted)
    .filter((l) => (!f.type || l.equipment_type_id === f.type) && (!f.cat || l.equipment_type?.category_id === f.cat))
    .map((l) => ({ ...l, count: byId.get(l.count_id)! }));
}

export async function inTransit(supabase: SupabaseClient, f: Filters) {
  const { data } = await supabase.from("transfers")
    .select("*, lines:transfer_lines(quantity, unit_id, equipment_type_id, unit:units(code, ownership), equipment_type:equipment_types(name, name_i18n, category_id))")
    .in("status", ["shipped", "in_transit"]).order("shipped_at");
  return (data ?? [])
    .filter((t) => !f.site || t.from_site_id === f.site || t.to_site_id === f.site)
    .flatMap((t) => t.lines.map((l: Record<string, unknown>) => ({ ...l, transfer: t })))
    .filter((l: { equipment_type_id: string; equipment_type: { category_id: string } | null; unit: { ownership: string } | null }) =>
      (!f.type || l.equipment_type_id === f.type) && (!f.cat || l.equipment_type?.category_id === f.cat) && (!f.ownership || l.unit?.ownership === f.ownership));
}
