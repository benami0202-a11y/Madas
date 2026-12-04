import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { saveSettings } from "@/app/actions/admin";
import { Flash, PageHeader } from "@/components/ui";

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: settings }, { count: pending }] = await Promise.all([
    supabase.from("settings").select("*"),
    supabase.from("equipment_types").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);
  const get = (k: string) => settings?.find((s) => s.key === k)?.value;
  const links = [
    ["/admin/catalog", "קטלוג ציוד ותמונות", pending ? `${pending} הצעות ממתינות` : ""],
    ["/admin/rules", "כללי בדיקה", "תדירות, הסמכה, מקור ותאריך אימות"],
    ["/admin/sites", "אתרים", ""],
    ["/admin/users", "משתמשים והרשאות", "הזמנה, שיוך לאתרים"],
    ["/admin/audit", "יומן שינויים", "מי שינה מה ומתי"],
  ];
  return (
    <>
      <PageHeader title="ניהול מערכת" />
      <Flash sp={sp} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 mb-6">
        {links.map(([h, l, d]) => <Link key={h} href={h} className="card p-4 hover:border-brand-600"><div className="font-bold">{l}</div><div className="text-sm text-slate-600">{d}</div></Link>)}
      </div>
      <form action={saveSettings} className="card p-4 space-y-3 max-w-xl">
        <h2 className="font-bold">כללי חברה</h2>
        <label className="flex items-center gap-2"><input type="checkbox" name="return_requires_pass_inspection" defaultChecked={get("return_requires_pass_inspection") === true} className="h-5 w-5" /> החזרה לשימוש אחרי תקלה מחייבת בדיקה תקינה חדשה</label>
        <div><label className="label">מספר ימים שאחריהם ספירה נחשבת חסרה</label><input className="input" type="number" name="count_overdue_days" defaultValue={Number(get("count_overdue_days") ?? 30)} min={1} /></div>
        <button className="btn-primary">שמירה</button>
      </form>
    </>
  );
}
