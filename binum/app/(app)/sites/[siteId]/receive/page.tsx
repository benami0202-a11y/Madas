import { notFound } from "next/navigation";
import { requireSite } from "@/lib/auth";
import { getCatalog } from "@/lib/data";
import { ReceiveForm } from "@/components/ReceiveForm";
import { Flash, PageHeader } from "@/components/ui";
import { todayIL } from "@/lib/format";
import { getT } from "@/lib/i18n/server";

export default async function ReceivePage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<{ error?: string }> }) {
  const t = await getT();
  const { siteId } = await params;
  const sp = await searchParams;
  const { ctx, site, perms, supabase } = await requireSite(siteId);
  if (!perms.canEdit) notFound();
  const { categories, types } = await getCatalog(supabase, { siteId });
  return (
    <>
      <PageHeader title={t("קליטת ציוד")} subtitle={site.name} back={`/sites/${siteId}`} />
      <Flash sp={sp} />
      <ReceiveForm siteId={siteId} categories={categories} today={todayIL()} defaultName={ctx.profile.full_name}
        proposeHref={`/sites/${siteId}/catalog/new?back=${encodeURIComponent(`/sites/${siteId}/receive`)}`}
        types={types.map((ty) => ({ id: ty.id, name: ty.label, categoryId: ty.category_id, tracking: ty.tracking, unitLabel: ty.unit_label, imageUrl: ty.imageUrl, pending: ty.status === "pending" }))} />
    </>
  );
}
