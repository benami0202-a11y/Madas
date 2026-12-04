"use server";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { back, failIf, int, isUuid, str } from "./util";

const MAX_FILE = 20 * 1024 * 1024;

/** Uploads as the signed-in user: storage RLS decides whether the site folder may be written. */
async function upload(supabase: SupabaseClient, siteId: string, file: File | null, folder: string) {
  if (!file || file.size === 0) return null;
  if (file.size > MAX_FILE) throw new Error("קובץ גדול מדי (עד 20MB)");
  const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin";
  const path = `${siteId}/${folder}/${randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("docs").upload(path, file, { contentType: file.type || "application/octet-stream" });
  if (error) throw new Error(/row-level|403|Unauthorized/i.test(error.message) ? "אין הרשאה להעלות קבצים לאתר זה" : error.message);
  return { path, name: file.name, mime: file.type };
}

async function uid(supabase: SupabaseClient) {
  return (await supabase.auth.getUser()).data.user!.id;
}

// ---------------------------------------------------------------- receive
export async function receiveEquipment(fd: FormData) {
  const siteId = str(fd, "site_id"), typeId = str(fd, "type_id");
  const path = `/sites/${siteId}/receive`;
  if (!isUuid(siteId) || !isUuid(typeId)) back(path, "error", "יש לבחור סוג ציוד");
  const supabase = await createClient();
  const { data: type } = await supabase.from("equipment_types").select("tracking, name").eq("id", typeId).single();
  if (!type) back(path, "error", "סוג ציוד לא נמצא");
  const common = { p_site: siteId, p_type: typeId, p_received_at: str(fd, "received_at"), p_source: str(fd, "source"), p_received_by_name: str(fd, "received_by_name") };
  let receiptId: string | null = null;
  try {
    if (type!.tracking === "quantity") {
      const qty = int(fd, "quantity");
      if (!qty || qty <= 0) back(path, "error", "יש להזין כמות חיובית");
      const { data, error } = await supabase.rpc("receive_quantity", { ...common, p_location: str(fd, "location"), p_qty: qty, p_notes: str(fd, "notes") });
      failIf(error, path);
      receiptId = data;
    } else {
      const n = Math.min(int(fd, "unit_count") ?? 1, 50);
      const units = [];
      for (let i = 0; i < n; i++) {
        const photo = await upload(supabase, siteId, fd.get(`photo_${i}`) as File | null, "units");
        units.push({
          model: str(fd, `model_${i}`), serial_number: str(fd, `serial_${i}`), location: str(fd, `location_${i}`),
          ownership: str(fd, `ownership_${i}`) || "binum", owner_name: str(fd, `owner_name_${i}`), notes: str(fd, `notes_${i}`),
          photo_path: photo?.path ?? "",
        });
      }
      const { data, error } = await supabase.rpc("receive_units", { ...common, p_units: units, p_notes: str(fd, "notes") });
      failIf(error, path);
      receiptId = data;
    }
    const doc = await upload(supabase, siteId, fd.get("delivery_note") as File | null, "receipts");
    if (doc && receiptId) {
      const { error } = await supabase.from("documents").insert({ site_id: siteId, receipt_id: receiptId, kind: "delivery_note", storage_path: doc.path, file_name: doc.name, mime_type: doc.mime, uploaded_by: await uid(supabase) });
      failIf(error, path);
    }
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e; // redirect()
    back(path, "error", (e as Error).message);
  }
  back(`/sites/${siteId}`, "ok", `נקלט: ${type!.name}`);
}

/** Quick visual checklist: many equipment types at once, quantities only. Unit details can be completed later on each unit card. */
export async function receiveBulk(fd: FormData) {
  const siteId = str(fd, "site_id");
  const path = `/sites/${siteId}/receive`;
  if (!isUuid(siteId)) back(path, "error", "אתר לא תקין");
  let items: { typeId: string; qty: number }[] = [];
  try { items = JSON.parse(str(fd, "items") || "[]"); } catch { items = []; }
  items = items.filter((x) => isUuid(x.typeId) && Number.isInteger(x.qty) && x.qty > 0 && x.qty <= 500);
  if (!items.length) back(path, "error", "לא סומן אף פריט");
  const supabase = await createClient();
  const { data: types } = await supabase.from("equipment_types").select("id, tracking").in("id", items.map((x) => x.typeId));
  const tracking = new Map((types ?? []).map((x) => [x.id, x.tracking]));
  const common = { p_site: siteId, p_received_at: str(fd, "received_at"), p_source: str(fd, "source") || "מלאי קיים באתר", p_received_by_name: str(fd, "received_by_name") };
  let done = 0;
  for (const it of items) {
    const tr = tracking.get(it.typeId);
    if (!tr) continue;
    const { error } = tr === "quantity"
      ? await supabase.rpc("receive_quantity", { ...common, p_type: it.typeId, p_location: "", p_qty: it.qty, p_notes: "" })
      : await supabase.rpc("receive_units", { ...common, p_type: it.typeId, p_units: Array.from({ length: it.qty }, () => ({ ownership: "binum" })), p_notes: "" });
    if (error) back(path, "error", done ? `נשמרו ${done} סוגים, ואז אירעה שגיאה: ${error.message}` : error.message);
    done++;
  }
  back(`/sites/${siteId}`, "ok", `נקלטו ${done} סוגי ציוד`);
}

// ---------------------------------------------------------------- catalog proposal
export async function proposeType(fd: FormData) {
  const siteId = str(fd, "site_id");
  const backTo = str(fd, "back") || `/sites/${siteId}`;
  const path = `/sites/${siteId}/catalog/new?back=${encodeURIComponent(backTo)}`;
  const supabase = await createClient();
  let imagePath: string | null = null;
  const img = fd.get("image") as File | null;
  if (img && img.size) {
    const ext = (img.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    imagePath = `${siteId}/${randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from("catalog").upload(imagePath, img, { contentType: img.type });
    failIf(error, path);
  }
  const me = await uid(supabase);
  const { data: prof } = await supabase.from("profiles").select("is_admin").eq("id", me).single();
  const isAdmin = !!prof?.is_admin;
  const { error } = await supabase.from("equipment_types").insert({
    name: str(fd, "name"), category_id: str(fd, "category_id"), unit_label: str(fd, "unit_label") || "יח׳",
    tracking: str(fd, "tracking") === "quantity" ? "quantity" : "individual",
    status: isAdmin ? "approved" : "pending", proposed_by: me, proposed_site_id: siteId,
    image_path: imagePath, image_is_illustration: false, sort_order: 1000,
  });
  failIf(error, path);
  back(backTo, "ok", isAdmin ? "הפריט נוסף לקטלוג" : "הפריט נוסף לאתר וממתין לאישור מנהל המערכת לפני פרסום בכל החברה");
}

