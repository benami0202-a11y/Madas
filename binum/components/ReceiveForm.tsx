"use client";
/* eslint-disable @next/next/no-img-element */
import { useState } from "react";
import { receiveEquipment } from "@/app/actions/site";

type T = { id: string; name: string; categoryId: string; tracking: "individual" | "quantity"; unitLabel: string; imageUrl?: string; pending: boolean };

export function ReceiveForm({ siteId, types, categories, today, defaultName, proposeHref }: { siteId: string; types: T[]; categories: { id: string; name: string }[]; today: string; defaultName: string; proposeHref: string }) {
  const [typeId, setTypeId] = useState("");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [n, setN] = useState(1);
  const t = types.find((x) => x.id === typeId);
  const list = types.filter((x) => (!q || x.name.includes(q.trim())) && (!cat || x.categoryId === cat));

  if (!t) {
    return (
      <div className="space-y-3">
        <div className="card p-3 space-y-2">
          <input className="input" placeholder="חיפוש סוג ציוד…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="input" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="קטגוריה">
            <option value="">כל הקטגוריות</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <a href={proposeHref} className="btn-secondary w-full">+ ציוד שלא מופיע בקטלוג</a>
        </div>
        <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {list.map((x) => (
            <li key={x.id}>
              <button type="button" onClick={() => setTypeId(x.id)} className="card w-full p-2 flex flex-col items-center gap-1 hover:border-brand-600 min-h-36">
                {x.imageUrl ? <img src={x.imageUrl} alt="" className="h-20 w-20 object-contain" /> : <div className="h-20 w-20 flex items-center justify-center text-xs text-slate-500 border border-dashed rounded-lg">תמונה חסרה</div>}
                <span className="text-sm font-semibold text-center leading-tight">{x.name}</span>
                <span className="text-[11px] text-slate-500">{x.tracking === "individual" ? "מעקב פרטני" : "מעקב כמותי"}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <form action={receiveEquipment} className="space-y-4">
      <input type="hidden" name="site_id" value={siteId} />
      <input type="hidden" name="type_id" value={t.id} />
      <div className="card p-3 flex items-center gap-3">
        {t.imageUrl && <img src={t.imageUrl} alt="" className="h-16 w-16 object-contain" />}
        <div className="flex-1"><div className="font-bold">{t.name}</div><div className="text-xs text-slate-500">{t.tracking === "individual" ? "כל יחידה מקבלת מזהה ייחודי" : "נרשם ככמות ביתרת האתר"}</div></div>
        <button type="button" className="btn-secondary btn-sm" onClick={() => setTypeId("")}>החלפה</button>
      </div>
      <div className="card p-3 grid gap-3 sm:grid-cols-3">
        <div><label className="label">תאריך קבלה</label><input className="input" type="date" name="received_at" defaultValue={today} required /></div>
        <div><label className="label">מקור (ספק / אתר / מחסן)</label><input className="input" name="source" required /></div>
        <div><label className="label">גורם קולט</label><input className="input" name="received_by_name" defaultValue={defaultName} required /></div>
        <div className="sm:col-span-2"><label className="label">הערות</label><input className="input" name="notes" /></div>
        <div><label className="label">תעודת משלוח (אופציונלי)</label><input className="input" type="file" name="delivery_note" accept="image/*,application/pdf" /></div>
      </div>
      {t.tracking === "quantity" ? (
        <div className="card p-3 grid gap-3 sm:grid-cols-2">
          <div><label className="label">כמות ({t.unitLabel})</label><input className="input text-xl" type="number" name="quantity" min={1} inputMode="numeric" required /></div>
        </div>
      ) : (
        <>
          <input type="hidden" name="unit_count" value={n} />
          {Array.from({ length: n }, (_, i) => (
            <fieldset key={i} className="card p-3 grid gap-3 sm:grid-cols-3">
              <legend className="font-semibold px-1">יחידה {i + 1}</legend>
              <div><label className="label">דגם</label><input className="input" name={`model_${i}`} /></div>
              <div><label className="label">מספר סידורי (אם קיים)</label><input className="input" name={`serial_${i}`} dir="ltr" /></div>
              <div><label className="label">מיקום באתר</label><input className="input" name={`location_${i}`} /></div>
              <div><label className="label">בעלות</label>
                <select className="input" name={`ownership_${i}`} defaultValue="binum"><option value="binum">בינום</option><option value="contractor">קבלן</option><option value="rental">שכירות</option></select>
              </div>
              <div><label className="label">שם בעלים / חברת השכרה</label><input className="input" name={`owner_name_${i}`} /></div>
              <div><label className="label">תמונה מהשטח</label><input className="input" type="file" name={`photo_${i}`} accept="image/*" capture="environment" /></div>
              <div className="sm:col-span-3"><label className="label">הערות</label><input className="input" name={`notes_${i}`} /></div>
            </fieldset>
          ))}
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={() => setN((x) => Math.min(x + 1, 50))}>+ יחידה נוספת</button>
            {n > 1 && <button type="button" className="btn-secondary" onClick={() => setN((x) => x - 1)}>− הסרת יחידה</button>}
          </div>
        </>
      )}
      <button className="btn-primary w-full">שמירת קליטה</button>
    </form>
  );
}
