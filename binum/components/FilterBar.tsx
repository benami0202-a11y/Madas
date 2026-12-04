import type { Filters } from "@/lib/metrics";

export function FilterBar({ action, f, sites, types, categories, extra, showCondition = true }: {
  action: string; f: Filters; sites: { id: string; name: string }[]; types: { id: string; name: string }[];
  categories: { id: string; name: string }[]; extra?: React.ReactNode; showCondition?: boolean;
}) {
  return (
    <form action={action} className="card p-3 mb-4 grid gap-2 grid-cols-2 md:grid-cols-4 lg:grid-cols-8 items-end">
      {extra}
      <div className="col-span-2"><label className="label">אתר</label>
        <select className="input" name="site" defaultValue={f.site ?? ""}><option value="">כל האתרים</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
      <div><label className="label">קטגוריה</label>
        <select className="input" name="cat" defaultValue={f.cat ?? ""}><option value="">הכל</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      <div><label className="label">סוג ציוד</label>
        <select className="input" name="type" defaultValue={f.type ?? ""}><option value="">הכל</option>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
      <div><label className="label">בעלות</label>
        <select className="input" name="ownership" defaultValue={f.ownership ?? ""}><option value="">הכל</option><option value="binum">בינום</option><option value="contractor">קבלן</option><option value="rental">שכירות</option></select></div>
      {showCondition && <div><label className="label">מצב</label>
        <select className="input" name="condition" defaultValue={f.condition ?? ""}><option value="">הכל</option><option value="available">זמין</option><option value="unavailable">לא זמין</option></select></div>}
      <div><label className="label">מתאריך</label><input className="input" type="date" name="from" defaultValue={f.from ?? ""} /></div>
      <div><label className="label">עד תאריך</label><input className="input" type="date" name="to" defaultValue={f.to ?? ""} /></div>
      <button className="btn-primary col-span-2 md:col-span-1">סינון</button>
    </form>
  );
}
