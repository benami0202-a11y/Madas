"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/format";
import { back, failIf, isUuid, str } from "./util";

export async function startCount(siteId: string) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  const { data: prof } = await supabase.from("profiles").select("full_name").eq("id", u.user!.id).single();
  const { data, error } = await supabase.from("counts")
    .insert({ site_id: siteId, counted_by: u.user!.id, counted_by_name: prof?.full_name ?? "" }).select("id").single();
  failIf(error, `/sites/${siteId}/count`);
  redirect(`/sites/${siteId}/count/${data!.id}`);
}

export type DraftPayload = {
  lines: { equipment_type_id: string; location: string; counted_qty: number | null; note: string }[];
  checks: { unit_id: string; found: boolean | null; note: string }[];
  counted_by_name?: string;
  notes?: string;
};

/** Saves the draft. Returns an error message instead of throwing (called from the count screen). */
export async function saveCountDraft(countId: string, payload: DraftPayload): Promise<{ error?: string; savedAt?: string }> {
  if (!isUuid(countId)) return { error: "מזהה ספירה לא תקין" };
  const supabase = await createClient();
  for (const l of payload.lines) {
    if (l.counted_qty !== null && (!Number.isInteger(l.counted_qty) || l.counted_qty < 0)) return { error: "כמות חייבת להיות מספר שלם 0 ומעלה" };
  }
  const lines = payload.lines.map((l) => ({ count_id: countId, equipment_type_id: l.equipment_type_id, location: l.location ?? "", counted_qty: l.counted_qty, note: l.note ?? "" }));
  if (lines.length) {
    const { error } = await supabase.from("count_lines").upsert(lines);
    if (error) return { error: errMsg(error) };
  }
  const checks = payload.checks.map((c) => ({ count_id: countId, unit_id: c.unit_id, found: c.found, note: c.note ?? "" }));
  if (checks.length) {
    const { error } = await supabase.from("count_unit_checks").upsert(checks);
    if (error) return { error: errMsg(error) };
  }
  const upd: Record<string, string> = {};
  if (payload.counted_by_name !== undefined) upd.counted_by_name = payload.counted_by_name;
  if (payload.notes !== undefined) upd.notes = payload.notes;
  if (Object.keys(upd).length) {
    const { error, data } = await supabase.from("counts").update(upd).eq("id", countId).select("id");
    if (error) return { error: errMsg(error) };
    if (!data?.length) return { error: "הספירה אינה טיוטה או שאין הרשאה" };
  }
  return { savedAt: new Date().toISOString() };
}

export async function submitCount(countId: string, siteId: string, payload: DraftPayload): Promise<{ error?: string }> {
  const saved = await saveCountDraft(countId, payload);
  if (saved.error) return saved;
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_count", { p_count: countId, p_counted_by_name: payload.counted_by_name ?? "" });
  if (error) return { error: errMsg(error) };
  revalidatePath(`/sites/${siteId}`);
  return {};
}

export async function applyAdjustment(fd: FormData) {
  const siteId = str(fd, "site_id"), countId = str(fd, "count_id");
  const path = `/sites/${siteId}/count/${countId}`;
  const supabase = await createClient();
  const { error } = await supabase.rpc("apply_count_adjustment", {
    p_count: countId, p_type: str(fd, "type_id"), p_location: str(fd, "location"), p_reason: str(fd, "reason"),
  });
  failIf(error, path);
  back(path, "ok", "ההתאמה נרשמה ביומן התנועות");
}

export async function deleteDraft(fd: FormData) {
  const siteId = str(fd, "site_id");
  const supabase = await createClient();
  const { error } = await supabase.from("counts").delete().eq("id", str(fd, "count_id")).eq("status", "draft");
  failIf(error, `/sites/${siteId}/count`);
  back(`/sites/${siteId}/count`, "ok", "הטיוטה נמחקה");
}
