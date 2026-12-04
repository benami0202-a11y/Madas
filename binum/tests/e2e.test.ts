/**
 * End-to-end tests through the running app (browser + HTTP), with the demo data.
 *   npm run seed:demo && npm run build && npm start   # in another terminal
 *   npm run test:e2e
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { chromium, devices, type Browser, type BrowserContext, type Page } from "playwright";
import { adminClient, userClient } from "../scripts/lib";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const OUT = process.env.E2E_OUT ?? path.join(process.cwd(), "test-results");
const PW = process.env.DEMO_PASSWORD ?? "Demo-Binum-2026!";
const CHROME = ["/opt/pw-browsers/chromium-1243/chrome-linux64/chrome"].find(existsSync);
const admin = adminClient();

let browser: Browser;
let A: string, B: string, unitB: string, docB: string;

async function login(ctx: BrowserContext, email: string): Promise<Page> {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill("#email", email);
  await page.fill("#password", PW);
  await Promise.all([page.waitForURL((u) => u.pathname !== "/login" && u.pathname !== "/"), page.click("button:has-text('כניסה')")]);
  return page;
}

before(async () => {
  mkdirSync(OUT, { recursive: true });
  browser = await chromium.launch(CHROME ? { executablePath: CHROME } : {});
  const { data: sites } = await admin.from("sites").select("id, code").in("code", ["DEMO-A", "DEMO-B"]);
  A = sites!.find((s) => s.code === "DEMO-A")!.id;
  B = sites!.find((s) => s.code === "DEMO-B")!.id;
  const { data: u } = await admin.from("units").select("id").eq("site_id", B).eq("lifecycle", "active").limit(1).single();
  unitB = u!.id;
  // a document at site B, uploaded by B's manager
  const mB = await userClient("manager.b.demo@example.com", PW);
  const p = `${B}/e2e-${Date.now()}.txt`;
  await mB.storage.from("docs").upload(p, new Blob(["site B only"]), { contentType: "text/plain" });
  const { data: d, error } = await mB.from("documents").insert({ site_id: B, unit_id: unitB, kind: "other", storage_path: p, file_name: "b.txt", uploaded_by: (await mB.auth.getUser()).data.user!.id }).select("id").single();
  if (error) throw error;
  docB = d!.id;
});
after(async () => { await browser?.close(); });

test("כיתוב זכויות יוצרים בתחתית כל מסך", async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  assert.ok(await page.getByText("כל הזכויות שמורות לאריאל בן עמי").isVisible());
  const p2 = await login(ctx, "manager.a.demo@example.com");
  for (const url of [`/sites/${A}`, `/sites/${A}/count`, `/alerts`, `/reports`]) {
    await p2.goto(BASE + url);
    assert.ok(await p2.getByText("כל הזכויות שמורות לאריאל בן עמי").isVisible(), url);
  }
  await ctx.close();
});

test("1. מנהל אתר א׳ חסום מאתר ב׳ במסכים, בקישורים ישירים, במסמכים ובייצוא", async () => {
  const ctx = await browser.newContext();
  const page = await login(ctx, "manager.a.demo@example.com");
  assert.ok(page.url().includes(`/sites/${A}`), "manager A should land on site A");
  for (const url of [`/sites/${B}`, `/sites/${B}/count`, `/sites/${B}/transfers`, `/units/${unitB}`, `/management`, `/management/stock`, `/management/list?metric=units`, `/admin`]) {
    const r = await page.goto(BASE + url);
    assert.equal(r!.status(), 404, `${url} returned ${r!.status()}`);
  }
  const api = page.request;
  for (const [url, code] of [
    [`/api/export?report=site_inventory&site=${B}&format=xlsx`, 403],
    [`/api/export?report=site_inventory&site=${B}&format=pdf`, 403],
    [`/api/export?report=company_inventory&format=xlsx`, 403],
    [`/api/export?report=faulty&format=xlsx`, 403],
    [`/api/doc/${docB}`, 404],
  ] as const) {
    const r = await api.get(BASE + url, { maxRedirects: 0 });
    assert.equal(r.status(), code, `${url} → ${r.status()}`);
  }
  // own site export works and contains only site A
  const own = await api.get(`${BASE}/api/export?report=site_inventory&site=${A}&format=xlsx`);
  assert.equal(own.status(), 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await own.body()) as unknown as ArrayBuffer);
  const text = JSON.stringify(wb.worksheets.map((w) => w.getSheetValues()));
  assert.ok(!text.includes("אתר דוגמה ב׳"), "site B leaked into A's export");
  // unauthenticated
  const anon = await browser.newContext();
  const r = await anon.request.get(`${BASE}/api/export?report=site_inventory&site=${A}&format=xlsx`, { maxRedirects: 0 });
  assert.equal(r.status(), 401);
  await anon.close(); await ctx.close();
});

test("3+4. ספירה בנייד: טיוטה נשמרת וזמינה ממכשיר אחר; לא נספר ≠ 0; פער מוצג בלי לשנות יתרה", async () => {
  const phone = devices["iPhone 13"];
  const ctx1 = await browser.newContext({ ...phone });
  const page = await login(ctx1, "manager.a.demo@example.com");
  const { data: helmetType } = await admin.from("equipment_types").select("id").eq("catalog_no", 45).single();
  const balance = async (typeId: string) => ((await admin.from("stock_balances").select("quantity").eq("site_id", A).eq("equipment_type_id", typeId)).data ?? []).reduce((s, b) => s + b.quantity, 0);
  // keep the test repeatable: make sure there is stock to count
  if ((await balance(helmetType!.id)) < 5) {
    await admin.from("stock_movements").insert({ site_id: A, equipment_type_id: helmetType!.id, delta: 10, kind: "receipt", source: "e2e top-up", reason: "e2e" });
  }
  const before = await balance(helmetType!.id);
  const { data: wheel } = await admin.from("equipment_types").select("id").eq("catalog_no", 40).single();
  const wheelBefore = await balance(wheel!.id);

  await page.goto(`${BASE}/sites/${A}/count`);
  await Promise.all([page.waitForURL(/\/count\/[0-9a-f-]{36}$/), page.click("button:has-text('ספירה חדשה')")]);
  const countUrl = page.url();
  const helmet = page.getByLabel("כמות שנספרה: קסדת בטיחות");
  assert.equal(await helmet.inputValue(), "", "previous balance must not be pre-filled");
  await helmet.fill(String(before - 2));
  await page.click("button:has-text('שמירת טיוטה')");
  await page.getByText(/טיוטה נשמרה/).waitFor();
  await page.screenshot({ path: path.join(OUT, "count-mobile.png"), fullPage: false });

  // another device
  const ctx2 = await browser.newContext({ ...devices["Pixel 7"] });
  const p2 = await login(ctx2, "manager.a.demo@example.com");
  await p2.goto(countUrl);
  assert.equal(await p2.getByLabel("כמות שנספרה: קסדת בטיחות").inputValue(), String(before - 2));
  assert.equal(await p2.getByLabel("כמות שנספרה: מריצה").inputValue(), "", "uncounted item shows as not counted");
  await p2.getByLabel("שם הסופר").fill("סופר דמו");
  p2.once("dialog", (d) => d.accept());
  await Promise.all([p2.waitForURL(/ok=/), p2.click("button:has-text('הגשת ספירה')")]);
  await p2.getByText("פער -2").waitFor();
  await p2.screenshot({ path: path.join(OUT, "count-gaps-mobile.png"), fullPage: true });
  assert.equal(await balance(helmetType!.id), before, "submit must not change stock");
  assert.equal(await balance(wheel!.id), wheelBefore, "uncounted item must keep its balance");
  const { data: line } = await admin.from("count_lines").select("counted_qty").eq("equipment_type_id", wheel!.id).eq("count_id", countUrl.split("/").pop()!).single();
  assert.equal(line!.counted_qty, null);
  // apply adjustment with reason
  await p2.fill("input[name=reason]", "בדיקת קבלה — פער ספירה");
  await p2.click("button:has-text('עדכון יתרה')");
  await p2.getByText("ההתאמה נרשמה ביומן התנועות").waitFor();
  assert.equal(await balance(helmetType!.id), before - 2);
  await ctx1.close(); await ctx2.close();
});

test("4. קליטת כלי עם תמונה ודיווח תקלה מהנייד, נראים ממכשיר אחר; כלי שלא נבדק אינו תקין", async () => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"] });
  const page = await login(ctx, "manager.a.demo@example.com");
  await page.goto(`${BASE}/sites/${A}/receive`);
  await page.click("button:has-text('סולם אלומיניום')");
  await page.fill("input[name=source]", "ספק דמו E2E");
  const serial = `E2E-${Date.now()}`;
  await page.fill("input[name=serial_0]", serial);
  await page.setInputFiles("input[name=photo_0]", path.join(process.cwd(), "catalog-images/42.jpg"));
  await Promise.all([page.waitForURL(/ok=/), page.click("button:has-text('שמירת קליטה')")]);
  const { data: unit } = await admin.from("units").select("id, photo_path").eq("serial_number", serial).single();
  assert.ok(unit!.photo_path, "photo saved");

  const ctx2 = await browser.newContext();
  const p2 = await login(ctx2, "manager.a.demo@example.com");
  await p2.goto(`${BASE}/units/${unit!.id}`);
  await p2.getByText(serial).waitFor();
  assert.ok(await p2.getByText("דורש בדיקה").first().isVisible(), "uninspected ladder must show 'requires inspection'");
  assert.equal(await p2.getByText("נבדק ונמצא תקין").count(), 0);
  // fault from the phone
  await page.goto(`${BASE}/units/${unit!.id}`);
  await page.click("summary:has-text('דיווח תקלה')");
  await page.fill("textarea[name=description]", "שלב שבור (E2E)");
  await page.setInputFiles("input[name=photo]", path.join(process.cwd(), "catalog-images/42.jpg"));
  await Promise.all([page.waitForURL(/ok=/), page.click("button:has-text('דיווח. הפריט יסומן')")]);
  await p2.reload();
  assert.ok(await p2.getByText("לא זמין לשימוש").isVisible());
  assert.ok(await p2.getByText("שלב שבור (E2E)").last().isVisible());
  await p2.screenshot({ path: path.join(OUT, "unit-card.png"), fullPage: true });
  // the fault photo opens through the protected document link
  const href = await p2.locator("a[href^='/api/doc/']").first().getAttribute("href");
  const r = await p2.request.get(BASE + href!);
  assert.equal(r.status(), 200);
  await ctx.close(); await ctx2.close();
});

test("2. הנהלה רואה את שני האתרים; הדוח תואם למלאי במערכת; PDF בעברית", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await login(ctx, "hanhala.demo@example.com");
  assert.ok(page.url().includes("/management"));
  assert.ok(await page.getByRole("link", { name: "אתר דוגמה א׳ (פיקטיבי)" }).isVisible());
  assert.ok(await page.getByRole("link", { name: "אתר דוגמה ב׳ (פיקטיבי)" }).isVisible());
  await page.screenshot({ path: path.join(OUT, "management.png"), fullPage: true });
  // view-only management cannot open receive (edit) screens
  const r = await page.goto(`${BASE}/sites/${A}/receive`);
  assert.equal(r!.status(), 404);

  const res = await page.request.get(`${BASE}/api/export?report=site_inventory&format=xlsx`);
  assert.equal(res.status(), 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await res.body()) as unknown as ArrayBuffer);
  const unitRows = wb.worksheets[0].rowCount - 3;
  const qtyRows = wb.worksheets[1].rowCount - 3;
  const { count: units } = await admin.from("units").select("id", { count: "exact", head: true }).eq("lifecycle", "active");
  const { count: bal } = await admin.from("stock_balances").select("site_id", { count: "exact", head: true }).gt("quantity", 0);
  assert.equal(unitRows, units, "one row per unit");
  assert.equal(qtyRows, bal);

  const co = await page.request.get(`${BASE}/api/export?report=company_inventory&format=xlsx`);
  const wb2 = new ExcelJS.Workbook();
  await wb2.xlsx.load(Buffer.from(await co.body()) as unknown as ArrayBuffer);
  let total = 0;
  wb2.worksheets[0].eachRow((row, i) => { if (i > 3) total += Number(row.getCell(3).value); });
  const { data: allBal } = await admin.from("stock_balances").select("quantity");
  assert.equal(total, (units ?? 0) + allBal!.reduce((s, b) => s + b.quantity, 0), "company total matches inventory");

  for (const rep of ["site_inventory", "company_inventory", "inspections"]) {
    const pdf = await page.request.get(`${BASE}/api/export?report=${rep}&format=pdf${rep === "site_inventory" ? `&site=${A}` : ""}`);
    assert.equal(pdf.status(), 200);
    const buf = Buffer.from(await pdf.body());
    assert.equal(buf.subarray(0, 4).toString(), "%PDF");
    writeFileSync(path.join(OUT, `${rep}.pdf`), buf);
  }
  await ctx.close();
});

test("שפות: עברית/ערבית מימין לשמאל, אנגלית/רוסית משמאל לימין; כותרת הזכויות נשארת", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const page = await login(ctx, "manager.a.demo@example.com");
  const expect = { he: ["rtl", "דוחות"], en: ["ltr", "Reports"], ar: ["rtl", "التقارير"], ru: ["ltr", "Отчёты"] } as const;
  for (const [lang, [dir, word]] of Object.entries(expect)) {
    await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
    await page.goto(`${BASE}/sites/${A}`);
    assert.equal(await page.getAttribute("html", "dir"), dir, lang);
    assert.equal(await page.getAttribute("html", "lang"), lang);
    assert.ok((await page.locator("header").innerText()).includes(word), `${lang}: nav not translated`);
    assert.ok((await page.locator("footer").innerText()).includes("כל הזכויות שמורות לאריאל בן עמי"));
    await page.screenshot({ path: path.join(OUT, `site-${lang}.png`), fullPage: true });
    const pdf = await page.request.get(`${BASE}/api/export?report=routine&format=pdf&site=${A}`);
    assert.equal(pdf.status(), 200);
    writeFileSync(path.join(OUT, `routine-${lang}.pdf`), Buffer.from(await pdf.body()));
  }
  await ctx.addCookies([{ name: "lang", value: "he", url: BASE }]);
  await ctx.close();
});

test("בדיקה שוטפת בנייד: סימון תקין, הגשה, תאריך בדיקה אחרון מתעדכן; פריט שלא סומן נשאר ״לא נבדק״", async () => {
  const ctx = await browser.newContext({ ...devices["iPhone 13"] });
  const page = await login(ctx, "manager.a.demo@example.com");
  await page.goto(`${BASE}/sites/${A}/checks`);
  await Promise.all([page.waitForURL(/\/checks\/[0-9a-f-]{36}/), page.click("button:has-text('בדיקה שוטפת חדשה')")]);
  const checkId = page.url().split("/").pop()!;
  const okButtons = page.locator("button[aria-pressed]:has-text('תקין')").filter({ hasNotText: "לא" });
  const total = await okButtons.count();
  assert.ok(total >= 2, "nothing to check");
  await okButtons.first().click();
  await page.screenshot({ path: path.join(OUT, "routine-check-mobile.png"), fullPage: true });
  page.once("dialog", (d) => d.accept()); // "N items not marked — submit anyway?"
  await page.click("button:has-text('הגשת בדיקה')");
  await page.waitForSelector("text=הבדיקה הוגשה");
  const { data: items } = await admin.from("site_check_items").select("unit_id, result").eq("check_id", checkId);
  const okUnit = items!.find((i) => i.result === "ok" && i.unit_id);
  assert.ok(okUnit, "OK mark was not saved");
  const { data: v } = await admin.from("v_units").select("routine_status, last_check_at").eq("id", okUnit!.unit_id!).single();
  assert.equal(v!.routine_status, "checked");
  assert.ok(v!.last_check_at);
  assert.equal(items!.filter((i) => i.result === "not_ok").length, 0);
  await ctx.close();
});
