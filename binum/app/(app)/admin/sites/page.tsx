import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { saveSite } from "@/app/actions/admin";
import { Badge, Flash, PageHeader } from "@/components/ui";
import { getT } from "@/lib/i18n/server";

export default async function AdminSites({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const t = await getT();
  await requireAdmin();
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: sites } = await supabase.from("sites").select("*").order("code");
  const row = (s?: NonNullable<typeof sites>[number]) => (
    <form action={saveSite} className="grid gap-2 sm:grid-cols-6 items-end">
      {s && <input type="hidden" name="id" value={s.id} />}
      <div><label className="label">{t("קוד")}</label><input className="input" name="code" defaultValue={s?.code} required dir="ltr" /></div>
      <div className="sm:col-span-2"><label className="label">{t("שם")}</label><input className="input" name="name" defaultValue={s?.name} required /></div>
      <div className="sm:col-span-2"><label className="label">{t("כתובת")}</label><input className="input" name="address" defaultValue={s?.address} /></div>
      <div className="flex items-center gap-3"><label className="flex gap-1 items-center text-sm"><input type="checkbox" name="active" defaultChecked={s?.active ?? true} /> {t("פעיל")}</label><button className="btn-primary btn-sm">{s ? t("שמירה") : t("הוספה")}</button></div>
    </form>
  );
  return (
    <>
      <PageHeader title={t("אתרים")} subtitle={t("{n} אתרים. להקמה מרוכזת: scripts/import.ts עם קובץ CSV (ראו import-templates)", { n: sites?.length ?? 0 })} back="/admin" />
      <Flash sp={sp} />
      <div className="card p-4 mb-4"><h2 className="font-bold mb-2">{t("אתר חדש")}</h2>{row()}</div>
      <ul className="space-y-2">{sites?.map((s) => <li key={s.id} className="card p-3">{s.is_demo && <Badge tone="orange">{t("דמו")}</Badge>}{row(s)}</li>)}</ul>
    </>
  );
}
