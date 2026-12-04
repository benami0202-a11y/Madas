"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/format";
import { back, failIf, isUuid, str } from "./util";

export async function startCheck(siteId: string) {
  const supabase = await createClient();
  const { data: u } = await supabase.auth.getUser();
  const { data: prof } = await supabase.from("profiles").select("full_name").eq("id", u.user!.id).single();
  const { data, error } = await supabase.from("site_checks")
    .insert({ site_id: siteId, checked_by: u.user!.id, checked_by_name: prof?.full_name ?? "" }).select("id").single();
  failIf(error, `/sites/${siteId}/checks`);
  redirect(`/sites/${siteId}/checks/${data!.id}`);
}

export type CheckPayload = {
  items: { unit_id: string | null; equipment_type_id: string; result: "ok" | "not_ok" | null; note: string }[];
  checked_by_name?: string;
  check_date?: string;
};

export async function saveCheckDraft(checkId: string, payload: CheckPayload): Promise<{ error?: string; savedAt?: string }> {
  if (!isUuid(checkId)) return { error: "מזהה לא תקין" };
  const supabase = await createClient();
  // replace the draft's items (simple and idempotent; the draft belongs to one site)
  const { error: de } = await supabase.from("site_check_items").delete().eq("check_id", checkId);
  if (de) return { error: errMsg(de) };
  const rows = payload.items
    .filter((i) => i.result !== null || i.note.trim() !== "")
    .map((i) => ({ check_id: checkId, unit_id: i.unit_id, equipment_type_id: i.equipment_type_id, result: i.result, note: i.note ?? "" }));
  if (rows.length) {
    const { error } = await supabase.from("site_check_items").insert(rows);
    if (error) return { error: errMsg(error) };
  }
  const upd: Record<string, string> = {};
  if (payload.checked_by_name !== undefined) upd.checked_by_name = payload.checked_by_name;
  if (payload.check_date) upd.check_date = payload.check_date;
  if (Object.keys(upd).length) {
    const { data, error } = await supabase.from("site_checks").update(upd).eq("id", checkId).select("id");
    if (error) return { error: errMsg(error) };
    if (!data?.length) return { error: "הבדיקה אינה טיוטה או שאין הרשאה" };
  }
  return { savedAt: new Date().toISOString() };
}

export async function submitCheck(checkId: string, siteId: string, payload: CheckPayload): Promise<{ error?: string; faults?: number }> {
  const saved = await saveCheckDraft(checkId, payload);
  if (saved.error) return saved;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_site_check", { p_check: checkId, p_checked_by_name: payload.checked_by_name ?? "" });
  if (error) return { error: errMsg(error) };
  revalidatePath(`/sites/${siteId}`);
  return { faults: data ?? 0 };
}

export async function deleteCheckDraft(fd: FormData) {
  const siteId = str(fd, "site_id");
  const supabase = await createClient();
  const { error } = await supabase.from("site_checks").delete().eq("id", str(fd, "check_id")).eq("status", "draft");
  failIf(error, `/sites/${siteId}/checks`);
  back(`/sites/${siteId}/checks`, "ok", "הטיוטה נמחקה");
}
