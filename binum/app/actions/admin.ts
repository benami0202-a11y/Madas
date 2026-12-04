"use server";
import { randomUUID } from "node:crypto";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { back, failIf, int, str } from "./util";

const yes = (fd: FormData, k: string) => fd.get(k) === "on" || fd.get(k) === "true";

// ---------------------------------------------------------------- catalog
export async function saveType(fd: FormData) {
  await requireAdmin();
  const supabase = await createClient();
  const id = str(fd, "id");
  const path = "/admin/catalog";
  let image_path: string | undefined;
  const img = fd.get("image") as File | null;
  if (img && img.size) {
    const ext = (img.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    image_path = `base/${randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from("catalog").upload(image_path, img, { contentType: img.type });
    failIf(error, path);
  }
  const row: Record<string, unknown> = {
    name: str(fd, "name"), category_id: str(fd, "category_id"), unit_label: str(fd, "unit_label") || "יח׳",
    tracking: str(fd, "tracking"), inspection_required: str(fd, "inspection_required"),
    image_source_url: str(fd, "image_source_url") || null, active: yes(fd, "active"),
    image_is_illustration: yes(fd, "image_is_illustration"),
    name_i18n: Object.fromEntries((["en", "ar", "ru"] as const).map((l) => [l, str(fd, `name_${l}`)]).filter(([, v]) => v)),
  };
  if (image_path) row.image_path = image_path;
  if (yes(fd, "remove_image")) row.image_path = null;
  const { error } = id
    ? await supabase.from("equipment_types").update(row).eq("id", id)
    : await supabase.from("equipment_types").insert({ ...row, status: "approved", sort_order: int(fd, "sort_order") ?? 500 });
  failIf(error, path);
  back(path, "ok", "הקטלוג עודכן");
}

export async function reviewProposal(fd: FormData) {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_catalog_proposal", { p_type: str(fd, "id"), p_approve: str(fd, "approve") === "1" });
  failIf(error, "/admin/catalog");
  back("/admin/catalog", "ok", str(fd, "approve") === "1" ? "הפריט אושר ופורסם בכל החברה" : "ההצעה נדחתה");
}

// ---------------------------------------------------------------- inspection rules
export async function saveRule(fd: FormData) {
  await requireAdmin();
  const supabase = await createClient();
  const typeId = str(fd, "equipment_type_id");
  const path = "/admin/rules";
  await supabase.from("inspection_rules").update({ active: false }).eq("equipment_type_id", typeId).eq("active", true);
  if (!yes(fd, "delete")) {
    const { error } = await supabase.from("inspection_rules").insert({
      equipment_type_id: typeId, interval_days: int(fd, "interval_days"), warning_days: int(fd, "warning_days") ?? 30,
      requires_certificate: yes(fd, "requires_certificate"), inspector_qualification: str(fd, "inspector_qualification"),
      source: str(fd, "source"), verified_at: str(fd, "verified_at") || null, verified_by: str(fd, "verified_by"), notes: str(fd, "notes"),
    });
    failIf(error, path);
  }
  back(path, "ok", "כלל הבדיקה נשמר (הגרסה הקודמת נשמרה ביומן)");
}

// ---------------------------------------------------------------- sites
export async function saveSite(fd: FormData) {
  await requireAdmin();
  const supabase = await createClient();
  const id = str(fd, "id");
  const row = { code: str(fd, "code"), name: str(fd, "name"), address: str(fd, "address"), active: yes(fd, "active") };
  const { error } = id ? await supabase.from("sites").update(row).eq("id", id) : await supabase.from("sites").insert(row);
  failIf(error, "/admin/sites");
  back("/admin/sites", "ok", "האתר נשמר");
}

// ---------------------------------------------------------------- users
export async function inviteUser(fd: FormData) {
  await requireAdmin(); // checked before the service-role client is touched
  const path = "/admin/users";
  const email = str(fd, "email").toLowerCase();
  if (!email.includes("@")) back(path, "error", "כתובת דוא״ל לא תקינה");
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { full_name: str(fd, "full_name") },
    redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL}/auth/confirm?next=/auth/set-password`,
  });
  failIf(error, path);
  const supabase = await createClient();
  const { error: pe } = await supabase.from("profiles").update({ full_name: str(fd, "full_name"), job_title: str(fd, "job_title") }).eq("id", data.user!.id);
  failIf(pe, path);
  back(`/admin/users?user=${data.user!.id}`, "ok", `נשלחה הזמנה ל־${email}. שייכו עכשיו אתרים והרשאות`);
}

export async function saveProfile(fd: FormData) {
  await requireAdmin();
  const supabase = await createClient();
  const id = str(fd, "id");
  const access = str(fd, "global_access");
  const { error } = await supabase.from("profiles").update({
    full_name: str(fd, "full_name"), job_title: str(fd, "job_title"), phone: str(fd, "phone"),
    is_admin: access === "admin", is_management: access === "management" || access === "management_edit",
    management_can_edit: access === "management_edit", active: yes(fd, "active"),
  }).eq("id", id);
  failIf(error, `/admin/users?user=${id}`);
  back(`/admin/users?user=${id}`, "ok", "המשתמש עודכן");
}

export async function saveMembership(fd: FormData) {
  await requireAdmin();
  const supabase = await createClient();
  const userId = str(fd, "user_id");
  const path = `/admin/users?user=${userId}`;
  if (yes(fd, "remove")) {
    const { error } = await supabase.from("site_members").delete().eq("user_id", userId).eq("site_id", str(fd, "site_id"));
    failIf(error, path);
    back(path, "ok", "השיוך הוסר");
  }
  const { error } = await supabase.from("site_members").upsert({
    user_id: userId, site_id: str(fd, "site_id"), role: str(fd, "role") === "inspector" ? "inspector" : "manager",
    can_record_inspections: yes(fd, "can_record_inspections"), can_approve_return: yes(fd, "can_approve_return"),
  });
  failIf(error, path);
  back(path, "ok", "השיוך נשמר");
}

// ---------------------------------------------------------------- settings
export async function saveSettings(fd: FormData) {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase.from("settings").upsert([
    { key: "return_requires_pass_inspection", value: yes(fd, "return_requires_pass_inspection") },
    { key: "count_overdue_days", value: int(fd, "count_overdue_days") ?? 30 },
    { key: "routine_check_days", value: Math.min(365, Math.max(1, int(fd, "routine_check_days") ?? 7)) },
  ]);
  failIf(error, "/admin");
  back("/admin", "ok", "ההגדרות נשמרו");
}
