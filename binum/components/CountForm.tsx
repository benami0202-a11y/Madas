"use client";
/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveCountDraft, submitCount, type DraftPayload } from "@/app/actions/count";
import { useT } from "@/lib/i18n/client";

export type CountItem = {
  typeId: string; name: string; categoryId: string; tracking: "individual" | "quantity"; unitLabel: string;
  imageUrl?: string; sourceUrl: string | null; pending: boolean; registered: boolean;
  locations: { location: string; prev: number }[];
  units: { id: string; code: string; location: string; serial: string; model: string }[];
};

type Props = {
  countId: string; siteId: string; items: CountItem[]; categories: { id: string; name: string }[];
  defaultName: string; proposeHref: string;
  initialLines: DraftPayload["lines"]; initialChecks: DraftPayload["checks"];
};

const key = (ty: string, l: string) => `${ty}|${l}`;

export function CountForm({ countId, siteId, items, categories, defaultName, proposeHref, initialLines, initialChecks }: Props) {
  const t = useT();
  const router = useRouter();
  // "" = טרם נספר (not counted). It is never pre-filled from the previous balance.
  const [qty, setQty] = useState<Record<string, string>>(() =>
    Object.fromEntries(initialLines.map((l) => [key(l.equipment_type_id, l.location), l.counted_qty === null ? "" : String(l.counted_qty)])));
  const [notes, setNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries(initialLines.map((l) => [key(l.equipment_type_id, l.location), l.note])));
  const [checks, setChecks] = useState<Record<string, boolean | null>>(() =>
    Object.fromEntries(initialChecks.map((c) => [c.unit_id, c.found])));
  const [name, setName] = useState(defaultName);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [view, setView] = useState<"site" | "all" | "todo" | "gaps">("site");
  const [status, setStatus] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [dirty, setDirty] = useState(false);
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const payload = useCallback((): DraftPayload => {
    const lines: DraftPayload["lines"] = [];
    for (const it of items) for (const l of it.locations) {
      const k = key(it.typeId, l.location);
      const v = qty[k];
      const touched = v !== undefined || notes[k] !== undefined;
      // persist every line so "not counted" is recorded explicitly as NULL
      if (touched || it.registered) lines.push({ equipment_type_id: it.typeId, location: l.location, counted_qty: v === undefined || v === "" ? null : Number(v), note: notes[k] ?? "" });
    }
    const cs = Object.entries(checks).map(([unit_id, found]) => ({ unit_id, found, note: "" }));
    return { lines, checks: cs, counted_by_name: name };
  }, [items, qty, notes, checks, name]);

  const save = useCallback(() => {
    startTransition(async () => {
      const r = await saveCountDraft(countId, payload());
      if (r.error) setError(t(r.error));
      else { setError(""); setDirty(false); setStatus(t("טיוטה נשמרה {time}", { time: new Date(r.savedAt!).toLocaleTimeString("he-IL", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit" }) })); }
    });
  }, [countId, payload, t]);

  useEffect(() => {
    if (!dirty) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, 1500);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [dirty, save, qty, notes, checks, name]);

  const touch = () => setDirty(true);
  const setQ1 = (k: string, v: string) => { if (v !== "" && !/^\d+$/.test(v)) return; setQty((s) => ({ ...s, [k]: v })); touch(); };
  const step = (k: string, d: number) => { const cur = qty[k] === undefined || qty[k] === "" ? 0 : Number(qty[k]); setQ1(k, String(Math.max(0, cur + d))); };

  const gapOf = (it: CountItem, l: { location: string; prev: number }) => {
    const v = qty[key(it.typeId, l.location)];
    return v === undefined || v === "" ? null : Number(v) - l.prev;
  };

  const filtered = useMemo(() => items.filter((it) => {
    if (q && !it.name.toLowerCase().includes(q.trim().toLowerCase())) return false;
    if (cat && it.categoryId !== cat) return false;
    if (view === "site" && !it.registered && !it.locations.some((l) => qty[key(it.typeId, l.location)])) return false;
    if (view === "todo" && it.locations.every((l) => (qty[key(it.typeId, l.location)] ?? "") !== "") && it.units.every((u) => checks[u.id] != null)) return false;
    if (view === "gaps" && !it.locations.some((l) => { const g = gapOf(it, l); return g !== null && g !== 0; }) && !it.units.some((u) => checks[u.id] === false)) return false;
    return true;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [items, q, cat, view, qty, checks]);

  const stats = useMemo(() => {
    let counted = 0, total = 0, gaps = 0;
    for (const it of items) if (it.registered) for (const l of it.locations) {
      total++;
      const v = qty[key(it.typeId, l.location)];
      if (v !== undefined && v !== "") { counted++; if (Number(v) !== l.prev) gaps++; }
    }
    return { counted, total, gaps };
  }, [items, qty]);

  const doSubmit = () => {
    if (!name.trim()) { setError(t("יש להזין את שם הסופר")); return; }
    if (!confirm(t("להגיש את הספירה? נספרו {n} מתוך {total} שורות רשומות. פריטים שלא נספרו יישארו \"טרם נספר\" ולא יהפכו ל־0.", { n: stats.counted, total: stats.total }))) return;
    startTransition(async () => {
      const r = await submitCount(countId, siteId, payload());
      if (r.error) setError(t(r.error));
      else router.push(`/sites/${siteId}/count/${countId}?ok=${encodeURIComponent("הספירה הוגשה")}`);
    });
  };

  return (
    <div className="pb-28">
      <div className="card p-3 mb-3 space-y-3">
        <input className="input" placeholder={t("חיפוש ציוד…")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("חיפוש")} />
        <div className="flex gap-2 overflow-x-auto pb-1 text-sm">
          <button type="button" onClick={() => setCat("")} className={`rounded-full px-3 py-2 border whitespace-nowrap ${!cat ? "bg-brand-600 text-white border-brand-600" : "bg-white border-slate-300"}`}>{t("כל הקטגוריות")}</button>
          {categories.map((c) => (
            <button type="button" key={c.id} onClick={() => setCat(c.id)} className={`rounded-full px-3 py-2 border whitespace-nowrap ${cat === c.id ? "bg-brand-600 text-white border-brand-600" : "bg-white border-slate-300"}`}>{c.name}</button>
          ))}
        </div>
        <div className="flex gap-2 overflow-x-auto text-sm">
          {([["site", t("רשום באתר")], ["todo", t("טרם נספר")], ["gaps", t("פערים")], ["all", t("כל הקטלוג")]] as const).map(([v, l]) => (
            <button type="button" key={v} onClick={() => setView(v)} className={`rounded-lg px-3 py-2 border whitespace-nowrap ${view === v ? "bg-slate-800 text-white border-slate-800" : "bg-white border-slate-300"}`}>{l}</button>
          ))}
          <a href={proposeHref} className="rounded-lg px-3 py-2 border border-dashed border-brand-600 text-brand-700 whitespace-nowrap">{t("+ ציוד שלא מופיע")}</a>
        </div>
      </div>

      {filtered.length === 0 && <div className="text-center text-slate-500 p-6">{t("אין פריטים בתצוגה זו. אפשר לעבור ל״כל הקטלוג״.")}</div>}
      <ul className="space-y-2">
        {filtered.map((it) => (
          <li key={it.typeId} className="card p-3">
            <div className="flex gap-3">
              <div className="shrink-0 flex flex-col items-center">
                {it.imageUrl ? (
                  <a href={it.sourceUrl ?? undefined} target="_blank" rel="noopener noreferrer"><img src={it.imageUrl} alt={it.name} className="h-20 w-20 object-contain rounded-lg border border-slate-200 bg-white" loading="lazy" /></a>
                ) : <div className="h-20 w-20 rounded-lg border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-500 flex items-center justify-center">{t("תמונה חסרה")}</div>}
                {it.imageUrl && <span className="text-[10px] text-slate-400">{t("תמונת המחשה")}</span>}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold leading-tight">{it.name}{it.pending && <span className="text-xs text-orange-700"> {t("(ממתין לאישור)")}</span>}</div>
                {it.locations.map((l) => {
                  const k = key(it.typeId, l.location);
                  const v = qty[k] ?? "";
                  const g = gapOf(it, l);
                  return (
                    <div key={k} className="mt-2">
                      <div className="flex items-center justify-between text-xs text-slate-600 mb-1">
                        <span>{l.location ? `${t("מיקום")}: ${l.location} · ` : ""}{t("יתרה קודמת:")} <b>{l.prev}</b> {t(it.unitLabel)}</span>
                        {v === "" ? <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{t("טרם נספר")}</span>
                          : g === 0 ? <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">{t("תואם")}</span>
                          : <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">{t("פער")} {g! > 0 ? "+" : ""}{g}</span>}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button type="button" className="btn-secondary !min-h-12 !w-12 !px-0 text-2xl" onClick={() => step(k, -1)} aria-label={t("הפחתה")}>−</button>
                        <input inputMode="numeric" pattern="[0-9]*" className="input text-center text-xl font-bold !w-20" value={v} placeholder="—" aria-label={`${t("כמות שנספרה")}: ${it.name}`}
                          onChange={(e) => setQ1(k, e.target.value)} />
                        <button type="button" className="btn-secondary !min-h-12 !w-12 !px-0 text-2xl" onClick={() => step(k, 1)} aria-label={t("הוספה")}>+</button>
                        <button type="button" className="btn-secondary btn-sm !min-h-12" onClick={() => setQ1(k, "0")}>{t("אין (0)")}</button>
                        {v !== "" && <button type="button" className="text-xs text-slate-500 underline px-1" onClick={() => { setQty((s) => { const n = { ...s }; delete n[k]; return n; }); touch(); }}>{t("נקה")}</button>}
                      </div>
                      <input className="input mt-1.5 !min-h-10 !py-2 text-sm" placeholder={t("הערה (תקלה, בעלות, מיקום…)")} value={notes[k] ?? ""}
                        onChange={(e) => { setNotes((s) => ({ ...s, [k]: e.target.value })); touch(); }} />
                    </div>
                  );
                })}
                {it.units.length > 0 && (
                  <details className="mt-2" open={it.units.length <= 4}>
                    <summary className="text-sm text-brand-700 cursor-pointer">{t("סימון יחידות שזוהו (")}{it.units.filter((u) => checks[u.id] === true).length}/{it.units.length})</summary>
                    <ul className="mt-1 space-y-1">
                      {it.units.map((u) => (
                        <li key={u.id} className="flex items-center gap-2 text-sm">
                          <span className="font-mono text-xs flex-1">{u.code}{u.serial && ` · ${u.serial}`}{u.location && ` · ${u.location}`}</span>
                          <button type="button" onClick={() => { setChecks((s) => ({ ...s, [u.id]: s[u.id] === true ? null : true })); touch(); }}
                            className={`rounded-lg px-3 py-2 border ${checks[u.id] === true ? "bg-emerald-600 text-white border-emerald-600" : "bg-white border-slate-300"}`}>{t("זוהה")}</button>
                          <button type="button" onClick={() => { setChecks((s) => ({ ...s, [u.id]: s[u.id] === false ? null : false })); touch(); }}
                            className={`rounded-lg px-3 py-2 border ${checks[u.id] === false ? "bg-red-600 text-white border-red-600" : "bg-white border-slate-300"}`}>{t("לא נמצא")}</button>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>

      <div className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
        <div className="mx-auto max-w-6xl p-2 sm:p-3 space-y-2">
          {error && <div role="alert" className="text-sm text-red-700">⚠️ {error}</div>}
          <div className="flex flex-wrap items-center gap-2">
            <input className="input !min-h-11 !py-2 flex-1 min-w-36" placeholder={t("שם הסופר (חובה)")} value={name} onChange={(e) => { setName(e.target.value); touch(); }} aria-label={t("שם הסופר")} />
            <span className="text-xs text-slate-600">{t("נספרו")} {stats.counted}/{stats.total} {t("· פערים")} {stats.gaps}</span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="btn-secondary flex-1" disabled={pending} onClick={save}>{t("שמירת טיוטה")}</button>
            <button type="button" className="btn-primary flex-1" disabled={pending} onClick={doSubmit}>{t("הגשת ספירה")}</button>
          </div>
          <div className="text-[11px] text-slate-500 text-center" aria-live="polite">{pending ? t("שומר…") : dirty ? t("יש שינויים שלא נשמרו") : status}</div>
        </div>
      </div>
    </div>
  );
}
