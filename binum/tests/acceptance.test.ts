/**
 * Acceptance tests against a real Supabase stack (local: `supabase start`).
 * They exercise the database, REST API and Storage directly as each user — i.e. the same
 * path an attacker with a valid login and a direct link / API request would use.
 *
 *   npm run test:db
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminClient, userClient } from "../scripts/lib";

const run = Date.now().toString(36);
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
const PW = "Test-Pass-" + run;
const admin = adminClient();

let A: string, B: string;
let mgrA: SupabaseClient, mgrB: SupabaseClient, mgmt: SupabaseClient, inspA: SupabaseClient, mgrA2: SupabaseClient;
let types: { id: string; catalog_no: number; tracking: string }[];
const type = (no: number) => types.find((t) => t.catalog_no === no)!.id;

async function mkUser(tag: string, profile: Record<string, unknown> = {}) {
  const email = `${tag}.${run}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PW, email_confirm: true });
  if (error) throw error;
  await admin.from("profiles").update({ full_name: `בדיקה ${tag}`, ...profile }).eq("id", data.user.id);
  return { id: data.user.id, email };
}

before(async () => {
  const { data: s, error } = await admin.from("sites").insert([
    { code: `TEST-A-${run}`, name: "אתר בדיקה א׳", is_demo: true },
    { code: `TEST-B-${run}`, name: "אתר בדיקה ב׳", is_demo: true },
  ]).select();
  if (error) throw error;
  A = s![0].id; B = s![1].id;
  const ua = await mkUser("mgra"), ub = await mkUser("mgrb"), um = await mkUser("mgmt", { is_management: true });
  const ui = await mkUser("insp");
  const { error: me } = await admin.from("site_members").insert([
    { site_id: A, user_id: ua.id, role: "manager", can_record_inspections: false, can_approve_return: false },
    { site_id: B, user_id: ub.id, role: "manager", can_record_inspections: false, can_approve_return: false },
    { site_id: A, user_id: ui.id, role: "inspector", can_record_inspections: true, can_approve_return: true },
  ]);
  if (me) throw me;
  mgrA = await userClient(ua.email, PW);
  mgrA2 = await userClient(ua.email, PW); // "another device"
  mgrB = await userClient(ub.email, PW);
  mgmt = await userClient(um.email, PW);
  inspA = await userClient(ui.email, PW);
  const { data: t } = await admin.from("equipment_types").select("id, catalog_no, tracking").not("catalog_no", "is", null);
  types = t!;
  // demo policy for the harness type (44) so inspection status is meaningful in tests
  await admin.from("equipment_types").update({ inspection_required: "yes" }).eq("id", type(44));
});

async function receiveUnit(c: SupabaseClient, site: string, no: number, extra: object = {}) {
  const { error } = await c.rpc("receive_units", {
    p_site: site, p_type: type(no), p_received_at: "2026-11-01", p_source: "בדיקה",
    p_received_by_name: "בודק", p_units: [{ model: "T", ...extra }],
  });
  if (error) throw error;
  const { data } = await c.from("units").select("id").eq("site_id", site).eq("equipment_type_id", type(no))
    .order("created_at", { ascending: false }).limit(1).single();
  return data!.id as string;
}

async function balance(c: SupabaseClient, site: string, no: number) {
  const { data } = await c.from("stock_balances").select("quantity").eq("site_id", site).eq("equipment_type_id", type(no));
  return (data ?? []).reduce((s, r) => s + r.quantity, 0);
}

// -------------------------------------------------------------------------
test("1. מנהל אתר א׳ לא יכול לקרוא/לערוך/להוריד/לייצא נתונים של אתר ב׳", async () => {
  const unitB = await receiveUnit(mgrB, B, 1);
  await mgrB.rpc("receive_quantity", { p_site: B, p_type: type(45), p_location: "", p_qty: 4, p_received_at: "2026-11-01", p_source: "בדיקה", p_received_by_name: "ב" });
  // B uploads a document
  const path = `${B}/${run}-cert.txt`;
  const up = await mgrB.storage.from("docs").upload(path, new Blob(["secret B"]), { contentType: "text/plain" });
  assert.equal(up.error, null, up.error?.message);
  const { error: de } = await mgrB.from("documents").insert({ site_id: B, unit_id: unitB, kind: "other", storage_path: path, file_name: "cert.txt", uploaded_by: (await mgrB.auth.getUser()).data.user!.id });
  assert.equal(de, null, de?.message);

  // read via REST — every table/view returns nothing for B
  for (const [tbl, col] of [["sites", "id"], ["units", "site_id"], ["v_units", "site_id"], ["stock_balances", "site_id"],
    ["stock_movements", "site_id"], ["documents", "site_id"], ["receipts", "site_id"], ["v_site_summary", "site_id"],
    ["v_type_site_stock", "site_id"], ["audit_log", "site_id"], ["counts", "site_id"]] as const) {
    const { data, error } = await mgrA.from(tbl).select("*").eq(col, B);
    assert.equal(error, null, `${tbl}: ${error?.message}`);
    assert.equal(data!.length, 0, `manager A sees ${tbl} of site B`);
  }
  const { data: direct } = await mgrA.from("units").select("*").eq("id", unitB);
  assert.equal(direct!.length, 0, "direct id lookup leaked");

  // write attempts
  const upd = await mgrA.from("units").update({ notes: "hacked" }).eq("id", unitB).select();
  assert.equal(upd.data?.length ?? 0, 0, "manager A updated B unit");
  const ins = await mgrA.from("units").insert({ equipment_type_id: type(1), site_id: B });
  assert.ok(ins.error, "manager A inserted unit into B");
  const rpc = await mgrA.rpc("receive_quantity", { p_site: B, p_type: type(45), p_location: "", p_qty: 1, p_received_at: "2026-11-01", p_source: "x", p_received_by_name: "x" });
  assert.ok(rpc.error, "manager A received into B");
  const fault = await mgrA.rpc("report_fault", { p_unit: unitB, p_description: "x", p_responsible: "" });
  assert.ok(fault.error, "manager A reported fault on B unit");
  const tr = await mgrA.rpc("transfer_ship", { p_from: B, p_to: A, p_lines: [{ unit_id: unitB }] });
  assert.ok(tr.error, "manager A shipped B unit");
  const mov = await mgrA.from("stock_movements").insert({ site_id: B, equipment_type_id: type(45), delta: 5, kind: "receipt", actor: (await mgrA.auth.getUser()).data.user!.id });
  assert.ok(mov.error, "manager A inserted movement into B");
  const bal = await mgrA.from("stock_balances").update({ quantity: 999 }).eq("site_id", B).select();
  assert.equal(bal.data?.length ?? 0, 0);

  // storage: direct download, signed URL, upload into B folder
  const dl = await mgrA.storage.from("docs").download(path);
  assert.ok(dl.error, "manager A downloaded B document");
  const su = await mgrA.storage.from("docs").createSignedUrl(path, 60);
  assert.ok(su.error, "manager A got signed URL for B document");
  const upA = await mgrA.storage.from("docs").upload(`${B}/${run}-evil.txt`, new Blob(["x"]));
  assert.ok(upA.error, "manager A uploaded into B folder");
  // B itself and management can read it
  assert.equal((await mgrB.storage.from("docs").download(path)).error, null);
  assert.equal((await mgmt.storage.from("docs").download(path)).error, null);
});

test("1b. מנהל אתר אינו רואה סיכום חברה או מלאי כולל של אתרים אחרים; הנהלה ללא הרשאת עריכה לא עורכת", async () => {
  const { data: sum } = await mgrA.from("v_site_summary").select("site_id");
  assert.deepEqual(sum!.map((r) => r.site_id), [A]);
  const { data: tot } = await mgrA.from("v_type_site_stock").select("site_id");
  assert.ok(tot!.every((r) => r.site_id === A));
  const r = await mgmt.rpc("receive_quantity", { p_site: A, p_type: type(45), p_location: "", p_qty: 1, p_received_at: "2026-11-01", p_source: "x", p_received_by_name: "x" });
  assert.ok(r.error, "view-only management could edit");
  const p = await mgrA.from("profiles").update({ is_management: true }).eq("id", (await mgrA.auth.getUser()).data.user!.id);
  assert.ok(p.error, "manager escalated own permissions");
});

test("2. הנהלה רואה את שני האתרים והסיכום תואם למלאי", async () => {
  const { data: sites } = await mgmt.from("sites").select("id").in("id", [A, B]);
  assert.equal(sites!.length, 2);
  const { data: sum } = await mgmt.from("v_site_summary").select("*").in("site_id", [A, B]);
  for (const s of sum!) {
    const { count: units } = await admin.from("units").select("id", { count: "exact", head: true }).eq("site_id", s.site_id).eq("lifecycle", "active");
    const { data: bal } = await admin.from("stock_balances").select("quantity").eq("site_id", s.site_id);
    assert.equal(Number(s.units_active), units);
    assert.equal(Number(s.quantity_total), bal!.reduce((a, b) => a + b.quantity, 0));
  }
});

test("3. ספירה חסרה ≠ 0; פער מותאם בנפרד; העברה לא יוצרת כפילות", async () => {
  await mgrA.rpc("receive_quantity", { p_site: A, p_type: type(45), p_location: "", p_qty: 10, p_received_at: "2026-11-01", p_source: "בדיקה", p_received_by_name: "א" });
  await mgrA.rpc("receive_quantity", { p_site: A, p_type: type(46), p_location: "", p_qty: 5, p_received_at: "2026-11-01", p_source: "בדיקה", p_received_by_name: "א" });
  const uid = (await mgrA.auth.getUser()).data.user!.id;
  const { data: c, error } = await mgrA.from("counts").insert({ site_id: A, counted_by: uid }).select().single();
  assert.equal(error, null, error?.message);
  await mgrA.from("count_lines").insert([
    { count_id: c!.id, equipment_type_id: type(45), counted_qty: 8 },     // gap -2
    { count_id: c!.id, equipment_type_id: type(46), counted_qty: null },  // not counted
  ]);
  assert.ok((await mgrA.rpc("submit_count", { p_count: c!.id, p_counted_by_name: "" })).error, "submit without name");
  assert.equal((await mgrA.rpc("submit_count", { p_count: c!.id, p_counted_by_name: "סופר בדיקה" })).error, null);
  // submit does not change stock
  assert.equal(await balance(mgrA, A, 45), 10);
  assert.equal(await balance(mgrA, A, 46), 5, "uncounted item must not become 0");
  const { data: lines } = await mgrA.from("count_lines").select("*").eq("count_id", c!.id);
  assert.equal(lines!.find((l) => l.equipment_type_id === type(46))!.counted_qty, null);
  // no adjustment for uncounted line; adjustment needs reason; one adjustment only
  assert.ok((await mgrA.rpc("apply_count_adjustment", { p_count: c!.id, p_type: type(46), p_location: "", p_reason: "x" })).error);
  assert.ok((await mgrA.rpc("apply_count_adjustment", { p_count: c!.id, p_type: type(45), p_location: "", p_reason: "" })).error);
  assert.equal((await mgrA.rpc("apply_count_adjustment", { p_count: c!.id, p_type: type(45), p_location: "", p_reason: "נמצא פער בספירה" })).error, null);
  assert.ok((await mgrA.rpc("apply_count_adjustment", { p_count: c!.id, p_type: type(45), p_location: "", p_reason: "שוב" })).error);
  assert.equal(await balance(mgrA, A, 45), 8);
  const { data: adj } = await mgrA.from("stock_movements").select("*").eq("count_id", c!.id);
  assert.equal(adj!.length, 1); assert.equal(adj![0].kind, "adjustment"); assert.equal(adj![0].delta, -2);
  // submitted count is immutable
  const edit = await mgrA.from("count_lines").update({ counted_qty: 100 }).eq("count_id", c!.id).select();
  assert.equal(edit.data?.length ?? 0, 0);

  // negative stock is refused
  const neg = await mgrA.from("stock_movements").insert({ site_id: A, equipment_type_id: type(46), delta: -99, kind: "issue", actor: uid });
  assert.ok(neg.error, "negative stock accepted");

  // quantity transfer A → B: in transit counted at neither site
  const totalBefore = (await balance(mgmt, A, 45)) + (await balance(mgmt, B, 45));
  const { data: tId, error: te } = await mgrA.rpc("transfer_ship", { p_from: A, p_to: B, p_lines: [{ equipment_type_id: type(45), quantity: 3 }] });
  assert.equal(te, null, te?.message);
  assert.equal(await balance(mgmt, A, 45), 5);
  assert.equal((await balance(mgmt, A, 45)) + (await balance(mgmt, B, 45)), totalBefore - 3, "in-transit counted at a site");
  const { data: stock } = await mgmt.from("v_type_site_stock").select("*").eq("equipment_type_id", type(45)).in("site_id", [A, B]);
  const onSite = stock!.reduce((s, r) => s + r.on_site_qty, 0), transit = stock!.reduce((s, r) => s + r.in_transit_to_site_qty, 0);
  assert.equal(onSite, totalBefore - 3); assert.equal(transit, 3);
  // only the destination confirms
  assert.ok((await mgrA.rpc("transfer_receive", { p_transfer: tId })).error, "origin confirmed receipt");
  assert.equal((await mgrB.rpc("transfer_receive", { p_transfer: tId })).error, null);
  assert.equal((await balance(mgmt, A, 45)) + (await balance(mgmt, B, 45)), totalBefore);
  assert.ok((await mgrB.rpc("transfer_receive", { p_transfer: tId })).error, "double receipt");
  assert.equal((await balance(mgmt, A, 45)) + (await balance(mgmt, B, 45)), totalBefore);

  // unit transfer
  const unit = await receiveUnit(mgrA, A, 2);
  const { data: t2 } = await mgrA.rpc("transfer_ship", { p_from: A, p_to: B, p_lines: [{ unit_id: unit }] });
  const active = async (site: string) => (await mgmt.from("units").select("id").eq("site_id", site).eq("lifecycle", "active").eq("id", unit)).data!.length;
  assert.equal((await active(A)) + (await active(B)), 0, "unit counted while in transit");
  assert.equal((await mgrB.from("units").select("id").eq("id", unit)).data!.length, 1, "destination sees incoming unit");
  await mgrA.rpc("transfer_mark_in_transit", { p_transfer: t2 });
  assert.equal((await mgrB.rpc("transfer_receive", { p_transfer: t2, p_location: "מחסן" })).error, null);
  assert.equal(await active(B), 1); assert.equal(await active(A), 0);
  assert.equal((await mgrA.from("units").select("id").eq("id", unit)).data!.length, 0, "origin still sees moved unit");
  // history kept
  const { data: ev } = await mgrB.from("unit_events").select("event").eq("unit_id", unit).order("at");
  assert.deepEqual(ev!.map((e) => e.event), ["received", "transfer_shipped", "transfer_received"]);
});

test("4. קליטה, תקלה, מסמך ובדיקה נשמרים וזמינים ממכשיר אחר; כלי שלא נבדק אינו תקין", async () => {
  const unit = await receiveUnit(mgrA, A, 44, { serial_number: `S-${run}` });
  let { data: v } = await mgrA2.from("v_units").select("*").eq("id", unit).single();
  assert.equal(v!.serial_number, `S-${run}`);
  assert.equal(v!.inspection_status, "requires_inspection", "uninspected shown as OK");
  assert.notEqual(v!.inspection_status, "passed");

  // unknown requirement is "missing", never "not applicable"
  const other = await receiveUnit(mgrA, A, 3);
  const { data: o } = await mgrA2.from("v_units").select("inspection_status").eq("id", other).single();
  assert.equal(o!.inspection_status, "requirement_unknown");

  // manager without inspection permission cannot record inspections
  const uidA = (await mgrA.auth.getUser()).data.user!.id;
  const bad = await mgrA.from("inspections").insert({ unit_id: unit, site_id: A, inspected_at: "2026-12-01", result: "pass", inspector_name: "x", recorded_by: uidA });
  assert.ok(bad.error, "manager recorded inspection without permission");

  // inspector records a passing inspection with certificate
  const uidI = (await inspA.auth.getUser()).data.user!.id;
  const { data: insp, error: ie } = await inspA.from("inspections").insert({ unit_id: unit, site_id: A, inspected_at: "2026-12-01", result: "pass", inspector_name: "בודק", inspector_role: "ממונה בטיחות", next_due: "2027-06-01", recorded_by: uidI }).select().single();
  assert.equal(ie, null, ie?.message);
  const cpath = `${A}/${run}-cert.pdf`;
  assert.equal((await inspA.storage.from("docs").upload(cpath, new Blob(["%PDF-1.4"]), { contentType: "application/pdf" })).error, null);
  assert.equal((await inspA.from("documents").insert({ site_id: A, unit_id: unit, inspection_id: insp!.id, kind: "inspection_certificate", storage_path: cpath, file_name: "cert.pdf", uploaded_by: uidI })).error, null);
  ({ data: v } = await mgrA2.from("v_units").select("*").eq("id", unit).single());
  assert.equal(v!.inspection_status, "passed");
  assert.equal((await mgrA2.storage.from("docs").download(cpath)).error, null, "doc not available on other device");
  // inspections are history — cannot be edited/deleted
  const del = await inspA.from("inspections").delete().eq("id", insp!.id).select();
  assert.equal(del.data?.length ?? 0, 0);

  // fault → unavailable; return to service needs doc + authorised approver
  const { data: fId, error: fe } = await mgrA.rpc("report_fault", { p_unit: unit, p_description: "קרע ברצועה", p_responsible: "מנהל עבודה" });
  assert.equal(fe, null, fe?.message);
  ({ data: v } = await mgrA2.from("v_units").select("available, condition").eq("id", unit).single());
  assert.equal(v!.available, false);
  assert.ok((await mgrA.rpc("approve_return_to_service", { p_fault: fId, p_notes: "תוקן" })).error, "manager without approval right returned unit");
  assert.ok((await inspA.rpc("approve_return_to_service", { p_fault: fId, p_notes: "תוקן" })).error, "returned without repair document");
  const rpath = `${A}/${run}-repair.jpg`;
  await mgrA.storage.from("docs").upload(rpath, new Blob(["img"]), { contentType: "image/jpeg" });
  await mgrA.from("documents").insert({ site_id: A, unit_id: unit, fault_id: fId, kind: "repair", storage_path: rpath, file_name: "repair.jpg", uploaded_by: uidA });
  assert.ok((await inspA.rpc("approve_return_to_service", { p_fault: fId, p_notes: "הוחלפה רצועה" })).error, "returned without a repair date");
  assert.ok((await inspA.rpc("approve_return_to_service", { p_fault: fId, p_notes: "הוחלפה רצועה", p_repaired_at: "2020-01-01" })).error, "repair date before the fault was accepted");
  assert.equal((await inspA.rpc("approve_return_to_service", { p_fault: fId, p_notes: "הוחלפה רצועה", p_repaired_at: today })).error, null);
  ({ data: v } = await mgrA2.from("v_units").select("available, last_repair_at").eq("id", unit).single());
  assert.equal(v!.available, true);
  assert.equal(v!.last_repair_at, today);

  // failed inspection → unavailable + fault opened automatically
  await inspA.from("inspections").insert({ unit_id: unit, site_id: A, inspected_at: "2026-12-02", result: "fail", inspector_name: "בודק", recorded_by: uidI, notes: "אבזם פגום" });
  ({ data: v } = await mgrA2.from("v_units").select("available, inspection_status, open_faults").eq("id", unit).single());
  assert.equal(v!.available, false); assert.equal(v!.inspection_status, "failed"); assert.equal(Number(v!.open_faults), 1);

  // direct edits cannot bypass workflows
  const sneaky = await mgrA.from("units").update({ condition: "ok" }).eq("id", unit);
  assert.ok(sneaky.error, "condition changed without return-to-service workflow");
});

test("5. קטלוג: הצעת אתר נראית רק באתר שלה עד אישור", async () => {
  const uid = (await mgrA.auth.getUser()).data.user!.id;
  const { data: cat } = await admin.from("categories").select("id").limit(1).single();
  const { data: p, error } = await mgrA.from("equipment_types").insert({ name: `פריט מוצע ${run}`, category_id: cat!.id, status: "pending", proposed_by: uid, proposed_site_id: A }).select().single();
  assert.equal(error, null, error?.message);
  assert.equal((await mgrB.from("equipment_types").select("id").eq("id", p!.id)).data!.length, 0);
  const approvedDirect = await mgrA.from("equipment_types").insert({ name: `עוקף ${run}`, category_id: cat!.id, status: "approved" });
  assert.ok(approvedDirect.error, "site published to whole company without approval");
  await admin.from("equipment_types").update({ status: "approved" }).eq("id", p!.id);
  assert.equal((await mgrB.from("equipment_types").select("id").eq("id", p!.id)).data!.length, 1);
});

// -------------------------------------------------------------------------
test("6. בדיקה שוטפת: נבדק / לא נבדק / לא תקין, תאריך אחרון, והרשאות", async () => {
  const u1 = await receiveUnit(mgrA, A, 44), u2 = await receiveUnit(mgrA, A, 44), u3 = await receiveUnit(mgrA, A, 44);
  const before = await mgrA.from("v_units").select("routine_status").eq("id", u1).single();
  assert.equal(before.data!.routine_status, "never", "never-checked unit not shown as never");

  const uidA = (await mgrA.auth.getUser()).data.user!.id;
  const uidB = (await mgrB.auth.getUser()).data.user!.id;
  // another site's manager cannot start or see a check here
  assert.ok((await mgrB.from("site_checks").insert({ site_id: A, checked_by: uidB })).error, "foreign manager started a check");

  const { data: c, error: ce } = await mgrA.from("site_checks").insert({ site_id: A, checked_by: uidA, checked_by_name: "מנהל א" }).select().single();
  assert.equal(ce, null, ce?.message);
  const t44 = type(44);
  assert.equal((await mgrA.from("site_check_items").insert([
    { check_id: c!.id, unit_id: u1, equipment_type_id: t44, result: "ok", note: "" },
    { check_id: c!.id, unit_id: u2, equipment_type_id: t44, result: "not_ok", note: "סדק" },
    { check_id: c!.id, unit_id: u3, equipment_type_id: t44, result: null, note: "" },
  ])).error, null);
  // a unit of another site cannot be added to this check
  const foreign = await receiveUnit(mgrB, B, 44);
  assert.ok((await mgrA.from("site_check_items").insert({ check_id: c!.id, unit_id: foreign, equipment_type_id: t44, result: "ok" })).error, "foreign unit added");
  assert.ok((await mgrB.from("site_checks").select("id").eq("id", c!.id)).data?.length === 0, "foreign manager sees the check");

  const { data: faults, error: se } = await mgrA.rpc("submit_site_check", { p_check: c!.id, p_checked_by_name: "מנהל א" });
  assert.equal(se, null, se?.message);
  assert.equal(faults, 1);
  const { data: vs } = await mgrA2.from("v_units").select("id, routine_status, last_check_at, last_check_result, last_check_by, available").in("id", [u1, u2, u3]);
  const by = (id: string) => vs!.find((x) => x.id === id)!;
  assert.equal(by(u1).routine_status, "checked");
  assert.equal(by(u1).last_check_by, "מנהל א");
  assert.ok(by(u1).last_check_at);
  assert.equal(by(u2).last_check_result, "not_ok");
  assert.equal(by(u2).available, false, "not-OK unit still available");
  assert.equal(by(u3).routine_status, "never", "unmarked unit shown as checked");

  // submitted checks are history: no edits, no deletes, no second submit
  assert.equal((await mgrA.from("site_check_items").update({ result: "ok" }).eq("check_id", c!.id).select()).data?.length ?? 0, 0);
  assert.equal((await mgrA.from("site_checks").delete().eq("id", c!.id).select()).data?.length ?? 0, 0);
  assert.ok((await mgrA.rpc("submit_site_check", { p_check: c!.id, p_checked_by_name: "x" })).error);

  // repair date is recorded on the fault
  const { data: f } = await mgrA.from("faults").select("id").eq("unit_id", u2).eq("status", "open").single();
  assert.equal((await mgrA.rpc("update_fault", { p_fault: f!.id, p_status: "repaired", p_responsible: "", p_repair_notes: "הוחלף", p_repaired_at: today })).error, null);
  const { data: f2 } = await mgrA2.from("faults").select("repaired_at").eq("id", f!.id).single();
  assert.equal(f2!.repaired_at, today);
});
