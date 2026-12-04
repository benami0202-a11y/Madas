import { NextResponse, type NextRequest } from "next/server";
import { getCtx, sitePerms } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { filtersFrom } from "@/lib/metrics";
import { REPORTS, buildReport } from "@/lib/reports";
import { toPdf, toXlsx } from "@/lib/export";
import { todayIL } from "@/lib/format";
import { getLocale } from "@/lib/i18n/server";

/**
 * Export endpoint. Two layers: (1) explicit check here — company-wide reports need the
 * company-wide permission, site reports need access to that site; (2) every query runs as
 * the user, so RLS filters rows regardless.
 */
export async function GET(req: NextRequest) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "לא מחובר" }, { status: 401 });
  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  const kind = sp.report;
  const format = sp.format === "xlsx" ? "xlsx" : "pdf";
  const def = REPORTS[kind];
  if (!def) return NextResponse.json({ error: "דוח לא מוכר" }, { status: 400 });
  const f = filtersFrom(sp);
  if (f.site && !/^[0-9a-f-]{36}$/i.test(f.site)) return NextResponse.json({ error: "אתר לא תקין" }, { status: 400 });
  if (!ctx.isManagement) {
    if (def.needsManagement) return NextResponse.json({ error: "אין הרשאה לדוח כלל־חברתי" }, { status: 403 });
    if (!f.site) return NextResponse.json({ error: "יש לבחור אתר" }, { status: 403 });
    if (!sitePerms(ctx, f.site).canView) return NextResponse.json({ error: "אין הרשאה לאתר זה" }, { status: 403 });
  }
  const supabase = await createClient();
  const { data: sites } = await supabase.from("sites").select("id, name, code");
  if (f.site && !sites?.some((s) => s.id === f.site)) return NextResponse.json({ error: "אין הרשאה לאתר זה" }, { status: 403 });
  const report = await buildReport(supabase, kind, f, new Map((sites ?? []).map((s) => [s.id, s.name])), await getLocale());
  const code = f.site ? sites!.find((s) => s.id === f.site)!.code : "all";
  const filename = `binum-${kind}-${code}-${todayIL()}.${format}`;
  const body = format === "xlsx" ? await toXlsx(report) : await toPdf(report);
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
