import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { getT } from "@/lib/i18n/server";

const TABLES: Record<string, string> = {
  profiles: "משתמש", sites: "אתר", site_members: "שיוך לאתר", equipment_types: "קטלוג", inspection_rules: "כלל בדיקה", settings: "הגדרות",
  receipts: "קליטה", units: "פריט", stock_movements: "תנועת מלאי", counts: "ספירה", transfers: "העברה", inspections: "בדיקה", faults: "תקלה", documents: "מסמך", site_checks: "בדיקה שוטפת",
};
const ACTIONS: Record<string, string> = { insert: "נוצר", update: "עודכן", delete: "נמחק" };

function diff(o: Record<string, unknown> | null, n: Record<string, unknown> | null) {
  if (!o || !n) return "";
  return Object.keys(n).filter((k) => !["updated_at"].includes(k) && JSON.stringify(o[k]) !== JSON.stringify(n[k]))
    .map((k) => `${k}: ${JSON.stringify(o[k])} → ${JSON.stringify(n[k])}`).join(" · ");
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ table?: string; page?: string }> }) {
  const t = await getT();
  await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(0, Number(sp.page ?? 0));
  const supabase = await createClient();
  let q = supabase.from("audit_log").select("*").order("at", { ascending: false }).range(page * 200, page * 200 + 199);
  if (sp.table) q = q.eq("table_name", sp.table);
  const [{ data }, { data: people }] = await Promise.all([q, supabase.from("profiles").select("id, full_name")]);
  const who = new Map((people ?? []).map((p) => [p.id, p.full_name]));
  return (
    <>
      <PageHeader title={t("יומן שינויים")} back="/admin" />
      <form className="card p-3 mb-3 flex gap-2 items-end">
        <div><label className="label">{t("סוג")}</label><select className="input" name="table" defaultValue={sp.table ?? ""}><option value="">{t("הכל")}</option>{Object.entries(TABLES).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></div>
        <button className="btn-secondary">{t("סינון")}</button>
      </form>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>{t("מתי")}</th><th>{t("מי")}</th><th>{t("מה")}</th><th>{t("פעולה")}</th><th>{t("פירוט")}</th></tr></thead>
          <tbody>{data?.map((a) => (
            <tr key={a.id}><td className="whitespace-nowrap">{fmtDateTime(a.at)}</td><td>{a.actor ? who.get(a.actor) ?? a.actor.slice(0, 8) : t("מערכת")}</td><td>{t(TABLES[a.table_name] ?? a.table_name)}</td><td>{t(ACTIONS[a.action] ?? a.action)}</td>
              <td className="text-xs text-slate-600 max-w-xl break-words">{a.action === "update" ? diff(a.old_data, a.new_data) : (a.new_data?.name ?? a.new_data?.code ?? a.new_data?.description ?? a.new_data?.reason ?? "")}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <div className="flex gap-2 mt-3">{page > 0 && <a className="btn-secondary btn-sm" href={`?page=${page - 1}&table=${sp.table ?? ""}`}>{t("הקודם")}</a>}{(data?.length ?? 0) === 200 && <a className="btn-secondary btn-sm" href={`?page=${page + 1}&table=${sp.table ?? ""}`}>{t("הבא")}</a>}</div>
    </>
  );
}
