import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { Badge, Empty, PageHeader } from "@/components/ui";
import { fmtDate } from "@/lib/format";

export default async function SitesPage() {
  const ctx = await requireCtx();
  const t = await getT();
  const supabase = await createClient();
  // RLS returns only the sites this user may see
  const { data } = await supabase.from("v_site_summary").select("*").eq("active", true).order("name");
  const roles = new Map(ctx.memberships.map((m) => [m.site_id, m.role]));
  return (
    <>
      <PageHeader icon="🏗️" title={ctx.isManagement ? t("כל האתרים") : t("האתרים שלי")} />
      {!data?.length && <Empty>{t("לא שויכו אליך אתרים. פנה/י למנהל המערכת.")}</Empty>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data?.map((s) => (
          <Link key={s.site_id} href={`/sites/${s.site_id}`} className="card group p-4 hover:-translate-y-0.5 hover:shadow-lg transition">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <span aria-hidden className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-xl group-hover:bg-brand-100">🏗️</span>
                <div>
                  <div className="font-bold text-lg leading-tight">{s.name}</div>
                  <div className="text-xs text-slate-500">{s.code}</div>
                </div>
              </div>
              {roles.get(s.site_id) && <Badge tone="blue">{roles.get(s.site_id) === "manager" ? t("מנהל אתר") : t("בודק")}</Badge>}
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              {Number(s.faults_open) > 0 && <Badge tone="red">{t("{n} תקלות פתוחות", { n: s.faults_open })}</Badge>}
              {Number(s.inspections_overdue) > 0 && <Badge tone="red">{t("{n} בדיקות באיחור", { n: s.inspections_overdue })}</Badge>}
              {Number(s.inspections_due_soon) > 0 && <Badge tone="yellow">{t("{n} בדיקות מתקרבות", { n: s.inspections_due_soon })}</Badge>}
              <Badge tone={s.last_count_at ? "gray" : "orange"}>{t("ספירה אחרונה")}: {s.last_count_at ? fmtDate(s.last_count_at) : t("לא הוגשה")}</Badge>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
