import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { inviteUser, saveMembership, saveProfile } from "@/app/actions/admin";
import { Badge, Flash, PageHeader } from "@/components/ui";

export default async function AdminUsers({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string; user?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: profiles }, { data: members }, { data: sites }] = await Promise.all([
    supabase.from("profiles").select("*").order("full_name"),
    supabase.from("site_members").select("*"),
    supabase.from("sites").select("id, name, code").order("name"),
  ]);
  const siteName = new Map((sites ?? []).map((s) => [s.id, s.name]));
  const sel = profiles?.find((p) => p.id === sp.user);
  const access = (p: NonNullable<typeof profiles>[number]) => p.is_admin ? "admin" : p.is_management ? (p.management_can_edit ? "management_edit" : "management") : "";
  const accessLabel: Record<string, string> = { "": "לפי שיוך לאתרים בלבד", management: "צפייה וייצוא בכל האתרים", management_edit: "צפייה, ייצוא ועריכה בכל האתרים", admin: "מנהל מערכת" };
  return (
    <>
      <PageHeader title="משתמשים והרשאות" subtitle="אין הרשמה עצמית. משתמשים מצטרפים בהזמנה בלבד" back="/admin" />
      <Flash sp={sp} />
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="space-y-3">
          <details className="card p-4" open={!profiles?.length}>
            <summary className="font-bold cursor-pointer">+ הזמנת משתמש</summary>
            <form action={inviteUser} className="space-y-2 mt-3">
              <input className="input" name="email" type="email" placeholder="דוא״ל" required dir="ltr" />
              <input className="input" name="full_name" placeholder="שם מלא" required />
              <input className="input" name="job_title" placeholder="תפקיד" />
              <button className="btn-primary w-full">שליחת הזמנה</button>
            </form>
          </details>
          <ul className="card divide-y">
            {profiles?.map((p) => (
              <li key={p.id}><Link href={`/admin/users?user=${p.id}`} className={`block p-3 hover:bg-slate-50 ${p.id === sp.user ? "bg-brand-50" : ""}`}>
                <div className="font-semibold">{p.full_name || "(ללא שם)"} {!p.active && <Badge tone="gray">מושבת</Badge>}</div>
                <div className="text-xs text-slate-500">{p.job_title} · {accessLabel[access(p)]} · {members?.filter((m) => m.user_id === p.id).length ?? 0} אתרים</div>
              </Link></li>
            ))}
          </ul>
        </section>
        <section className="lg:col-span-2">
          {!sel ? <div className="card p-6 text-slate-500">בחרו משתמש מהרשימה.</div> : (
            <div className="space-y-4">
              <form action={saveProfile} className="card p-4 grid gap-2 sm:grid-cols-2">
                <input type="hidden" name="id" value={sel.id} />
                <div><label className="label">שם</label><input className="input" name="full_name" defaultValue={sel.full_name} /></div>
                <div><label className="label">תפקיד</label><input className="input" name="job_title" defaultValue={sel.job_title} /></div>
                <div><label className="label">טלפון</label><input className="input" name="phone" defaultValue={sel.phone} dir="ltr" /></div>
                <div><label className="label">הרשאה כלל־חברתית</label>
                  <select className="input" name="global_access" defaultValue={access(sel)}>{Object.entries(accessLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                <label className="flex gap-2 items-center"><input type="checkbox" name="active" defaultChecked={sel.active} className="h-5 w-5" /> משתמש פעיל</label>
                <button className="btn-primary">שמירה</button>
              </form>
              <div className="card p-4">
                <h2 className="font-bold mb-2">שיוך לאתרים</h2>
                <ul className="space-y-2 mb-4">
                  {members?.filter((m) => m.user_id === sel.id).map((m) => (
                    <li key={m.site_id}>
                      <form action={saveMembership} className="flex flex-wrap gap-2 items-center border rounded-xl p-2">
                        <input type="hidden" name="user_id" value={sel.id} /><input type="hidden" name="site_id" value={m.site_id} />
                        <span className="font-semibold min-w-32">{siteName.get(m.site_id)}</span>
                        <select className="input !w-auto !min-h-10 !py-1" name="role" defaultValue={m.role}><option value="manager">מנהל אתר / פרויקט</option><option value="inspector">בודק / ממונה בטיחות</option></select>
                        <label className="text-sm flex gap-1 items-center"><input type="checkbox" name="can_record_inspections" defaultChecked={m.can_record_inspections} /> מתעד בדיקות</label>
                        <label className="text-sm flex gap-1 items-center"><input type="checkbox" name="can_approve_return" defaultChecked={m.can_approve_return} /> מאשר החזרה לשימוש</label>
                        <button className="btn-secondary btn-sm">עדכון</button>
                        <label className="text-sm flex gap-1 items-center text-red-700"><input type="checkbox" name="remove" /> הסרה</label>
                      </form>
                    </li>
                  ))}
                </ul>
                <form action={saveMembership} className="flex flex-wrap gap-2 items-center">
                  <input type="hidden" name="user_id" value={sel.id} />
                  <select className="input !w-auto" name="site_id" required>{sites?.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</select>
                  <select className="input !w-auto" name="role"><option value="manager">מנהל אתר / פרויקט</option><option value="inspector">בודק / ממונה בטיחות</option></select>
                  <label className="text-sm flex gap-1 items-center"><input type="checkbox" name="can_record_inspections" /> מתעד בדיקות</label>
                  <label className="text-sm flex gap-1 items-center"><input type="checkbox" name="can_approve_return" /> מאשר החזרה לשימוש</label>
                  <button className="btn-primary btn-sm">הוספת שיוך</button>
                </form>
              </div>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
