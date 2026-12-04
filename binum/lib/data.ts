import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cache } from "react";
import { signPaths } from "./images";
import { getLocale } from "./i18n/server";
import { localName } from "./i18n/translate";
import { createClient } from "./supabase/server";

export type CatalogType = {
  id: string; catalog_no: number | null; name: string; category_id: string; unit_label: string;
  tracking: "individual" | "quantity"; inspection_required: "yes" | "no" | "unknown";
  image_path: string | null; image_source_url: string | null; image_is_illustration: boolean;
  status: "approved" | "pending" | "rejected"; proposed_site_id: string | null; sort_order: number; active: boolean;
  name_i18n: Record<string, string> | null;
  imageUrl?: string;
  /** name in the user's language */
  label: string;
};
export type Category = { id: string; name: string; sort_order: number; name_i18n: Record<string, string> | null; label: string };

/** Catalog visible to the user (approved + pending proposals of their sites), with signed image URLs. */
export async function getCatalog(supabase: SupabaseClient, opts: { siteId?: string; includeInactive?: boolean } = {}) {
  const [{ data: cats }, { data: types }] = await Promise.all([
    supabase.from("categories").select("*").order("sort_order"),
    supabase.from("equipment_types").select("*").neq("status", "rejected").order("sort_order").order("name"),
  ]);
  let list = (types ?? []) as CatalogType[];
  if (!opts.includeInactive) list = list.filter((t) => t.active);
  if (opts.siteId) list = list.filter((t) => t.status === "approved" || t.proposed_site_id === opts.siteId);
  const urls = await signPaths(supabase, "catalog", list.map((t) => t.image_path));
  const locale = await getLocale();
  for (const t of list) { t.imageUrl = t.image_path ? urls.get(t.image_path) : undefined; t.label = localName(locale, t); }
  const categories = ((cats ?? []) as Category[]).map((c) => ({ ...c, label: localName(locale, c) }));
  return { categories, types: list };
}

export type UnitRow = {
  id: string; code: string; equipment_type_id: string; site_id: string; location: string; ownership: string;
  owner_name: string; model: string; serial_number: string; received_at: string | null; lifecycle: string;
  condition: string; notes: string; photo_path: string | null; type_name: string; tracking: string;
  inspection_required: string; last_inspected_at: string | null; last_result: string | null;
  last_inspector_name: string | null; last_inspector_role: string | null; next_due: string | null;
  inspection_status: string; available: boolean; open_faults: number; created_at: string; next_inspection_override: string | null;
  last_repair_at: string | null; last_check_at: string | null; last_check_result: string | null; last_check_by: string | null;
  routine_status: "checked" | "overdue" | "never";
};

export async function getSiteStock(supabase: SupabaseClient, siteId: string) {
  const [{ data: units }, { data: balances }] = await Promise.all([
    supabase.from("v_units").select("*").eq("site_id", siteId).eq("lifecycle", "active").order("code"),
    supabase.from("stock_balances").select("*").eq("site_id", siteId),
  ]);
  return {
    units: (units ?? []) as UnitRow[],
    balances: (balances ?? []) as { site_id: string; equipment_type_id: string; location: string; quantity: number }[],
  };
}

/** id → equipment type name in the user's language (for rows that only carry the Hebrew type_name). */
export const getTypeLabels = cache(async () => {
  const supabase = await createClient();
  const locale = await getLocale();
  const { data } = await supabase.from("equipment_types").select("id, name, name_i18n");
  return new Map((data ?? []).map((t) => [t.id as string, localName(locale, t)]));
});
