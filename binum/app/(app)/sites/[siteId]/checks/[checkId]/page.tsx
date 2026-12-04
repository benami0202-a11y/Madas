import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSite } from "@/lib/auth";
import { getCatalog, getSiteStock } from "@/lib/data";
import { getT } from "@/lib/i18n/server";
import { deleteCheckDraft } from "@/app/actions/checks";
import { CheckForm, type CheckGroup } from "@/components/CheckForm";
import { Badge, Empty, Flash, PageHeader, Stat } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/format";

export default async function CheckPage({ params, searchParams }: { params: Promise<{ siteId: string; checkId: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { siteId, checkId } = await params;
  const sp = await searchParams;
  const { ctx, site, perms, supabase } = await requireSite(siteId);
  const t = await getT();
  const { data: check } = await supabase.from("site_checks").select("*").eq("id", checkId).eq("site_id", siteId).maybeSingle();
  if (!check) notFound();
  const [{ types }, stock, { data: items }, { data: typeChecks }] = await Promise.all([
    getCatalog(supabase, { siteId }),
    getSiteStock(supabase, siteId),
    supabase.from("site_check_items").select("*").eq("check_id", checkId),
    supabase.from("site_check_items").select("equipment_type_id, site_checks!inner(check_date, site_id, status)")
      .is("unit_id", null).eq("site_checks.site_id", siteId).eq("site_checks.status", "submitted"),
  ]);
  const base = `/sites/${siteId}/checks`;
  const typeById = new Map(types.map((ty) => [ty.id, ty]));

  if (check.status === "draft") {
    if (!(perms.canEdit || perms.canInspect)) return <Empty>{t("אין לך הרשאה לבצע בדיקה באתר זה.")}</Empty>;
    const lastTypeCheck = new Map<string, string>();
    for (const r of (typeChecks ?? []) as unknown as { equipment_type_id: string; site_checks: { check_date: string } }[]) {
      const cur = lastTypeCheck.get(r.equipment_type_id);
      if (!cur || r.site_checks.check_date > cur) lastTypeCheck.set(r.equipment_type_id, r.site_checks.check_date);
    }
    const groups: CheckGroup[] = types.map((ty) => {
      const units = stock.units.filter((u) => u.equipment_type_id === ty.id);
      const qty = stock.balances.filter((b) => b.equipment_type_id === ty.id).reduce((s, b) => s + b.quantity, 0);
      return {
        typeId: ty.id, label: ty.label, unitLabel: ty.unit_label, imageUrl: ty.imageUrl, tracking: ty.tracking, qty,
        lastCheck: lastTypeCheck.get(ty.id) ?? null,
        units: units.map((u) => ({ id: u.id, code: u.code, location: u.location, lastCheck: u.last_check_at, lastResult: u.last_check_result })),
      };
    }).filter((g) => (g.tracking === "individual" ? g.units.length : g.qty) > 0);
    return (
      <>
        <PageHeader icon="🔎" title={t("בדיקה שוטפת")} subtitle={site.name} back={base}
          actions={<form action={deleteCheckDraft}><input type="hidden" name="site_id" value={siteId} /><input type="hidden" name="check_id" value={checkId} /><button className="btn-secondary btn-sm">{t("מחיקת טיוטה")}</button></form>} />
        <Flash sp={sp} />
        <CheckForm checkId={checkId} siteId={siteId} groups={groups}
          defaultName={check.checked_by_name || ctx.profile.full_name} checkDate={check.check_date}
          initial={(items ?? []).map((i) => ({ unit_id: i.unit_id, equipment_type_id: i.equipment_type_id, result: i.result, note: i.note }))} />
      </>
    );
  }

  const unitById = new Map(stock.units.map((u) => [u.id, u]));
  const list = items ?? [];
  const ok = list.filter((i) => i.result === "ok").length;
  const bad = list.filter((i) => i.result === "not_ok");
  const checkedUnits = new Set(list.filter((i) => i.unit_id && i.result).map((i) => i.unit_id));
  const notChecked = stock.units.filter((u) => !checkedUnits.has(u.id));
  return (
    <>
      <PageHeader icon="🔎" title={`${t("בדיקה שוטפת")} · ${fmtDate(check.check_date)}`} subtitle={`${site.name} · ${check.checked_by_name || "—"}`} back={base} />
      <Flash sp={sp} />
      <div className="text-sm text-slate-600 mb-3">{t("הוגשה")} {fmtDateTime(check.submitted_at)}</div>
      <div className="grid grid-cols-3 gap-2 mb-4">
        <Stat label={t("תקין")} value={ok} tone="green" />
        <Stat label={t("לא תקין")} value={bad.length} tone={bad.length ? "red" : undefined} />
        <Stat label={t("יחידות שלא נבדקו")} value={notChecked.length} tone={notChecked.length ? "yellow" : undefined} />
      </div>
      {bad.length > 0 && (
        <section className="card p-3 mb-4">
          <h2 className="font-semibold mb-2">{t("פריטים שסומנו לא תקין")}</h2>
          <ul className="space-y-1 text-sm">
            {bad.map((i) => (
              <li key={i.id}>
                <Badge tone="red">{t("לא תקין")}</Badge>{" "}
                {i.unit_id ? <Link className="link font-mono" href={`/units/${i.unit_id}`}>{unitById.get(i.unit_id)?.code ?? "—"}</Link> : null}{" "}
                {typeById.get(i.equipment_type_id)?.label} {i.note && <span className="text-slate-600">— {i.note}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {notChecked.length > 0 && (
        <section className="card p-3">
          <h2 className="font-semibold mb-2">{t("יחידות שלא נבדקו בבדיקה זו")}</h2>
          <div className="flex flex-wrap gap-1.5">
            {notChecked.map((u) => <Link key={u.id} href={`/units/${u.id}`} className="chip chip-off font-mono">{u.code}</Link>)}
          </div>
        </section>
      )}
    </>
  );
}
