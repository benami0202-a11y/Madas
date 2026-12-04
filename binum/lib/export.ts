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
    const ws = wb.addWorksheet(name, { views: [{ rightToLeft: true, state: "frozen", ySplit: 3 }] });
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

// ------------------------------------------------------------------ PDF (Hebrew, RTL)
const bidi = bidiFactory();

/** Logical → visual order for one line, so PDF glyphs (drawn left-to-right) read correctly in Hebrew. */
export function visual(text: string): string {
  if (!text) return "";
  const levels = bidi.getEmbeddingLevels(text, "rtl");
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
 * Draw a line in visual order glyph-by-glyph. fontkit (inside pdfkit) applies its own RTL run
 * reversal, which garbles mixed Hebrew/number text; drawing single characters sidesteps it.
 * Hebrew needs no contextual shaping, so per-character drawing is exact.
 */
function drawVisualLine(doc: PDFKit.PDFDocument, text: string, x: number, y: number, width: number, align: "right" | "center") {
  const v = visual(text);
  const chars = v.split("");
  const widths = chars.map((c) => doc.widthOfString(c));
  const total = widths.reduce((a, b) => a + b, 0);
  let cx = align === "right" ? x + width - total : x + (width - total) / 2;
  chars.forEach((c, i) => {
    if (c !== " ") doc.text(c, cx, y, { lineBreak: false });
    cx += widths[i];
  });
}

const FONT = path.join(process.cwd(), "assets/fonts/DejaVuSans.ttf");
const FONT_BOLD = path.join(process.cwd(), "assets/fonts/DejaVuSans-Bold.ttf");

export async function toPdf(r: Report): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margins: { top: 36, bottom: 40, left: 30, right: 30 }, bufferPages: true, info: { Title: r.title } });
  doc.registerFont("he", FONT);
  doc.registerFont("he-b", FONT_BOLD);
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
    doc.font(font).fontSize(size);
    lines.forEach((ln, i) => {
      // a single token wider than the cell (e.g. a date) is shrunk to fit rather than broken
      let fs = size;
      while (fs > 5 && doc.font(font).fontSize(fs).widthOfString(ln) > width) fs -= 0.5;
      doc.font(font).fontSize(fs);
      drawVisualLine(doc, ln, x, y + i * (size + 2.5), width, "right");
    });
    return lines.length * (size + 2.5);
  };

  rtlText(r.title, L, doc.y, W, "he-b", 16);
  doc.moveDown(0.2);
  let y = doc.page.margins.top + 24;
  y += rtlText(r.subtitle, L, y, W, "he", 9) + 6;

  for (const s of r.sections) {
    const widths = (s.widths ?? s.columns.map(() => 100 / s.columns.length)).map((p) => (p / 100) * W);
    // columns are laid out right-to-left
    const xs: number[] = [];
    let acc = L + W;
    widths.forEach((w) => { acc -= w; xs.push(acc); });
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
    if (!s.rows.length) { y += rtlText("אין נתונים", L, y + 4, W - 6, "he", 9) + 10; continue; }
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
    doc.font("he").fontSize(8).fillColor("#666");
    drawVisualLine(doc, `כל הזכויות שמורות לאריאל בן עמי · עמוד ${i + 1} מתוך ${range.count}`, L, fy, W, "center");
  }
  doc.end();
  return done;
}
