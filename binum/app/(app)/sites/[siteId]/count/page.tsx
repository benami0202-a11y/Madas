import Link from "next/link";
import { requireSite } from "@/lib/auth";
import { startCount } from "@/app/actions/count";
import { Badge, Empty, Flash, PageHeader } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/format";

export default async function CountsPage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { siteId } = await params;
  const sp = await searchParams;
  const { site, perms, supabase } = await requireSite(siteId);
  const { data: counts } = await supabase.from("counts").select("*").eq("site_id", siteId).order("created_at", { ascending: false }).limit(50);
  return (
    <>
      <PageHeader title="ספירות ציוד" subtitle={site.name} back={`/sites/${siteId}`}
        actions={perms.canEdit && <form action={startCount.bind(null, siteId)}><button className="btn-primary">ספירה חדשה</button></form>} />
      <Flash sp={sp} />
      {!counts?.length && <Empty>עדיין לא בוצעו ספירות באתר.</Empty>}
      <ul className="space-y-2">
        {counts?.map((c) => (
          <li key={c.id}>
            <Link href={`/sites/${siteId}/count/${c.id}`} className="card p-3 flex items-center justify-between gap-2 hover:border-brand-600">
              <div>
                <div className="font-semibold">ספירה מ־{fmtDate(c.count_date)}</div>
                <div className="text-sm text-slate-600">{c.counted_by_name || "—"}{c.submitted_at && ` · הוגשה ${fmtDateTime(c.submitted_at)}`}</div>
              </div>
              {c.status === "draft" ? <Badge tone="yellow">טיוטה</Badge> : <Badge tone="green">הוגשה</Badge>}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
