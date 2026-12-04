import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Membership = {
  site_id: string;
  role: "manager" | "inspector";
  can_record_inspections: boolean;
  can_approve_return: boolean;
  site: { id: string; code: string; name: string; is_demo: boolean } | null;
};

export type Ctx = {
  userId: string;
  email: string;
  profile: {
    id: string;
    full_name: string;
    job_title: string;
    is_admin: boolean;
    is_management: boolean;
    management_can_edit: boolean;
    active: boolean;
  };
  memberships: Membership[];
  isAdmin: boolean;
  /** company-wide view + export (explicitly granted) */
  isManagement: boolean;
  /** company-wide edit (granted separately) */
  canEditAll: boolean;
};

/** Loads the signed-in user. UI convenience only — the database enforces every rule again. */
export const getCtx = cache(async (): Promise<Ctx | null> => {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, full_name, job_title, is_admin, is_management, management_can_edit, active")
    .eq("id", auth.user.id)
    .single();
  if (!profile || !profile.active) return null;
  const { data: memberships } = await supabase
    .from("site_members")
    .select("site_id, role, can_record_inspections, can_approve_return, site:sites(id, code, name, is_demo)")
    .eq("user_id", auth.user.id);
  const isAdmin = profile.is_admin;
  const isManagement = isAdmin || profile.is_management;
  return {
    userId: auth.user.id,
    email: auth.user.email ?? "",
    profile,
    memberships: (memberships ?? []) as unknown as Membership[],
    isAdmin,
    isManagement,
    canEditAll: isAdmin || (profile.is_management && profile.management_can_edit),
  };
});

export async function requireCtx(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  return ctx;
}

export async function requireManagement(): Promise<Ctx> {
  const ctx = await requireCtx();
  if (!ctx.isManagement) notFound();
  return ctx;
}

export async function requireAdmin(): Promise<Ctx> {
  const ctx = await requireCtx();
  if (!ctx.isAdmin) notFound();
  return ctx;
}

export type SitePerms = { canView: boolean; canEdit: boolean; canInspect: boolean; canApproveReturn: boolean };

export function sitePerms(ctx: Ctx, siteId: string): SitePerms {
  const m = ctx.memberships.find((x) => x.site_id === siteId);
  return {
    canView: ctx.isManagement || !!m,
    canEdit: ctx.canEditAll || m?.role === "manager",
    canInspect: ctx.isAdmin || !!m?.can_record_inspections,
    canApproveReturn: ctx.isAdmin || !!m?.can_approve_return,
  };
}

/** Loads a site through RLS; a site the user may not see is a 404, same as one that does not exist. */
export async function requireSite(siteId: string) {
  const ctx = await requireCtx();
  if (!/^[0-9a-f-]{36}$/i.test(siteId)) notFound();
  const supabase = await createClient();
  const { data: site } = await supabase.from("sites").select("*").eq("id", siteId).maybeSingle();
  if (!site) notFound();
  return { ctx, site, perms: sitePerms(ctx, siteId), supabase };
}
