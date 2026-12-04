import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge, Empty, PageHeader } from "@/components/ui";
import { fmtDate } from "@/lib/format";

export default async function SitesPage() {
  const ctx = await requireCtx();
  const supabase = await createClient();
  // RLS returns only the sites this user may see
  const { data } = await supabase.from("v_site_summary").select("*").eq("active", true).order("name");
  const roles = new Map(ctx.memberships.map((m) => [m.site_id, m.role]));
  return (
    <>
      <PageHeader title={ctx.isManagement ? "כל האתרים" : "האתרים שלי"} />
      {!data?.length && <Empty>לא שויכו אליך אתרים. פנה/י למנהל המערכת.</Empty>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data?.map((s) => (
          <Link key={s.site_id} href={`/sites/${s.site_id}`} className="card p-4 hover:border-brand-600 transition">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-bold text-lg">{s.name}</div>
                <div className="text-xs text-slate-500">{s.code}</div>
              </div>
              {roles.get(s.site_id) && <Badge tone="blue">{roles.get(s.site_id) === "manager" ? "מנהל אתר" : "בודק"}</Badge>}
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              {Number(s.faults_open) > 0 && <Badge tone="red">{s.faults_open} תקלות פתוחות</Badge>}
              {Number(s.inspections_overdue) > 0 && <Badge tone="red">{s.inspections_overdue} בדיקות באיחור</Badge>}
              {Number(s.inspections_due_soon) > 0 && <Badge tone="yellow">{s.inspections_due_soon} בדיקות מתקרבות</Badge>}
              <Badge tone={s.last_count_at ? "gray" : "orange"}>ספירה אחרונה: {s.last_count_at ? fmtDate(s.last_count_at) : "לא הוגשה"}</Badge>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