// ---------------------------------------------------------------- unit card actions
export async function reportFault(fd: FormData) {
  const unitId = str(fd, "unit_id");
  const path = `/units/${unitId}`;
  const supabase = await createClient();
  const { data: fId, error } = await supabase.rpc("report_fault", {
    p_unit: unitId, p_description: str(fd, "description"), p_responsible: str(fd, "responsible"), p_reported_at: str(fd, "reported_at") || null,
  });
  failIf(error, path);
  try {
    const { data: unit } = await supabase.from("units").select("site_id").eq("id", unitId).single();
    const doc = await upload(supabase, unit!.site_id, fd.get("photo") as File | null, "faults");
    if (doc) {
      const { error: de } = await supabase.from("documents").insert({ site_id: unit!.site_id, unit_id: unitId, fault_id: fId, kind: "photo", storage_path: doc.path, file_name: doc.name, mime_type: doc.mime, uploaded_by: await uid(supabase) });
      failIf(de, path);
    }
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    back(path, "error", `התקלה נרשמה אך התמונה לא הועלתה: ${(e as Error).message}`);
  }
  back(path, "ok", "התקלה נרשמה. הפריט מסומן כלא זמין לשימוש");
}

export async function updateFault(fd: FormData) {
  const path = `/units/${str(fd, "unit_id")}`;
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_fault", {
    p_fault: str(fd, "fault_id"), p_status: str(fd, "status"), p_responsible: str(fd, "responsible"), p_repair_notes: str(fd, "repair_notes"),
    p_repaired_at: str(fd, "repaired_at") || null,
  });
  failIf(error, path);
  back(path, "ok", "סטטוס התקלה עודכן");
}

