import Link from "next/link";
import { requireManagement } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge, PageHeader } from "@/components/ui";
import { fmtDateTime, nowMs } from "@/lib/format";
import { getT } from "@/lib/i18n/server";

export default async function CountStatusPage() {
  const t = await getT();
  await requireManagement();
  const supabase = await createClient();
  const [{ data: sites }, { data: counts }, { data: setting }] = await Promise.all([
    supabase.from("sites").select("id, name, code, is_demo").eq("active", true).order("name"),
    supabase.from("counts").select("id, site_id, status, submitted_at, counted_by_name, created_at").order("created_at", { ascending: false }).limit(5000),
    supabase.from("settings").select("value").eq("key", "count_overdue_days").maybeSingle(),
  ]);
  const limitDays = Number(setting?.value ?? 30);
  const now = nowMs();
  const rows = (sites ?? []).map((s) => {
    const sc = (counts ?? []).filter((c) => c.site_id === s.id);
    const last = sc.find((c) => c.status === "submitted");
    const draft = sc.find((c) => c.status === "draft");
    const days = last ? Math.floor((now - new Date(last.submitted_at!).getTime()) / 864e5) : null;
    return { s, last, draft, days, missing: days === null || days > limitDays };
  }).sort((a, b) => Number(b.missing) - Number(a.missing) || (b.days ?? 1e9) - (a.days ?? 1e9));
  const missing = rows.filter((r) => r.missing).length;
  return (
    <>
      <PageHeader title={t("סטטוס ספירות")} subtitle={t("{n} אתרים הגישו ספירה ב־{d} הימים האחרונים · {m} חסרים", { n: rows.length - missing, d: limitDays, m: missing })} />
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>{t("אתר")}</th><th>{t("סטטוס")}</th><th>{t("ספירה אחרונה שהוגשה")}</th><th>{t("סופר")}</th><th>{t("טיוטה פתוחה")}</th></tr></thead>
          <tbody>
            {rows.map(({ s, last, draft, days, missing }) => (
              <tr key={s.id}>
                <td><Link className="link font-semibold" href={`/sites/${s.id}/count`}>{s.name}</Link> <span className="text-xs text-slate-500">{s.code}</span></td>
                <td>{missing ? <Badge tone="red">{last ? t("חסרה ({n} ימים)", { n: days }) : t("לא הוגשה אף פעם")}</Badge> : <Badge tone="green">{t("הוגשה לפני")} {days} {t("ימים")}</Badge>}</td>
                <td>{last ? <Link className="link" href={`/sites/${s.id}/count/${last.id}`}>{fmtDateTime(last.submitted_at)}</Link> : "—"}</td>
                <td>{last?.counted_by_name ?? "—"}</td>
                <td>{draft ? <Badge tone="yellow">{t("טיוטה מ־")}{fmtDateTime(draft.created_at)}</Badge> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
