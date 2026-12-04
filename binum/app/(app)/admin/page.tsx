import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { saveSettings } from "@/app/actions/admin";
import { Flash, PageHeader } from "@/components/ui";
import { getT } from "@/lib/i18n/server";

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const t = await getT();
  await requireAdmin();
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: settings }, { count: pending }] = await Promise.all([
    supabase.from("settings").select("*"),
    supabase.from("equipment_types").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);
  const get = (k: string) => settings?.find((s) => s.key === k)?.value;
  const links = [
    ["/admin/catalog", t("קטלוג ציוד ותמונות"), pending ? t("{n} הצעות ממתינות", { n: pending }) : ""],
    ["/admin/rules", t("כללי בדיקה"), t("תדירות, הסמכה, מקור ותאריך אימות")],
    ["/admin/sites", t("אתרים"), ""],
    ["/admin/users", t("משתמשים והרשאות"), t("הזמנה, שיוך לאתרים")],
    ["/admin/audit", t("יומן שינויים"), t("מי שינה מה ומתי")],
  ];
  return (
    <>
      <PageHeader title={t("ניהול מערכת")} />
      <Flash sp={sp} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 mb-6">
        {links.map(([h, l, d]) => <Link key={h} href={h} className="card p-4 hover:border-brand-600"><div className="font-bold">{l}</div><div className="text-sm text-slate-600">{d}</div></Link>)}
      </div>
      <form action={saveSettings} className="card p-4 space-y-3 max-w-xl">
        <h2 className="font-bold">{t("כללי חברה")}</h2>
        <label className="flex items-center gap-2"><input type="checkbox" name="return_requires_pass_inspection" defaultChecked={get("return_requires_pass_inspection") === true} className="h-5 w-5" /> {t("החזרה לשימוש אחרי תקלה מחייבת בדיקה תקינה חדשה")}</label>
        <div><label className="label">{t("מספר ימים שאחריהם ספירה נחשבת חסרה")}</label><input className="input" type="number" name="count_overdue_days" defaultValue={Number(get("count_overdue_days") ?? 30)} min={1} /></div>
        <div>
          <label className="label">{t("תדירות בדיקה שוטפת באתר (ימים)")}</label>
          <input className="input" type="number" name="routine_check_days" defaultValue={Number(get("routine_check_days") ?? 7)} min={1} max={365} />
          <p className="text-xs text-slate-500 mt-1">{t("ברירת מחדל: 7 ימים. את התדירות קובעים הממונה על הבטיחות והחברה לפי סוג הציוד והדין. פריט שלא נבדק בפרק הזמן הזה מסומן ״לא נבדק — באיחור״.")}</p>
        </div>
        <button className="btn-primary">{t("שמירה")}</button>
      </form>
    </>
  );
}
