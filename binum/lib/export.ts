import "server-only";
import path from "node:path";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import bidiFactory from "bidi-js";
import type { Report } from "./reports";

// ------------------------------------------------------------------ Excel
export async function toXlsx(r: Report): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "בינום | מלאי ותקינות ציוד";
  wb.created = new Date();
  r.sections.forEach((s, i) => {
    const name = (s.title.replace(/[\\/*?:[\]]/g, "").slice(0, 28) || `גיליון ${i + 1}`);
    const ws = wb.addWorksheet(name, { views: [{ rightToLeft: (r.dir ?? "rtl") === "rtl", state: "frozen", ySplit: 3 }] });
    ws.addRow([r.title]).font = { bold: true, size: 14 };
    ws.addRow([`${s.title} · ${r.subtitle}`]).font = { color: { argb: "FF555555" } };
    const head = ws.addRow(s.columns);
    head.font = { bold: true };
    head.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEF7" } }; });
    s.rows.forEach((row) => ws.addRow(row.map((v) => (v === null || v === undefined ? "" : v))));
    ws.columns.forEach((col, ci) => {
      const max = Math.max(s.columns[ci]?.length ?? 8, ...s.rows.map((row) => String(row[ci] ?? "").length));
      col.width = Math.min(Math.max(10, max + 2), 50);
    });
    ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: s.columns.length } };
    ws.headerFooter.oddFooter = "כל הזכויות שמורות לאריאל בן עמי · &P/&N";
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ------------------------------------------------------------------ PDF (Hebrew / Arabic / English / Russian)
const bidi = bidiFactory();
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

/** Logical → visual order for one line (character level). Kept for tests and plain-text checks. */
export function visual(text: string, dir: "rtl" | "ltr" = "rtl"): string {
  if (!text) return "";
  const levels = bidi.getEmbeddingLevels(text, dir);
  const chars = text.split("");
  const mirrored = bidi.getMirroredCharactersMap(text, levels.levels);
  mirrored.forEach((ch, i) => { chars[i] = ch; });
  for (const [start, end] of bidi.getReorderSegments(text, levels)) {
    const seg = chars.slice(start, end + 1).reverse();
    chars.splice(start, seg.length, ...seg);
  }
  return chars.join("");
}

/**
 * Split a line into directional runs and return them in visual (left-to-right) order.
 * Each run is still in logical order: fontkit (inside pdfkit) reverses right-to-left scripts
 * itself and applies Arabic contextual shaping, so a run must reach it whole.
 */
export function visualRuns(text: string, dir: "rtl" | "ltr"): { text: string; rtl: boolean }[] {
  if (!text) return [];
  const lv = bidi.getEmbeddingLevels(text, dir);
  const L = lv.levels;
  const chars = text.split("");
  bidi.getMirroredCharactersMap(text, L).forEach((ch, i) => { chars[i] = ch; });
  const runs: { start: number; end: number; level: number }[] = [];
  let st = 0;
  for (let i = 1; i <= chars.length; i++) {
    if (i === chars.length || L[i] !== L[st]) { runs.push({ start: st, end: i, level: L[st] }); st = i; }
  }
  const max = Math.max(...runs.map((r) => r.level));
  const minOdd = Math.min(...runs.map((r) => (r.level % 2 ? r.level : r.level + 1)));
  let order = runs.slice();
  for (let k = max; k >= minOdd; k--) {
    const out: typeof runs = [];
    for (let i = 0; i < order.length;) {
      if (order[i].level >= k) {
        let j = i;
        while (j < order.length && order[j].level >= k) j++;
        out.push(...order.slice(i, j).reverse());
        i = j;
      } else out.push(order[i++]);
    }
    order = out;
  }
  return order.map((r) => ({ text: chars.slice(r.start, r.end).join(""), rtl: r.level % 2 === 1 }));
}

type Fonts = { regular: string; bold: string; arabic: string; arabicBold: string };

/** Draw one line run by run in visual order, choosing an Arabic-capable font for Arabic runs. */
function drawLine(doc: PDFKit.PDFDocument, text: string, x: number, y: number, width: number, align: "start" | "center", dir: "rtl" | "ltr", bold: boolean, size: number) {
  const pieces = visualRuns(text, dir).flatMap((r) => {
    // split a run further where the script changes between Arabic and everything else
    const parts = r.text.match(/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]+|[^\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]+/g) ?? [];
    // In a right-to-left run, place words right-to-left ourselves; fontkit then only reverses
    // (and, for Arabic, shapes) the glyphs inside each single word, which it does reliably.
    const tokens = r.rtl ? parts.flatMap((p) => p.split(/( +)/).filter(Boolean)).reverse() : parts;
    return tokens.map((p) => ({ text: p, font: ARABIC.test(p) ? (bold ? "ar-b" : "ar") : bold ? "he-b" : "he" }));
  });
  const widths = pieces.map((p) => doc.font(p.font).fontSize(size).widthOfString(p.text));
  const total = widths.reduce((a, b) => a + b, 0);
  let cx = align === "center" ? x + (width - total) / 2 : dir === "rtl" ? x + width - total : x;
  pieces.forEach((p, i) => {
    // align every font on a common baseline (the Arabic font has taller ascenders)
    if (p.text.trim()) doc.font(p.font).fontSize(size).text(p.text, cx, y + size * 0.93, { lineBreak: false, baseline: "alphabetic" });
    cx += widths[i];
  });
}

const FONTS: Fonts = {
  regular: path.join(process.cwd(), "assets/fonts/DejaVuSans.ttf"),
  bold: path.join(process.cwd(), "assets/fonts/DejaVuSans-Bold.ttf"),
  arabic: path.join(process.cwd(), "assets/fonts/NotoSansArabic-Regular.ttf"),
  arabicBold: path.join(process.cwd(), "assets/fonts/NotoSansArabic-Bold.ttf"),
};

export async function toPdf(r: Report): Promise<Buffer> {
  const dir = r.dir ?? "rtl";
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margins: { top: 36, bottom: 40, left: 30, right: 30 }, bufferPages: true, info: { Title: r.title } });
  doc.registerFont("he", FONTS.regular);
  doc.registerFont("he-b", FONTS.bold);
  doc.registerFont("ar", FONTS.arabic);
  doc.registerFont("ar-b", FONTS.arabicBold);
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));

  const W = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const L = doc.page.margins.left;
  const bottom = () => doc.page.height - doc.page.margins.bottom - 14;

  /** Wrap in logical order (word by word), then convert each line to visual order. */
  const wrap = (text: string, width: number, font: string, size: number) => {
    doc.font(font).fontSize(size);
    const words = String(text ?? "").replace(/\s+/g, " ").trim().split(" ");
    const lines: string[] = [];
    let cur = "";
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (doc.widthOfString(next) <= width || !cur) cur = next;
      else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [""];
  };
  const rtlText = (text: string, x: number, y: number, width: number, font = "he", size = 9) => {
    const lines = wrap(text, width, font, size);
    lines.forEach((ln, i) => {
      // a single token wider than the cell (e.g. a date) is shrunk to fit rather than broken
      let fs = size;
      while (fs > 5 && doc.font(font).fontSize(fs).widthOfString(ln) > width) fs -= 0.5;
      drawLine(doc, ln, x, y + i * (size + 2.5), width, "start", dir, font === "he-b", fs);
    });
    return lines.length * (size + 2.5);
  };

  rtlText(r.title, L, doc.y, W, "he-b", 16);
  doc.moveDown(0.2);
  let y = doc.page.margins.top + 24;
  y += rtlText(r.subtitle, L, y, W, "he", 9) + 6;

  for (const s of r.sections) {
    const widths = (s.widths ?? s.columns.map(() => 100 / s.columns.length)).map((p) => (p / 100) * W);
    // columns follow the reading direction
    const xs: number[] = [];
    let acc = dir === "rtl" ? L + W : L;
    widths.forEach((w) => { if (dir === "rtl") { acc -= w; xs.push(acc); } else { xs.push(acc); acc += w; } });
    const header = () => {
      const h = Math.max(...s.columns.map((c, i) => wrap(c, widths[i] - 6, "he-b", 8.5).length)) * 11 + 6;
      doc.rect(L, y, W, h).fill("#e8eef7");
      doc.fillColor("#000");
      s.columns.forEach((c, i) => rtlText(c, xs[i] + 3, y + 3, widths[i] - 6, "he-b", 8.5));
      y += h;
    };
    if (y + 60 > bottom()) { doc.addPage(); y = doc.page.margins.top; }
    y += rtlText(s.title, L, y, W, "he-b", 11) + 4;
    header();
    if (!s.rows.length) { y += rtlText(r.noData ?? "אין נתונים", L, y + 4, W - 6, "he", 9) + 10; continue; }
    s.rows.forEach((row, ri) => {
      const h = Math.max(...row.map((v, i) => wrap(String(v ?? ""), widths[i] - 6, "he", 8.5).length)) * 11 + 5;
      if (y + h > bottom()) { doc.addPage(); y = doc.page.margins.top; header(); }
      if (ri % 2) doc.rect(L, y, W, h).fill("#f7f8fa").fillColor("#000");
      row.forEach((v, i) => rtlText(String(v ?? ""), xs[i] + 3, y + 3, widths[i] - 6, "he", 8.5));
      doc.moveTo(L, y + h).lineTo(L + W, y + h).lineWidth(0.3).strokeColor("#d0d5dd").stroke();
      y += h;
    });
    y += 14;
  }

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // footer sits inside the bottom margin; avoid auto page-break
    const fy = doc.page.height - 28;
    doc.fillColor("#666");
    drawLine(doc, `כל הזכויות שמורות לאריאל בן עמי · ${i + 1} / ${range.count}`, L, fy, W, "center", "rtl", false, 8);
  }
  doc.end();
  return done;
}
