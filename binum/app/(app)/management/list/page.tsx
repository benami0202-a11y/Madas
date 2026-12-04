import Link from "next/link";
import { requireManagement } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { METRICS, filtersFrom, qsOf } from "@/lib/metrics";
import { MetricTable } from "@/components/MetricTable";
import { PageHeader } from "@/components/ui";
import { getT } from "@/lib/i18n/server";

export default async function MetricListPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const t = await getT();
  await requireManagement();
  const sp = await searchParams;
  const f = filtersFrom(sp);
  const metric = sp.metric ?? "units";
  const supabase = await createClient();
  const { data: sites } = await supabase.from("sites").select("id, name");
  const siteNames = new Map((sites ?? []).map((s) => [s.id, s.name]));
  return (
    <>
      <PageHeader title={t(METRICS[metric] ?? metric)} subtitle={f.site ? siteNames.get(f.site) : t("כל האתרים")} back={`/management?${qsOf(f)}`}
        actions={<Link className="btn-secondary btn-sm" href={`/reports?${qsOf(f)}`}>{t("ייצוא")}</Link>} />
      <MetricTable supabase={supabase} metric={metric} f={f} siteNames={siteNames} />
    </>
  );
}
