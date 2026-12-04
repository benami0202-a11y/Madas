"use client";
import { useT } from "@/lib/i18n/client";

/** Flash messages arrive as Hebrew source strings (also DB error texts) and are translated here. */
export function Flash({ sp }: { sp: { error?: string; ok?: string } }) {
  const t = useT();
  return (
    <>
      {sp.error && <div role="alert" className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-3 text-red-800">⚠️ {t(sp.error)}</div>}
      {sp.ok && <div role="status" className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-800">✓ {t(sp.ok)}</div>}
    </>
  );
}
