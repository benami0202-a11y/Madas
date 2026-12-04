import Link from "next/link";
import { requireSite } from "@/lib/auth";
import { Empty, Flash, PageHeader, StatusBadge } from "@/components/ui";
import { FAULT_STATUS, fmtDate } from "@/lib/format";
import { getLocale, getT } from "@/lib/i18n/server";
import { localName } from "@/lib/i18n/translate";

export default async function FaultsPage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<{ all?: string; error?: string; ok?: string }> }) {
  const t = await getT();
  const locale = await getLocale();
  const { siteId } = await params;
  const sp = await searchParams;
  const { site, supabase } = await requireSite(siteId);
  let q = supabase.from("faults").select("*, unit:units(code, equipment_type:equipment_types(name, name_i18n))").eq("site_id", siteId).order("reported_at", { ascending: false });
  if (!sp.all) q = q.neq("status", "closed");
  const { data } = await q;
  return (
    <>
      <PageHeader title={t("תקלות")} subtitle={site.name} back={`/sites/${siteId}`}
        actions={<Link className="btn-secondary btn-sm" href={sp.all ? `/sites/${siteId}/faults` : `/sites/${siteId}/faults?all=1`}>{sp.all ? t("רק פתוחות") : t("כולל סגורות")}</Link>} />
      <Flash sp={sp} />
      <p className="text-sm text-slate-600 mb-3">{t("כדי לדווח על תקלה, פתחו את כרטיס הפריט מרשימת המלאי ולחצו ״דיווח תקלה״.")}</p>
      {!data?.length && <Empty>{t("אין תקלות")} {sp.all ? "" : t("פתוחות")}.</Empty>}
      <ul className="space-y-2">
        {data?.map((f) => (
          <li key={f.id}>
            <Link href={`/units/${f.unit_id}`} className="card p-3 block hover:border-brand-600">
              <div className="flex justify-between gap-2 flex-wrap"><span className="font-semibold">{localName(locale, f.unit?.equipment_type)} · <span className="font-mono">{f.unit?.code}</span></span><StatusBadge map={FAULT_STATUS} value={f.status} /></div>
              <div className="text-sm text-slate-600">{fmtDate(f.reported_at)} · {f.description} {t("· אחראי:")} {f.responsible || "—"}</div>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
