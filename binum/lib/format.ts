const TZ = "Asia/Jerusalem";

/** dd/mm/yyyy (Israel time) */
export function fmtDate(v: string | Date | null | undefined): string {
  if (!v) return "—";
  // plain dates (yyyy-mm-dd) are calendar dates: do not shift them by time zone
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split("-");
    return `${d}/${m}/${y}`;
  }
  const d = typeof v === "string" ? new Date(v) : v;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
  return parts;
}

export function fmtDateTime(v: string | Date | null | undefined): string {
  if (!v) return "—";
  const d = typeof v === "string" ? new Date(v) : v;
  const date = fmtDate(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${date} ${time}`;
}

/** today's date in Israel as yyyy-mm-dd */
export function todayIL(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export type Tone = "green" | "yellow" | "red" | "gray" | "blue" | "orange";

export const INSPECTION_STATUS: Record<string, { label: string; tone: Tone }> = {
  requires_inspection: { label: "דורש בדיקה", tone: "orange" },
  requirement_unknown: { label: "חסר: דרישת בדיקה לא ידועה", tone: "gray" },
  passed_next_unknown: { label: "נבדק ונמצא תקין · חסר מועד הבא", tone: "yellow" },
  due_soon: { label: "בדיקה מתקרבת", tone: "yellow" },
  overdue: { label: "בדיקה באיחור", tone: "red" },
  passed: { label: "נבדק ונמצא תקין", tone: "green" },
  failed: { label: "לא תקין", tone: "red" },
  not_applicable: { label: "לא חל", tone: "blue" },
};

export const CONDITION: Record<string, { label: string; tone: Tone }> = {
  ok: { label: "תקין פיזית", tone: "green" },
  faulty: { label: "תקלה — לא זמין", tone: "red" },
  in_repair: { label: "בתיקון — לא זמין", tone: "orange" },
};

export const LIFECYCLE: Record<string, { label: string; tone: Tone }> = {
  active: { label: "באתר", tone: "green" },
  in_transit: { label: "בהעברה", tone: "blue" },
  disposed: { label: "נגרע", tone: "gray" },
  lost: { label: "אבד", tone: "gray" },
};

export const ROUTINE_STATUS: Record<string, { label: string; tone: Tone }> = {
  checked: { label: "נבדק בתקופה הנוכחית", tone: "green" },
  overdue: { label: "לא נבדק — באיחור", tone: "red" },
  never: { label: "לא נבדק מעולם", tone: "orange" },
};
export const CHECK_RESULT: Record<string, { label: string; tone: Tone }> = {
  ok: { label: "תקין", tone: "green" },
  not_ok: { label: "לא תקין", tone: "red" },
  none: { label: "לא נבדק", tone: "gray" },
};

export const OWNERSHIP: Record<string, string> = { binum: "בינום", contractor: "קבלן", rental: "שכירות" };
export const TRACKING: Record<string, string> = { individual: "מעקב פרטני", quantity: "מעקב כמותי" };
export const INSPECTION_REQ: Record<string, string> = { yes: "נדרשת", no: "לא נדרשת", unknown: "לא ידוע (חסר)" };
export const TRANSFER_STATUS: Record<string, { label: string; tone: Tone }> = {
  shipped: { label: "יצא", tone: "yellow" },
  in_transit: { label: "במעבר", tone: "blue" },
  received: { label: "התקבל", tone: "green" },
  cancelled: { label: "בוטל", tone: "gray" },
};
export const FAULT_STATUS: Record<string, { label: string; tone: Tone }> = {
  open: { label: "פתוחה", tone: "red" },
  in_progress: { label: "בטיפול", tone: "orange" },
  repaired: { label: "תוקן — ממתין לאישור", tone: "yellow" },
  closed: { label: "סגורה", tone: "green" },
};
export const DOC_KIND: Record<string, string> = {
  inspection_certificate: "תעודת בדיקה",
  photo: "תמונה",
  delivery_note: "תעודת משלוח",
  repair: "מסמך תיקון",
  other: "אחר",
};
export const RESULT: Record<string, { label: string; tone: Tone }> = {
  pass: { label: "תקין", tone: "green" },
  fail: { label: "לא תקין", tone: "red" },
};
export const MOVEMENT: Record<string, string> = {
  receipt: "קליטה",
  issue: "יציאה",
  adjustment: "התאמה",
  transfer_out: "העברה יוצאת",
  transfer_in: "העברה נכנסת",
};
export const EVENT: Record<string, string> = {
  received: "נקלט",
  transfer_shipped: "יצא בהעברה",
  transfer_received: "התקבל בהעברה",
  transfer_cancelled: "העברה בוטלה",
  fault: "דווחה תקלה",
  returned: "הוחזר לשימוש",
  disposed: "נגרע",
  lost: "סומן כאבוד",
  inspection: "תועדה בדיקה",
  edited: "פרטים עודכנו",
  routine_check: "בדיקה שוטפת",
};

export function errMsg(e: unknown): string {
  if (!e) return "שגיאה";
  if (typeof e === "object" && e && "message" in e) {
    const m = String((e as { message: string }).message);
    if (/row-level security|permission denied|42501/i.test(m)) return "אין הרשאה לפעולה זו";
    return m;
  }
  return String(e);
}

/** current time (ms); server components render once per request */
export function nowMs(): number {
  return Date.now();
}
