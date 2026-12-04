/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCtx, sitePerms } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { signPaths } from "@/lib/images";
import type { UnitRow } from "@/lib/data";
import { getLocale, getT } from "@/lib/i18n/server";
import { localName } from "@/lib/i18n/translate";
import { addInspection, editUnit, reportFault, retireUnit, returnToService, setUnitPhoto, updateFault, uploadDocument } from "@/app/actions/site";
import { Badge, Empty, Flash, PageHeader, StatusBadge } from "@/components/ui";
import { TypeImage } from "@/components/TypeImage";
import { CHECK_RESULT, ROUTINE_STATUS, CONDITION, DOC_KIND, EVENT, FAULT_STATUS, INSPECTION_REQ, INSPECTION_STATUS, LIFECYCLE, OWNERSHIP, RESULT, fmtDate, fmtDateTime, todayIL } from "@/lib/format";

export default async function UnitPage({ params, searchParams }: { params: Promise<{ unitId: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { unitId } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(unitId)) notFound();
  const ctx = await requireCtx();
  const supabase = await createClient();
  const { data: unitRaw } = await supabase.from("v_units").select("*").eq("id", unitId).maybeSingle();
  if (!unitRaw) notFound(); // not existing OR not permitted — same answer
  const u = unitRaw as UnitRow;
  const [{ data: type }, { data: site }, { data: inspections }, { data: faults }, { data: docs }, { data: events }, { data: rule }] = await Promise.all([
    supabase.from("equipment_types").select("*").eq("id", u.equipment_type_id).single(),
    supabase.from("sites").select("id, name, code").eq("id", u.site_id).maybeSingle(),
    supabase.from("inspections").select("*").eq("unit_id", unitId).order("inspected_at", { ascending: false }).order("created_at", { ascending: false }),
    supabase.from("faults").select("*").eq("unit_id", unitId).order("created_at", { ascending: false }),
    supabase.from("documents").select("*").eq("unit_id", unitId).order("uploaded_at", { ascending: false }),
    supabase.from("unit_events").select("*").eq("unit_id", unitId).order("at", { ascending: false }).limit(100),
    supabase.from("inspection_rules").select("*").eq("equipment_type_id", u.equipment_type_id).eq("active", true).maybeSingle(),
  ]);
  const { data: routine } = await supabase.from("site_check_items")
    .select("id, result, note, check:site_checks!inner(id, site_id, check_date, checked_by_name, status)")
    .eq("unit_id", unitId).eq("check.status", "submitted").limit(200);
  const routineRows = ((routine ?? []) as unknown as { id: number; result: string | null; note: string; check: { id: string; site_id: string; check_date: string; checked_by_name: string } }[])
    .sort((a, b) => b.check.check_date.localeCompare(a.check.check_date));
  const t = await getT();
  const locale = await getLocale();
  const typeLabel = localName(locale, type) || u.type_name;
  const perms = sitePerms(ctx, u.site_id);
  const active = u.lifecycle === "active";
  const [typeImg, photo] = await Promise.all([
    signPaths(supabase, "catalog", [type?.image_path]),
    signPaths(supabase, "docs", [u.photo_path]),
  ]);
  const docsByInspection = new Map<string, typeof docs>();
  const docsByFault = new Map<string, typeof docs>();
  for (const d of docs ?? []) {
    if (d.inspection_id) docsByInspection.set(d.inspection_id, [...(docsByInspection.get(d.inspection_id) ?? []), d]);
    if (d.fault_id) docsByFault.set(d.fault_id, [...(docsByFault.get(d.fault_id) ?? []), d]);
  }
  const certMissing = rule?.requires_certificate && (inspections ?? []).length > 0 && !(docsByInspection.get(inspections![0].id)?.length);
  const docLink = (d: { id: string; file_name: string; kind: string }) => (
    <a key={d.id} className="link text-sm" href={`/api/doc/${d.id}`} target="_blank" rel="noopener">📎 {t(DOC_KIND[d.kind])}: <bdi dir="auto">{d.file_name}</bdi></a>
  );

  return (
    <>
      <PageHeader icon="🛠️" title={typeLabel} subtitle={<span className="font-mono">{u.code}</span>} back={site ? `/sites/${site.id}` : "/sites"} />
      <Flash sp={sp} />
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card p-4 lg:col-span-2">
          <div className="flex flex-wrap gap-4">
            <div className="flex gap-3">
              <TypeImage url={type?.image_path ? typeImg.get(type.image_path) : undefined} sourceUrl={type?.image_source_url} alt={typeLabel} size={110} illustration={type?.image_is_illustration} />
              <figure className="flex flex-col items-center">
                {u.photo_path && photo.get(u.photo_path)
                  ? <a href={photo.get(u.photo_path)} target="_blank" rel="noopener"><img src={photo.get(u.photo_path)} alt={t("תמונה מהשטח")} className="h-[110px] w-[110px] object-cover rounded-lg border" /></a>
                  : <div className="h-[110px] w-[110px] rounded-lg border border-dashed border-slate-300 text-xs text-slate-500 flex items-center justify-center text-center p-1">{t("אין תמונה מהשטח")}</div>}
                <figcaption className="text-[10px] text-slate-400 mt-0.5">{t("תמונה מהשטח")}</figcaption>
              </figure>
            </div>
            <div className="flex-1 min-w-56 space-y-2">
              <div className="flex flex-wrap gap-2">
                <StatusBadge map={LIFECYCLE} value={u.lifecycle} />
                <StatusBadge map={CONDITION} value={u.condition} />
                {active && (u.available ? <Badge tone="green">{t("זמין לשימוש")}</Badge> : <Badge tone="red">{t("לא זמין לשימוש")}</Badge>)}
              </div>
              <div className="flex flex-wrap gap-2 items-center"><span className="text-sm text-slate-600">{t("סטטוס בדיקה")}:</span><StatusBadge map={INSPECTION_STATUS} value={u.inspection_status} /></div>
              {active && <div className="flex flex-wrap gap-2 items-center"><span className="text-sm text-slate-600">{t("בדיקה שוטפת")}:</span><StatusBadge map={ROUTINE_STATUS} value={u.routine_status} /></div>}
              {certMissing && <Badge tone="orange">{t("חסרה תעודת בדיקה לבדיקה האחרונה")}</Badge>}
            </div>
          </div>
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 mt-4 text-sm">
            {[
              [t("אתר"), site?.name ?? "—"], [t("מיקום"), u.location || "—"], [t("בעלות"), `${t(OWNERSHIP[u.ownership])}${u.owner_name ? ` · ${u.owner_name}` : ""}`],
              [t("דגם"), u.model || "—"], [t("מספר סידורי"), u.serial_number || "—"], [t("תאריך קבלה"), fmtDate(u.received_at)],
              [t("בדיקה אחרונה"), u.last_inspected_at ? `${fmtDate(u.last_inspected_at)} · ${t(RESULT[u.last_result!]?.label ?? "")}` : t("אין תיעוד")],
              [t("בודק אחרון"), u.last_inspector_name ? `${u.last_inspector_name}${u.last_inspector_role ? ` (${u.last_inspector_role})` : ""}` : "—"],
              [t("בדיקה הבאה"), u.next_due ? fmtDate(u.next_due) : t("לא הוגדר")],
              [t("בדיקה שוטפת אחרונה"), u.last_check_at ? `${fmtDate(u.last_check_at)} · ${t(CHECK_RESULT[u.last_check_result ?? ""]?.label ?? t("לא נבדק"))}${u.last_check_by ? ` · ${u.last_check_by}` : ""}` : t("לא נבדק מעולם")],
              [t("תיקון אחרון"), u.last_repair_at ? fmtDate(u.last_repair_at) : "—"],
              [t("דרישת בדיקה (מדיניות)"), t(INSPECTION_REQ[u.inspection_required])],
              [t("כלל בדיקה"), rule ? `${rule.interval_days ? t("כל {n} ימים", { n: rule.interval_days }) : t("ללא תדירות")}${rule.verified_at ? ` · ${t("אומת")} ${fmtDate(rule.verified_at)}` : ` · ${t("לא אומת")}`}` : t("לא הוגדר")],
              [t("הערות"), u.notes || "—"],
            ].map(([k, v]) => <div key={k}><dt className="text-slate-500">{t(k)}</dt><dd className="font-medium">{v}</dd></div>)}
          </dl>
          {rule?.source && <p className="text-xs text-slate-500 mt-2">{t("מקור הכלל:")} {rule.source}</p>}
        </section>

        <section className="space-y-3">
          {active && (perms.canEdit || perms.canInspect) && (
            <details className="card p-4" open={false}>
              <summary className="font-bold cursor-pointer">{t("🔧 דיווח תקלה")}</summary>
              <form action={reportFault} className="space-y-2 mt-3">
                <input type="hidden" name="unit_id" value={u.id} />
                <div><label className="label">{t("תאריך")}</label><input className="input" type="date" name="reported_at" defaultValue={todayIL()} /></div>
                <div><label className="label">{t("תיאור התקלה")}</label><textarea className="input" name="description" required rows={2} /></div>
                <div><label className="label">{t("אחראי לטיפול")}</label><input className="input" name="responsible" /></div>
                <div><label className="label">{t("תמונה")}</label><input className="input" type="file" name="photo" accept="image/*" capture="environment" /></div>
                <button className="btn-danger w-full">{t("דיווח. הפריט יסומן כלא זמין")}</button>
              </form>
            </details>
          )}
          {active && perms.canInspect && (
            <details className="card p-4">
              <summary className="font-bold cursor-pointer">{t("✅ תיעוד בדיקה")}</summary>
              <form action={addInspection} className="space-y-2 mt-3">
                <input type="hidden" name="unit_id" value={u.id} />
                <div className="grid grid-cols-2 gap-2">
                  <div><label className="label">{t("תאריך בדיקה")}</label><input className="input" type="date" name="inspected_at" defaultValue={todayIL()} required /></div>
                  <div><label className="label">{t("תוצאה")}</label><select className="input" name="result" required defaultValue=""><option value="" disabled>{t("בחירה")}</option><option value="pass">{t("תקין")}</option><option value="fail">{t("לא תקין")}</option></select></div>
                </div>
                <div><label className="label">{t("שם הבודק")}</label><input className="input" name="inspector_name" defaultValue={ctx.profile.full_name} required /></div>
                <div><label className="label">{t("תפקיד / הסמכה")}</label><input className="input" name="inspector_role" defaultValue={ctx.profile.job_title} /></div>
                <div><label className="label">{t("מועד בדיקה הבא (אם נקבע)")}</label><input className="input" type="date" name="next_due" /></div>
                <div><label className="label">{t("הערות")}</label><textarea className="input" name="notes" rows={2} /></div>
                <div><label className="label">{t("תעודת בדיקה / תמונה")}</label><input className="input" type="file" name="certificate" accept="image/*,application/pdf" /></div>
                <button className="btn-primary w-full">{t("שמירת בדיקה")}</button>
              </form>
            </details>
          )}
          {(perms.canEdit || perms.canInspect) && active && (
            <details className="card p-4">
              <summary className="font-bold cursor-pointer">{t("📎 העלאת מסמך / תמונה")}</summary>
              <form action={uploadDocument} className="space-y-2 mt-3">
                <input type="hidden" name="unit_id" value={u.id} />
                <select className="input" name="kind">{Object.entries(DOC_KIND).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select>
                <select className="input" name="fault_id" defaultValue=""><option value="">{t("לא משויך לתקלה")}</option>{faults?.filter((f) => f.status !== "closed").map((f) => <option key={f.id} value={f.id}>{t("תקלה מ־")}{fmtDate(f.reported_at)}: {f.description.slice(0, 30)}</option>)}</select>
                <input className="input" type="file" name="file" required accept="image/*,application/pdf" />
                <button className="btn-secondary w-full">{t("העלאה")}</button>
              </form>
              {perms.canEdit && (
                <form action={setUnitPhoto} className="space-y-2 mt-3 border-t pt-3">
                  <input type="hidden" name="unit_id" value={u.id} />
                  <label className="label">{t("החלפת תמונה מהשטח")}</label>
                  <input className="input" type="file" name="photo" required accept="image/*" capture="environment" />
                  <button className="btn-secondary w-full">{t("שמירת תמונה")}</button>
                </form>
              )}
            </details>
          )}
          {perms.canEdit && active && (
            <details className="card p-4">
              <summary className="font-bold cursor-pointer">{t("✏️ עריכת פרטים")}</summary>
              <form action={editUnit} className="space-y-2 mt-3">
                <input type="hidden" name="unit_id" value={u.id} />
                <div><label className="label">{t("מיקום")}</label><input className="input" name="location" defaultValue={u.location} /></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label className="label">{t("בעלות")}</label><select className="input" name="ownership" defaultValue={u.ownership}><option value="binum">{t("בינום")}</option><option value="contractor">{t("קבלן")}</option><option value="rental">{t("שכירות")}</option></select></div>
                  <div><label className="label">{t("שם בעלים")}</label><input className="input" name="owner_name" defaultValue={u.owner_name} /></div>
                  <div><label className="label">{t("דגם")}</label><input className="input" name="model" defaultValue={u.model} /></div>
                  <div><label className="label">{t("מס׳ סידורי")}</label><input className="input" name="serial_number" defaultValue={u.serial_number} dir="ltr" /></div>
                  <div><label className="label">{t("תאריך קבלה")}</label><input className="input" type="date" name="received_at" defaultValue={u.received_at ?? ""} /></div>
                  <div><label className="label">{t("מועד בדיקה הבא (ידני)")}</label><input className="input" type="date" name="next_inspection_override" defaultValue={u.next_inspection_override ?? ""} /></div>
                </div>
                <div><label className="label">{t("הערות")}</label><textarea className="input" name="notes" defaultValue={u.notes} rows={2} /></div>
                <button className="btn-secondary w-full">{t("שמירה")}</button>
              </form>
              <form action={retireUnit} className="space-y-2 mt-4 border-t pt-3">
                <input type="hidden" name="unit_id" value={u.id} />
                <div className="font-semibold text-sm">{t("הוצאה מהמלאי הפעיל (ההיסטוריה נשמרת)")}</div>
                <select className="input" name="lifecycle"><option value="disposed">{t("גריעה / השבתה")}</option><option value="lost">{t("אבד / לא נמצא")}</option></select>
                <input className="input" name="reason" required placeholder={t("סיבה (חובה)")} />
                <button className="btn-secondary w-full text-red-700">{t("הוצאה מהמלאי")}</button>
              </form>
            </details>
          )}
        </section>
      </div>

      <section className="card p-4 mt-4">
        <h2 className="font-bold text-lg mb-2">{t("תקלות")}</h2>
        {!faults?.length ? <Empty>{t("אין תקלות מתועדות.")}</Empty> : (
          <ul className="space-y-3">
            {faults.map((f) => (
              <li key={f.id} className="border border-slate-200 rounded-xl p-3">
                <div className="flex flex-wrap justify-between gap-2"><div className="font-semibold">{fmtDate(f.reported_at)} · {f.description}</div><StatusBadge map={FAULT_STATUS} value={f.status} /></div>
                <div className="text-sm text-slate-600">{t("אחראי:")} {f.responsible || "—"}{f.repair_notes && ` · ${t("תיקון")}: ${f.repair_notes}`}{f.repaired_at && ` · ${t("תאריך תיקון")}: ${fmtDate(f.repaired_at)}`}{f.closed_at && ` · ${t("נסגרה")} ${fmtDateTime(f.closed_at)}`}</div>
                <div className="flex flex-col gap-1 mt-1">{docsByFault.get(f.id)?.map((d) => docLink(d))}</div>
                {f.status !== "closed" && perms.canEdit && (
                  <form action={updateFault} className="mt-2 grid gap-2 sm:grid-cols-5">
                    <input type="hidden" name="unit_id" value={u.id} /><input type="hidden" name="fault_id" value={f.id} />
                    <select className="input" name="status" defaultValue={f.status}><option value="open">{t("פתוחה")}</option><option value="in_progress">{t("בטיפול")}</option><option value="repaired">{t("תוקן, ממתין לאישור")}</option></select>
                    <input className="input" name="responsible" defaultValue={f.responsible} placeholder={t("אחראי")} />
                    <input className="input" name="repair_notes" defaultValue={f.repair_notes} placeholder={t("תיעוד התיקון")} />
                    <input className="input" type="date" name="repaired_at" defaultValue={f.repaired_at ?? ""} title={t("תאריך תיקון")} aria-label={t("תאריך תיקון")} />
                    <button className="btn-secondary">{t("עדכון")}</button>
                  </form>
                )}
                {f.status !== "closed" && perms.canApproveReturn && (
                  <form action={returnToService} className="mt-2 flex flex-wrap gap-2">
                    <input type="hidden" name="unit_id" value={u.id} /><input type="hidden" name="fault_id" value={f.id} />
                    <input className="input flex-1 min-w-48" name="notes" placeholder={t("אישור ותיעוד התיקון")} required />
                    <label className="flex items-center gap-1 text-sm">{t("תאריך תיקון")} <input className="input !w-auto" type="date" name="repaired_at" defaultValue={f.repaired_at ?? todayIL()} required /></label>
                    <button className="btn-primary">{t("אישור החזרה לשימוש")}</button>
                  </form>
                )}
                {f.status !== "closed" && <p className="text-xs text-slate-500 mt-1">{t("החזרה לשימוש מחייבת תאריך תיקון, תיעוד תיקון, מסמך או תמונה מצורפים לתקלה, ואישור של בעל הרשאה.")}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card p-4 mt-4">
        <h2 className="font-bold text-lg mb-2">{t("היסטוריית בדיקות שוטפות")}</h2>
        {!routineRows.length ? <Empty>{t("הפריט לא נבדק עדיין בבדיקה שוטפת.")}</Empty> : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>{t("תאריך")}</th><th>{t("תוצאה")}</th><th>{t("בודק")}</th><th>{t("הערות")}</th></tr></thead>
              <tbody>
                {routineRows.map((r) => (
                  <tr key={r.id}>
                    <td><Link className="link" href={`/sites/${r.check.site_id}/checks/${r.check.id}`}>{fmtDate(r.check.check_date)}</Link></td>
                    <td><StatusBadge map={CHECK_RESULT} value={r.result ?? "none"} /></td>
                    <td>{r.check.checked_by_name || "—"}</td><td>{r.note || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card p-4 mt-4">
        <h2 className="font-bold text-lg mb-2">{t("היסטוריית בדיקות")}</h2>
        {!inspections?.length ? <Empty>{t("אין בדיקות מתועדות. הפריט לא מוצג כתקין.")}</Empty> : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>{t("תאריך")}</th><th>{t("תוצאה")}</th><th>{t("בודק")}</th><th>{t("תפקיד")}</th><th>{t("בדיקה הבאה")}</th><th>{t("הערות")}</th><th>{t("מסמכים")}</th></tr></thead>
              <tbody>
                {inspections.map((i) => (
                  <tr key={i.id}>
                    <td>{fmtDate(i.inspected_at)}</td><td><StatusBadge map={RESULT} value={i.result} /></td><td>{i.inspector_name}</td><td>{i.inspector_role || "—"}</td>
                    <td>{fmtDate(i.next_due)}</td><td>{i.notes || "—"}</td>
                    <td>{docsByInspection.get(i.id)?.map((d) => docLink(d)) ?? <span className="text-slate-400">{t("אין")}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2 mt-4">
        <section className="card p-4">
          <h2 className="font-bold text-lg mb-2">{t("מסמכים ותמונות")}</h2>
          {!docs?.length ? <Empty>{t("אין מסמכים.")}</Empty> : <ul className="space-y-1">{docs.map((d) => <li key={d.id}>docLink(d) <span className="text-xs text-slate-500">{fmtDateTime(d.uploaded_at)}</span></li>)}</ul>}
        </section>
        <section className="card p-4">
          <h2 className="font-bold text-lg mb-2">{t("יומן פעולות ושיוך")}</h2>
          <ul className="space-y-1 text-sm">
            {events?.map((e) => <li key={e.id}><span className="text-slate-500">{fmtDateTime(e.at)}</span> · {t(EVENT[e.event] ?? e.event)}{e.details?.reason ? ` · ${e.details.reason}` : ""}{e.details?.source ? ` · ${t("מקור")}: ${e.details.source}` : ""}</li>)}
          </ul>
          <Link href={`/reports?site=${u.site_id}`} className="link text-sm mt-2 inline-block">{t("יומן העברות מלא בדוחות")}</Link>
        </section>
      </div>
    </>
  );
}