export async function returnToService(fd: FormData) {
  const path = `/units/${str(fd, "unit_id")}`;
  const supabase = await createClient();
  const { error } = await supabase.rpc("approve_return_to_service", { p_fault: str(fd, "fault_id"), p_notes: str(fd, "notes"), p_repaired_at: str(fd, "repaired_at") || null });
  failIf(error, path);
  back(path, "ok", "הפריט אושר לחזרה לשימוש");
}

export async function addInspection(fd: FormData) {
  const unitId = str(fd, "unit_id");
  const path = `/units/${unitId}`;
  const supabase = await createClient();
  const { data: unit } = await supabase.from("units").select("site_id").eq("id", unitId).maybeSingle();
  if (!unit) back(path, "error", "פריט לא נמצא");
  const result = str(fd, "result");
  if (result !== "pass" && result !== "fail") back(path, "error", "יש לבחור תוצאה");
  const { data: ins, error } = await supabase.from("inspections").insert({
    unit_id: unitId, site_id: unit!.site_id, inspected_at: str(fd, "inspected_at"), result,
    inspector_name: str(fd, "inspector_name"), inspector_role: str(fd, "inspector_role"),
    next_due: str(fd, "next_due") || null, notes: str(fd, "notes"), recorded_by: await uid(supabase),
  }).select("id").single();
  failIf(error, path);
  try {
    const doc = await upload(supabase, unit!.site_id, fd.get("certificate") as File | null, "inspections");
    if (doc) {
      const { error: de } = await supabase.from("documents").insert({ site_id: unit!.site_id, unit_id: unitId, inspection_id: ins!.id, kind: "inspection_certificate", storage_path: doc.path, file_name: doc.name, mime_type: doc.mime, uploaded_by: await uid(supabase) });
      failIf(de, path);
    }
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    back(path, "error", `הבדיקה נשמרה אך המסמך לא הועלה: ${(e as Error).message}`);
  }
  back(path, "ok", result === "fail" ? "הבדיקה נשמרה. הפריט סומן לא תקין ונפתחה תקלה" : "הבדיקה נשמרה");
}

export async function uploadDocument(fd: FormData) {
  const unitId = str(fd, "unit_id");
  const path = `/units/${unitId}`;
  const supabase = await createClient();
  const { data: unit } = await supabase.from("units").select("site_id").eq("id", unitId).maybeSingle();
  if (!unit) back(path, "error", "פריט לא נמצא");
  try {
    const doc = await upload(supabase, unit!.site_id, fd.get("file") as File | null, "units");
    if (!doc) back(path, "error", "לא נבחר קובץ");
    const faultId = str(fd, "fault_id");
    const { error } = await supabase.from("documents").insert({
      site_id: unit!.site_id, unit_id: unitId, fault_id: isUuid(faultId) ? faultId : null,
      kind: str(fd, "kind") || "other", storage_path: doc!.path, file_name: doc!.name, mime_type: doc!.mime, uploaded_by: await uid(supabase),
    });
    failIf(error, path);
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    back(path, "error", (e as Error).message);
  }
  back(path, "ok", "המסמך הועלה");
}

export async function setUnitPhoto(fd: FormData) {
  const unitId = str(fd, "unit_id");
  const path = `/units/${unitId}`;
  const supabase = await createClient();
  const { data: unit } = await supabase.from("units").select("site_id").eq("id", unitId).maybeSingle();
  if (!unit) back(path, "error", "פריט לא נמצא");
  try {
    const doc = await upload(supabase, unit!.site_id, fd.get("photo") as File | null, "units");
    if (!doc) back(path, "error", "לא נבחרה תמונה");
    const { data, error } = await supabase.from("units").update({ photo_path: doc!.path }).eq("id", unitId).select("id");
    failIf(error, path);
    if (!data?.length) back(path, "error", "אין הרשאה לעדכן פריט זה");
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    back(path, "error", (e as Error).message);
  }
  back(path, "ok", "תמונת השטח עודכנה");
}

