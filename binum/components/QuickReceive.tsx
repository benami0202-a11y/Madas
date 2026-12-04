"use client";
/* eslint-disable @next/next/no-img-element */
import { useMemo, useState } from "react";
import { receiveBulk } from "@/app/actions/site";
import { useT } from "@/lib/i18n/client";

type Ty = { id: string; name: string; categoryId: string; tracking: "individual" | "quantity"; unitLabel: string; imageUrl?: string; pending: boolean };

export function QuickReceive({ siteId, types, categories, today, defaultName, proposeHref, onDetailed }: {
  siteId: string; types: Ty[]; categories: { id: string; name: string; label?: string }[]; today: string; defaultName: string; proposeHref: string; onDetailed: (typeId: string) => void;
}) {
  const t = useT();
  const [qty, setQty] = useState<Record<string, number>>({});
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [onlyMarked, setOnlyMarked] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (id: string, n: number) => setQty((m) => { const c = { ...m }; if (n > 0) c[id] = Math.min(n, 500); else delete c[id]; return c; });
  const marked = Object.keys(qty).length;
  const total = Object.values(qty).reduce((a, b) => a + b, 0);
  const list = useMemo(() => types.filter((x) =>
    (!q || x.name.toLowerCase().includes(q.trim().toLowerCase())) && (!cat || x.categoryId === cat) && (!onlyMarked || qty[x.id])), [types, q, cat, onlyMarked, qty]);

  return (
    <form action={receiveBulk} onSubmit={() => setBusy(true)} className="pb-28">
      <input type="hidden" name="site_id" value={siteId} />
      <input type="hidden" name="items" value={JSON.stringify(Object.entries(qty).map(([typeId, n]) => ({ typeId, qty: n })))} />
      <div className="card p-3 mb-3 text-sm text-slate-600">
        {t("לוחצים על תמונה של ציוד שנמצא באתר, ומתאימים את הכמות עם + ו−. בסוף לוחצים שמירה. פרטים לכל יחידה אפשר להשלים אחר כך.")}
      </div>
      <div className="card p-3 mb-3 space-y-2">
        <input className="input" placeholder={t("חיפוש סוג ציוד…")} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button type="button" onClick={() => setCat("")} className={`chip ${!cat ? "chip-on" : "chip-off"}`}>{t("הכל")}</button>
          {categories.map((c) => <button type="button" key={c.id} onClick={() => setCat(c.id)} className={`chip ${cat === c.id ? "chip-on" : "chip-off"}`}>{c.label ?? c.name}</button>)}
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyMarked} onChange={(e) => setOnlyMarked(e.target.checked)} /> {t("להציג רק מה שסומן")}</label>
      </div>

      <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
        {list.map((x) => {
          const n = qty[x.id] ?? 0;
          return (
            <li key={x.id} className={`card relative p-2 flex flex-col items-center gap-1 transition ${n ? "!border-emerald-500 ring-2 ring-emerald-400/60 bg-emerald-50/60" : ""}`}>
              {n > 0 && <span className="absolute top-2 start-2 rounded-full bg-emerald-600 text-white text-xs font-bold h-6 min-w-6 px-1.5 flex items-center justify-center" aria-hidden>✓</span>}
              <button type="button" onClick={() => set(x.id, n ? n : 1)} className="flex flex-col items-center gap-1 w-full" aria-pressed={n > 0}>
                {x.imageUrl ? <img src={x.imageUrl} alt="" className="h-24 w-24 object-contain" /> : <div className="h-24 w-24 flex items-center justify-center text-xs text-slate-500 border border-dashed rounded-lg">{t("תמונה חסרה")}</div>}
                <span className="text-sm font-semibold text-center leading-tight min-h-10">{x.name}</span>
              </button>
              <div className="flex items-center gap-1.5">
                <button type="button" className="btn-secondary btn-sm !min-h-10 !w-10 !px-0 text-lg" onClick={() => set(x.id, n - 1)} disabled={!n} aria-label={t("פחות")}>−</button>
                <input className="input !w-16 text-center text-lg font-bold tabular-nums !px-1" inputMode="numeric" value={n || ""} placeholder="0"
                  onChange={(e) => set(x.id, parseInt(e.target.value.replace(/\D/g, "") || "0", 10))} aria-label={`${t("כמות")} ${x.name}`} />
                <button type="button" className="btn-secondary btn-sm !min-h-10 !w-10 !px-0 text-lg" onClick={() => set(x.id, n + 1)} aria-label={t("יותר")}>+</button>
              </div>
              <span className="text-[11px] text-slate-500">{t(x.unitLabel)} · {x.tracking === "individual" ? t("מעקב פרטני") : t("מעקב כמותי")}</span>
              {x.pending && <span className="text-[11px] text-orange-600">{t("ממתין לאישור קטלוג")}</span>}
              {x.tracking === "individual" && <button type="button" className="text-[11px] text-brand-600 underline" onClick={() => onDetailed(x.id)}>{t("קליטה עם פרטים")}</button>}
            </li>
          );
        })}
        <li>
          <a href={proposeHref} className="card h-full min-h-48 p-2 flex flex-col items-center justify-center gap-2 border-dashed !border-brand-300 text-brand-700 hover:bg-brand-50">
            <span className="text-4xl" aria-hidden>➕</span>
            <span className="text-sm font-semibold text-center">{t("+ ציוד שלא מופיע בקטלוג")}</span>
          </a>
        </li>
      </ul>

      <details className="card p-3 mt-3">
        <summary className="cursor-pointer text-sm font-semibold">{t("פרטי קליטה (תאריך, מקור, קולט)")}</summary>
        <div className="grid gap-3 sm:grid-cols-3 mt-3">
          <div><label className="label">{t("תאריך קבלה")}</label><input className="input" type="date" name="received_at" defaultValue={today} required /></div>
          <div><label className="label">{t("מקור (ספק / אתר / מחסן)")}</label><input className="input" name="source" defaultValue={t("מלאי קיים באתר")} required /></div>
          <div><label className="label">{t("גורם קולט")}</label><input className="input" name="received_by_name" defaultValue={defaultName} required /></div>
        </div>
      </details>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur p-3">
        <div className="mx-auto max-w-5xl flex items-center gap-3">
          <div className="flex-1 text-sm">
            {marked ? <><b>{marked}</b> {t("סוגים סומנו")} · <b>{total}</b> {t("פריטים")}</> : <span className="text-slate-500">{t("עוד לא סומן כלום")}</span>}
          </div>
          {marked > 0 && <button type="button" className="btn-secondary btn-sm" onClick={() => setQty({})}>{t("ניקוי")}</button>}
          <button className="btn-primary" disabled={!marked || busy}>{busy ? t("שומר…") : `✓ ${t("שמירה")}`}</button>
        </div>
      </div>
    </form>
  );
}
