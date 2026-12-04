import { notFound } from "next/navigation";
import { requireSite } from "@/lib/auth";
import { getCatalog } from "@/lib/data";
import { ReceiveForm } from "@/components/ReceiveForm";
import { Flash, PageHeader } from "@/components/ui";
import { todayIL } from "@/lib/format";

export default async function ReceivePage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<{ error?: string }> }) {
  const { siteId } = await params;
  const sp = await searchParams;
  const { ctx, site, perms, supabase } = await requireSite(siteId);
  if (!perms.canEdit) notFound();
  const { categories, types } = await getCatalog(supabase, { siteId });
  return (
    <>
      <PageHeader title="קליטת ציוד" subtitle={site.name} back={`/sites/${siteId}`} />
      <Flash sp={sp} />
      <ReceiveForm siteId={siteId} categories={categories} today={todayIL()} defaultName={ctx.profile.full_name}
        proposeHref={`/sites/${siteId}/catalog/new?back=${encodeURIComponent(`/sites/${siteId}/receive`)}`}
        types={types.map((t) => ({ id: t.id, name: t.name, categoryId: t.category_id, tracking: t.tracking, unitLabel: t.unit_label, imageUrl: t.imageUrl, pending: t.status === "pending" }))} />
    </>
  );
}
