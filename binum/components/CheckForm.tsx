"use client";
/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveCheckDraft, submitCheck, type CheckPayload } from "@/app/actions/checks";
import { useLocale, useT } from "@/lib/i18n/client";

export type CheckGroup = {
  typeId: string; label: string; unitLabel: string; imageUrl?: string; tracking: "individual" | "quantity"; qty: number;
  lastCheck: string | null;
  units: { id: string; code: string; location: string; lastCheck: string | null; lastResult: string | null }[];
};
type Result = "ok" | "not_ok" | null;
type Props = { checkId: string; siteId: string; groups: CheckGroup[]; defaultName: string; checkDate: string; initial: CheckPayload["items"] };

const k = (typeId: string, unitId: string | null) => unitId ?? `type:${typeId}`;

function fmt(d: string | null) {
  if (!d) return "—";
  const [y, m, day] = d.slice(0, 10).split("-");
  return `${day}/${m}/${y}`;
}

export function CheckForm({ checkId, siteId, groups, defaultName, checkDate, initial }: Props) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [res, setRes] = useState<Record<string, Result>>(() => Object.fromEntries(initial.map((i) => [k(i.equipment_type_id, i.unit_id), i.result])));
  const [notes, setNotes] = useState<Record<string, string>>(() => Object.fromEntries(initial.map((i) => [k(i.equipment_type_id, i.unit_id), i.note])));
  const [name, setName] = useState(defaultName);
  const [date, setDate] = useState(checkDate);
  const [view, setView] = useState<"all" | "todo" | "bad">("all");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const rows = useMemo(() => groups.flatMap((g) => g.tracking === "individual"
    ? g.units.map((u) => ({ key: k(g.typeId, u.id), typeId: g.typeId, unitId: u.id as string | null }))
    : [{ key: k(g.typeId, null), typeId: g.typeId, unitId: null as string | null }]), [groups]);

  const payload = useCallback((): CheckPayload => ({
    items: rows.map((r) => ({ unit_id: r.unitId, equipment_type_id: r.typeId, result: res[r.key] ?? null, note: notes[r.key] ?? "" })),
    checked_by_name: name, check_date: date,
  }), [rows, res, notes, name, date]);

  const time = (iso: string) => new Date(iso).toLocaleTimeString(locale === "he" ? "he-IL" : locale, { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit" });

  const save = useCallback(() => {
    start(async () => {
      const r = await saveCheckDraft(checkId, payload());
      if (r.error) setError(t(r.error));
      else { setError(""); setDirty(false); setStatus(t("טיוטה נשמרה {time}", { time: time(r.savedAt!) })); }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkId, payload, t]);

  useEffect(() => {
    if (!dirty) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, 1200);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [dirty, save]);

  const mark = (key: string, v: Result) => { setRes((s) => ({ ...s, [key]: s[key] === v ? null : v })); setDirty(true); };
  const markAllOk = (g: CheckGroup) => {
    setRes((s) => {
      const n = { ...s };
      for (const r of rows.filter((r) => r.typeId === g.typeId)) if (!n[r.key]) n[r.key] = "ok";
      return n;
    });
    setDirty(true);
  };

  const total = rows.length;
  const ok = rows.filter((r) => res[r.key] === "ok").length;
  const bad = rows.filter((r) => res[r.key] === "not_ok").length;
  const todo = total - ok - bad;

  const visible = groups.filter((g) => !q || g.label.toLowerCase().includes(q.trim().toLowerCase()));
  const show = (key: string) => view === "all" || (view === "todo" ? !res[key] : res[key] === "not_ok");

  const submit = () => {
    if (todo > 0 && !confirm(t("{n} פריטים לא סומנו ויישמרו כ״לא נבדק״. להגיש בכל זאת?", { n: todo }))) return;
    if (bad > 0 && rows.some((r) => res[r.key] === "not_ok" && !(notes[r.key] ?? "").trim())) {
      setError(t("לכל פריט שסומן ״לא תקין״ יש לכתוב מה הבעיה."));
      return;
    }
    start(async () => {
      const r = await submitCheck(checkId, siteId, payload());
      if (r.error) { setError(t(r.error)); return; }
      router.push(`/sites/${siteId}/checks/${checkId}?ok=${encodeURIComponent(t("הבדיקה הוגשה. נפתחו {n} תקלות.", { n: r.faults ?? 0 }))}`);
      router.refresh();
    });
  };

  const btns = (id: string) => (
    <div className="flex gap-1.5 shrink-0">
      <button type="button" onClick={() => mark(id, "ok")} aria-pressed={res[id] === "ok"}
        className={`rounded-xl px-3 py-2 text-sm font-semibold border transition ${res[id] === "ok" ? "bg-emerald-600 text-white border-emerald-600 shadow" : "bg-white text-emerald-700 border-emerald-300 hover:bg-emerald-50"}`}>✓ {t("תקין")}</button>
      <button type="button" onClick={() => mark(id, "not_ok")} aria-pressed={res[id] === "not_ok"}
        className={`rounded-xl px-3 py-2 text-sm font-semibold border transition ${res[id] === "not_ok" ? "bg-rose-600 text-white border-rose-600 shadow" : "bg-white text-rose-700 border-rose-300 hover:bg-rose-50"}`}>✕ {t("לא תקין")}</button>
    </div>
  );

  const noteField = (id: string) => res[id] === "not_ok" || notes[id] ? (
    <input className="input mt-2 text-sm" placeholder={t("מה הבעיה?")} defaultValue={notes[id] ?? ""}
      onBlur={(e) => { const v = e.target.value; setNotes((s) => ({ ...s, [id]: v })); setDirty(true); }} />
  ) : null;

  return (
    <div className="pb-28">
      <div className="card p-3 mb-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div><label className="label">{t("שם הבודק")}</label><input className="input" value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} /></div>
        <div><label className="label">{t("תאריך הבדיקה")}</label><input className="input" type="date" value={date} onChange={(e) => { setDate(e.target.value); setDirty(true); }} /></div>
        <div><label className="label">{t("חיפוש")}</label><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("שם ציוד")} /></div>
      </div>

      <div className="flex flex-wrap gap-2 mb-3">
        {([["all", t("הכל"), total], ["todo", t("לא נבדק"), todo], ["bad", t("לא תקין"), bad]] as const).map(([v, l, n]) => (
          <button key={v} type="button" onClick={() => setView(v)} className={`chip ${view === v ? "chip-on" : "chip-off"}`}>{l} ({n})</button>
        ))}
      </div>

      {!groups.length && <div className="card p-6 text-center text-slate-500">{t("אין ציוד רשום באתר לבדיקה.")}</div>}

      <ul className="space-y-3">
        {visible.map((g) => {
          const items = g.tracking === "individual" ? g.units.filter((u) => show(u.id)) : show(k(g.typeId, null)) ? [null] : [];
          if (!items.length) return null;
          return (
            <li key={g.typeId} className="card p-3">
              <div className="flex items-center gap-3 mb-2">
                {g.imageUrl ? <img src={g.imageUrl} alt="" className="size-12 rounded-xl object-cover bg-slate-100" /> : <div className="size-12 rounded-xl bg-slate-100" />}
                <div className="flex-1 min-w-0">
                  <div className="font-semibold">{g.label}</div>
                  <div className="text-xs text-slate-500">{g.tracking === "individual" ? t("{n} יחידות", { n: g.units.length }) : `${g.qty} ${t(g.unitLabel)}`}</div>
                </div>
                {g.tracking === "individual" && g.units.length > 1 && (
                  <button type="button" className="btn-secondary btn-sm" onClick={() => markAllOk(g)}>{t("סמן הכל תקין")}</button>
                )}
              </div>
              {g.tracking === "quantity" ? (
                <div className="rounded-xl bg-slate-50 p-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-xs text-slate-500">{t("בדיקה אחרונה")}: {fmt(g.lastCheck)}</div>
                    {btns(k(g.typeId, null))}
                  </div>
                  {noteField(k(g.typeId, null))}
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {(items as CheckGroup["units"]).map((u) => (
                    <li key={u.id} className="py-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div>
                          <div className="font-mono text-sm">{u.code}{u.location && <span className="text-slate-500 font-sans"> · {u.location}</span>}</div>
                          <div className="text-xs text-slate-500">{t("בדיקה אחרונה")}: {fmt(u.lastCheck)}{u.lastResult === "not_ok" && <span className="text-rose-600"> · {t("לא תקין")}</span>}</div>
                        </div>
                        {btns(u.id)}
                      </div>
                      {noteField(u.id)}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      <div className="fixed inset-x-0 bottom-8 z-20 px-3">
        <div className="mx-auto max-w-3xl rounded-2xl bg-white/95 backdrop-blur shadow-xl border border-slate-200 p-2.5">
          <div className="flex items-center gap-2">
            <div className="flex gap-2.5 text-sm tabular-nums">
              <span className="text-emerald-700 font-semibold">✓ {ok}</span>
              <span className="text-rose-700 font-semibold">✕ {bad}</span>
              <span className="text-slate-500" title={t("לא נבדק")}>○ {todo}</span>
            </div>
            <div className="flex-1" />
            <button type="button" className="btn-secondary btn-sm" onClick={save} disabled={pending}>{t("שמירת טיוטה")}</button>
            <button type="button" className="btn-primary btn-sm" onClick={submit} disabled={pending}>{t("הגשת בדיקה")}</button>
          </div>
          {(pending || error || status) && <div className="text-xs text-slate-500 mt-1">{pending ? t("שומר…") : error ? <span className="text-rose-600">{error}</span> : status}</div>}
        </div>
      </div>
    </div>
  );
}
