import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { saveRule } from "@/app/actions/admin";
import { Badge, Flash, PageHeader } from "@/components/ui";
import { INSPECTION_REQ, fmtDate } from "@/lib/format";

export default async function RulesPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: types }, { data: rules }] = await Promise.all([
    supabase.from("equipment_types").select("id, name, inspection_required, catalog_no").eq("status", "approved").order("sort_order"),
    supabase.from("inspection_rules").select("*").eq("active", true),
  ]);
  const ruleOf = new Map((rules ?? []).map((r) => [r.equipment_type_id, r]));
  return (
    <>
      <PageHeader title="כללי בדיקה" back="/admin" />
      <Flash sp={sp} />
      <div className="mb-4 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
        המערכת לא קובעת תדירות בדיקה בעצמה ולא מבטיחה עמידה בדרישות החוק. את הכללים מזין ומאשר הגורם המקצועי בחברה, לפי סוג הציוד. לכל כלל רושמים מקור ותאריך אימות. דרישת הבדיקה עצמה (נדרשת / לא נדרשת / לא ידוע) מוגדרת בקטלוג.
      </div>
      <ul className="space-y-2">
        {types?.map((t) => {
          const r = ruleOf.get(t.id);
          return (
            <li key={t.id} className="card p-3">
              <details>
                <summary className="cursor-pointer flex flex-wrap gap-2 items-center">
                  <span className="font-semibold">{t.name}</span>
                  <Badge tone={t.inspection_required === "yes" ? "orange" : t.inspection_required === "no" ? "blue" : "gray"}>בדיקה: {INSPECTION_REQ[t.inspection_required]}</Badge>
                  {r ? <Badge tone={r.verified_at ? "green" : "yellow"}>{r.interval_days ? `כל ${r.interval_days} ימים` : "ללא תדירות"} · {r.verified_at ? `אומת ${fmtDate(r.verified_at)}` : "לא אומת"}</Badge> : <Badge>אין כלל</Badge>}
                </summary>
                <form action={saveRule} className="grid gap-2 sm:grid-cols-4 mt-3 items-end">
                  <input type="hidden" name="equipment_type_id" value={t.id} />
                  <div><label className="label">תדירות (ימים)</label><input className="input" type="number" name="interval_days" min={1} defaultValue={r?.interval_days ?? ""} /></div>
                  <div><label className="label">התראה מראש (ימים)</label><input className="input" type="number" name="warning_days" min={0} defaultValue={r?.warning_days ?? 30} /></div>
                  <div className="sm:col-span-2"><label className="label">מי מוסמך לבדוק</label><input className="input" name="inspector_qualification" defaultValue={r?.inspector_qualification ?? ""} /></div>
                  <div className="sm:col-span-2"><label className="label">מקור הכלל (תקנה / הנחיה / יצרן)</label><input className="input" name="source" defaultValue={r?.source ?? ""} /></div>
                  <div><label className="label">תאריך אימות</label><input className="input" type="date" name="verified_at" defaultValue={r?.verified_at ?? ""} /></div>
                  <div><label className="label">אומת ע״י</label><input className="input" name="verified_by" defaultValue={r?.verified_by ?? ""} /></div>
                  <div className="sm:col-span-3"><label className="label">הערות</label><input className="input" name="notes" defaultValue={r?.notes ?? ""} /></div>
                  <label className="flex gap-2 items-center text-sm"><input type="checkbox" name="requires_certificate" defaultChecked={r?.requires_certificate} /> נדרשת תעודת בדיקה</label>
                  <button className="btn-primary sm:col-span-3">שמירת כלל</button>
                  {r && <label className="flex gap-2 items-center text-sm text-red-700"><input type="checkbox" name="delete" /> ביטול הכלל</label>}
                </form>
              </details>
            </li>
          );
        })}
      </ul>
    </>
  );
}
