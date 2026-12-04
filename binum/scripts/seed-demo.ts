/**
 * DEMO DATA ONLY — two fictional sites, fictional users (example.com), sample equipment.
 * No real employees or real quantities. Do not run against production.
 *
 *   npx tsx --env-file=.env.local scripts/seed-demo.ts
 */
import { adminClient, uploadCatalogImages, userClient } from "./lib";

export const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? "Demo-Binum-2026!";
export const DEMO_USERS = {
  admin: { email: "admin.demo@example.com", full_name: "מנהל מערכת (דמו)", job_title: "מנהל מערכת" },
  management: { email: "hanhala.demo@example.com", full_name: "הנהלה (דמו)", job_title: "מנכ״ל (דמו)" },
  managerA: { email: "manager.a.demo@example.com", full_name: "מנהל אתר א׳ (דמו)", job_title: "מנהל פרויקט" },
  managerB: { email: "manager.b.demo@example.com", full_name: "מנהל אתר ב׳ (דמו)", job_title: "מנהל פרויקט" },
  inspectorA: { email: "inspector.a.demo@example.com", full_name: "בודק אתר א׳ (דמו)", job_title: "ממונה בטיחות" },
} as const;

async function main() {
  const admin = adminClient();
  if (process.env.NEXT_PUBLIC_SUPABASE_URL?.includes("supabase.co") && process.env.ALLOW_DEMO_ON_REMOTE !== "1") {
    throw new Error("נראה כמו פרויקט מרוחק. להרצת דמו בכל זאת: ALLOW_DEMO_ON_REMOTE=1");
  }

  console.log(`תמונות קטלוג: ${await uploadCatalogImages(admin)}`);

  // --- sites (fictional) ---
  const sites = [
    { code: "DEMO-A", name: "אתר דוגמה א׳ (פיקטיבי)", address: "כתובת פיקטיבית 1", is_demo: true },
    { code: "DEMO-B", name: "אתר דוגמה ב׳ (פיקטיבי)", address: "כתובת פיקטיבית 2", is_demo: true },
  ];
  await admin.from("sites").upsert(sites, { onConflict: "code" });
  const { data: siteRows } = await admin.from("sites").select("id, code").in("code", ["DEMO-A", "DEMO-B"]);
  const A = siteRows!.find((s) => s.code === "DEMO-A")!.id;
  const B = siteRows!.find((s) => s.code === "DEMO-B")!.id;

  // --- users (fictional) ---
  const ids: Record<string, string> = {};
  const { data: existing } = await admin.auth.admin.listUsers({ perPage: 1000 });
  for (const [key, u] of Object.entries(DEMO_USERS)) {
    let user = existing.users.find((x) => x.email === u.email);
    if (!user) {
      const { data, error } = await admin.auth.admin.createUser({
        email: u.email, password: DEMO_PASSWORD, email_confirm: true, user_metadata: { full_name: u.full_name },
      });
      if (error) throw error;
      user = data.user!;
    }
    ids[key] = user.id;
    await admin.from("profiles").upsert({
      id: user.id, full_name: u.full_name, job_title: u.job_title,
      is_admin: key === "admin", is_management: key === "management", management_can_edit: false, active: true,
    });
  }
  await admin.from("site_members").upsert([
    { site_id: A, user_id: ids.managerA, role: "manager", can_record_inspections: false, can_approve_return: false },
    { site_id: B, user_id: ids.managerB, role: "manager", can_record_inspections: false, can_approve_return: false },
    { site_id: A, user_id: ids.inspectorA, role: "inspector", can_record_inspections: true, can_approve_return: true },
  ]);

  // --- demo inspection policy (clearly marked as NOT an approved rule) ---
  const { data: types } = await admin.from("equipment_types").select("id, catalog_no, name, tracking");
  const t = (no: number) => types!.find((x) => x.catalog_no === no)!;
  const demoInspected = [27, 42, 43, 44]; // generator, ladder, scaffold tower, harness
  const demoNotRequired = [7, 30];       // circular saw, drill — demo only
  for (const no of demoInspected) {
    await admin.from("equipment_types").update({ inspection_required: "yes" }).eq("id", t(no).id);
    await admin.from("inspection_rules").delete().eq("equipment_type_id", t(no).id);
    await admin.from("inspection_rules").insert({
      equipment_type_id: t(no).id, interval_days: 180, warning_days: 30,
      requires_certificate: true, inspector_qualification: "לפי קביעת הארגון",
      source: "נתוני הדגמה — לא כלל מאושר", verified_by: "", notes: "דוגמה בלבד",
    });
  }
  for (const no of demoNotRequired) await admin.from("equipment_types").update({ inspection_required: "no" }).eq("id", t(no).id);

  // --- demo stock, created through the real workflows as the site managers ---
  const { count } = await admin.from("units").select("id", { count: "exact", head: true }).in("site_id", [A, B]);
  if ((count ?? 0) > 0) {
    console.log("נתוני ציוד לדוגמה כבר קיימים — דילוג");
    return;
  }
  const mA = await userClient(DEMO_USERS.managerA.email, DEMO_PASSWORD);
  const mB = await userClient(DEMO_USERS.managerB.email, DEMO_PASSWORD);
  const insA = await userClient(DEMO_USERS.inspectorA.email, DEMO_PASSWORD);
  const today = new Date().toISOString().slice(0, 10);
  const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

  const rcv = async (c: typeof mA, site: string, no: number, units: object[]) => {
    const { error } = await c.rpc("receive_units", {
      p_site: site, p_type: t(no).id, p_received_at: daysAgo(40), p_source: "דמו — ספק פיקטיבי",
      p_received_by_name: "דמו", p_units: units,
    });
    if (error) throw new Error(`receive ${no}: ${error.message}`);
  };
  const rcq = async (c: typeof mA, site: string, no: number, qty: number) => {
    const { error } = await c.rpc("receive_quantity", {
      p_site: site, p_type: t(no).id, p_location: "", p_qty: qty, p_received_at: daysAgo(30),
      p_source: "דמו — מחסן מרכזי", p_received_by_name: "דמו",
    });
    if (error) throw new Error(`receive qty ${no}: ${error.message}`);
  };
  await rcv(mA, A, 1, [{ model: "דגם דמו", location: "מחסן" }, { model: "דגם דמו", location: "קומה 2" }]);
  await rcv(mA, A, 27, [{ model: "דמו 2.2kW", serial_number: "DEMO-GEN-1", ownership: "rental", owner_name: "חברת השכרה (דמו)" }]);
  await rcv(mA, A, 42, [{ location: "מחסן" }, { location: "קומה 3" }]);
  await rcv(mA, A, 44, [{ serial_number: "DEMO-H-1" }, { serial_number: "DEMO-H-2" }]);
  await rcv(mA, A, 30, [{ model: "מברגה דמו" }]);
  await rcq(mA, A, 45, 12);
  await rcq(mA, A, 40, 3);
  await rcv(mB, B, 1, [{ model: "דגם דמו" }]);
  await rcv(mB, B, 43, [{ ownership: "contractor", owner_name: "קבלן משנה (דמו)" }]);
  await rcq(mB, B, 45, 6);

  // demo inspections at site A (one pass, one overdue, one fail)
  const { data: unitsA } = await admin.from("units").select("id, equipment_type_id, serial_number").eq("site_id", A);
  const byType = (no: number) => unitsA!.filter((u) => u.equipment_type_id === t(no).id);
  const ins = async (unit: string, date: string, result: "pass" | "fail", next: string | null, notes = "") => {
    const { error } = await insA.from("inspections").insert({
      unit_id: unit, site_id: A, inspected_at: date, result, inspector_name: DEMO_USERS.inspectorA.full_name,
      inspector_role: "ממונה בטיחות (דמו)", next_due: next, notes, recorded_by: ids.inspectorA,
    });
    if (error) throw new Error(`inspection: ${error.message}`);
  };
  await ins(byType(27)[0].id, daysAgo(20), "pass", null, "בדיקת דמו");
  await ins(byType(44)[0].id, daysAgo(200), "pass", daysAgo(20), "בדיקת דמו — מועד הבא עבר");
  await ins(byType(44)[1].id, daysAgo(5), "fail", null, "דמו: תפר קרוע");
  void today;
  console.log("נתוני דמו נוצרו. סיסמת משתמשי הדמו:", DEMO_PASSWORD);
}

main().catch((e) => { console.error(e); process.exit(1); });
