import Link from "next/link";
import { requireSite } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getSiteStock } from "@/lib/data";
import { getT } from "@/lib/i18n/server";
import { startCheck } from "@/app/actions/checks";
import { Badge, Empty, Flash, PageHeader, Stat } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/format";

export default async function ChecksPage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { siteId } = await params;
  const sp = await searchParams;
  const { site, perms, supabase } = await requireSite(siteId);
  const t = await getT();
  const [{ data: checks }, stock, { data: setting }] = await Promise.all([
    supabase.from("site_checks").select("*").eq("site_id", siteId).order("created_at", { ascending: false }).limit(60),
    getSiteStock(supabase, siteId),
    (await createClient()).from("settings").select("value").eq("key", "routine_check_days").maybeSingle(),
  ]);
  const days = Number(setting?.value ?? 7);
  const checked = stock.units.filter((u) => u.routine_status === "checked").length;
  const overdue = stock.units.filter((u) => u.routine_status === "overdue").length;
  const never = stock.units.filter((u) => u.routine_status === "never").length;
  const canCheck = perms.canEdit || perms.canInspect;
  return (
    <>
      <PageHeader icon="🔎" title={t("בדיקה שוטפת באתר")} subtitle={site.name} back={`/sites/${siteId}`}
        actions={canCheck && <form action={startCheck.bind(null, siteId)}><button className="btn-primary">{t("בדיקה שוטפת חדשה")}</button></form>} />
      <Flash sp={sp} />
      <div className="mb-4 rounded-2xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
        {t("מעבר מהיר על הציוד באתר: לכל פריט מסמנים תקין או לא תקין, ומה שלא סומן נשאר ״לא נבדק״. פריט שסומן לא תקין נפתחת לו תקלה והוא מסומן כלא זמין. תדירות לפי החלטת החברה: כל {d} ימים. זו לא תחליף לבדיקה תקופתית של בודק מוסמך.", { d: days })}
      </div>
      <div className="grid grid-cols-3 gap-2 mb-4">
        <Stat label={t("נבדקו בתקופה")} value={checked} tone="green" />
        <Stat label={t("לא נבדקו — באיחור")} value={overdue} tone={overdue ? "red" : undefined} />
        <Stat label={t("לא נבדקו מעולם")} value={never} tone={never ? "yellow" : undefined} />
      </div>
      {!checks?.length && <Empty>{t("עדיין לא בוצעו בדיקות שוטפות באתר.")}</Empty>}
      <ul className="space-y-2">
        {checks?.map((c) => (
          <li key={c.id}>
            <Link href={`/sites/${siteId}/checks/${c.id}`} className="card p-3 flex items-center justify-between gap-2 hover:border-brand-300">
              <div>
                <div className="font-semibold">{t("בדיקה שוטפת")} · {fmtDate(c.check_date)}</div>
                <div className="text-sm text-slate-600">{c.checked_by_name || "—"}{c.submitted_at && ` · ${t("הוגשה")} ${fmtDateTime(c.submitted_at)}`}</div>
              </div>
              {c.status === "draft" ? <Badge tone="yellow">{t("טיוטה")}</Badge> : <Badge tone="green">{t("הוגשה")}</Badge>}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
