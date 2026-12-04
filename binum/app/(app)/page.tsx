import { redirect } from "next/navigation";
import { requireCtx } from "@/lib/auth";

export default async function Home() {
  const ctx = await requireCtx();
  if (ctx.isManagement) redirect("/management");
  const sites = ctx.memberships.filter((m) => m.site);
  if (sites.length === 1) redirect(`/sites/${sites[0].site_id}`);
  redirect("/sites");
}