export async function editUnit(fd: FormData) {
  const unitId = str(fd, "unit_id");
  const path = `/units/${unitId}`;
  const supabase = await createClient();
  const { data, error } = await supabase.from("units").update({
    location: str(fd, "location"), ownership: str(fd, "ownership"), owner_name: str(fd, "owner_name"),
    model: str(fd, "model"), serial_number: str(fd, "serial_number"), notes: str(fd, "notes"),
    received_at: str(fd, "received_at") || null, next_inspection_override: str(fd, "next_inspection_override") || null,
  }).eq("id", unitId).select("id");
  failIf(error, path);
  if (!data?.length) back(path, "error", "אין הרשאה לעדכן פריט זה");
  back(path, "ok", "הפרטים נשמרו");
}

export async function retireUnit(fd: FormData) {
  const unitId = str(fd, "unit_id");
  const path = `/units/${unitId}`;
  const supabase = await createClient();
  const { error } = await supabase.rpc("retire_unit", { p_unit: unitId, p_lifecycle: str(fd, "lifecycle"), p_reason: str(fd, "reason") });
  failIf(error, path);
  back(path, "ok", "הפריט הוסר מהמלאי הפעיל. ההיסטוריה שלו נשמרת");
}

// ---------------------------------------------------------------- quantity issue (יציאה)
export async function issueQuantity(fd: FormData) {
  const siteId = str(fd, "site_id");
  const path = `/sites/${siteId}/transfers`;
  const supabase = await createClient();
  const qty = int(fd, "quantity") ?? 0;
  const { error } = await supabase.from("stock_movements").insert({
    site_id: siteId, equipment_type_id: str(fd, "type_id"), location: str(fd, "location"), delta: -Math.abs(qty), kind: "issue",
    reason: str(fd, "reason"), actor: await uid(supabase),
  });
  failIf(error, path);
  back(path, "ok", "היציאה נרשמה");
}

// ---------------------------------------------------------------- transfers
export async function shipTransfer(fd: FormData) {
  const siteId = str(fd, "site_id");
  const path = `/sites/${siteId}/transfers`;
  const lines: object[] = [];
  for (const u of fd.getAll("unit_ids")) lines.push({ unit_id: String(u) });
  for (const [k, v] of fd.entries()) {
    const m = /^qty_(.+)\|(.*)$/.exec(k);
    const n = Number.parseInt(String(v), 10);
    if (m && n > 0) lines.push({ equipment_type_id: m[1], location: m[2], quantity: n });
  }
  if (!lines.length) back(path, "error", "לא נבחרו פריטים להעברה");
  const supabase = await createClient();
  const { error } = await supabase.rpc("transfer_ship", { p_from: siteId, p_to: str(fd, "to_site_id"), p_lines: lines, p_notes: str(fd, "notes") });
  failIf(error, path);
  back(path, "ok", "ההעברה נרשמה בסטטוס ״יצא״. הציוד ישויך ליעד רק אחרי שהיעד יאשר קבלה");
}

export async function transferStep(fd: FormData) {
  const siteId = str(fd, "site_id");
  const path = `/sites/${siteId}/transfers`;
  const id = str(fd, "transfer_id");
  const step = str(fd, "step");
  const supabase = await createClient();
  const { error } =
    step === "in_transit" ? await supabase.rpc("transfer_mark_in_transit", { p_transfer: id })
    : step === "receive" ? await supabase.rpc("transfer_receive", { p_transfer: id, p_location: str(fd, "location"), p_notes: str(fd, "notes") })
    : await supabase.rpc("transfer_cancel", { p_transfer: id, p_reason: str(fd, "reason") });
  failIf(error, path);
  back(path, "ok", step === "receive" ? "הקבלה אושרה. הציוד שויך לאתר" : step === "in_transit" ? "סומן ״במעבר״" : "ההעברה בוטלה");
}

export async function goToUnit(fd: FormData) {
  redirect(`/units/${str(fd, "unit_id")}`);
}
