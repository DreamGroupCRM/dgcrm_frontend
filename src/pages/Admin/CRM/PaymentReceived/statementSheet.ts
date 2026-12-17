// ==========================================
// DGCRM — MONTHLY COLLECTION STATEMENT (reconciliation with Tally)
// ==========================================
// V_31.0 (client review) — replaces the earlier "upload any CSV" check.
// The office's own sheet, one per building per month:
//   FLAT NO. | NAME | DATE | A/C | MODE | AMOUNT | RECEIVED DATE | RECEIVED
// DGCRM fills everything except RECEIVED DATE and RECEIVED. The employee
// enters those from Tally (one row per flat, as before: two payments are
// "8 & 25 may" and their total), uploads the sheet back, and each flat's
// total is compared with the payments entered in DGCRM for that month
// (each payment is already in DGCRM). Nothing in DGCRM is changed.
//
// Pure functions + the workbook layout (ExcelJS is passed in, so the page
// loads it only when needed).
import type ExcelJSNS from 'exceljs';

export interface StatementRow {
  customer_id: number; customer_code: string; flat: string; name: string;
  regular: boolean; emi_day: number | null; account: string; mode: string; amount: number;
}
export interface StatementBuilding { id: number; name: string; rows: StatementRow[] }
export interface ReceivedPayment {
  customer_id: number; key: string; receipt: string | null; amount: number; date: string;
  types: string[]; mode: string | null; approved: boolean;
}

/** One filled RECEIVED DATE / RECEIVED row of the uploaded sheet. */
export interface SheetEntry {
  sheet: string; line: number; code: string; flat: string; name: string;
  amount: number | null;
  /** Every date read from RECEIVED DATE ("8 & 25 may" = two). */
  dates: string[];
  amountText: string; dateText: string;
}

export type ResultKind = 'matched' | 'amount_differs' | 'date_differs' | 'not_in_dgcrm' | 'missing_in_sheet' | 'unknown_customer' | 'note';
/** One flat's result for the month: the sheet's total and dates against DGCRM's payments. */
export interface ResultRow {
  kind: ResultKind; building: string; flat: string; name: string; code: string;
  entries: SheetEntry[]; payments: ReceivedPayment[];
  sheetTotal: number; crmTotal: number; note: string;
}
export const RESULT_LABEL: Record<ResultKind, string> = {
  matched: 'Matched',
  amount_differs: 'Amount differs',
  date_differs: 'Date differs',
  not_in_dgcrm: 'In Tally, not in DGCRM',
  missing_in_sheet: 'In DGCRM, not in Tally',
  unknown_customer: 'Row not linked',
  note: 'Note (not a payment)',
};

export const META_SHEET = '_dgcrm';
const META_MARK = 'DGCRM-STATEMENT-1';
const HEADER = ['FLAT NO.', 'NAME', 'DATE', 'A/C', 'MODE', 'AMOUNT', 'RECEIVED DATE', 'RECEIVED', 'STATUS', 'CUSTOMER ID'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** "DAISY MAY26" — the sheet's name, as the office names them (Excel: 31 characters, no []:*?/\). */
export function sheetName(building: string, ym: string, taken: Set<string>): string {
  const [y, m] = ym.split('-');
  const suffix = ` ${MONTHS[Number(m) - 1]}${y.slice(2)}`;
  const base = building.toUpperCase().replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31 - suffix.length);
  let name = `${base}${suffix}`;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base.slice(0, 31 - suffix.length - 3)}-${n}${suffix}`;
  taken.add(name.toLowerCase());
  return name;
}

const RUPEE = '"₹" #,##0';
const THIN = { style: 'thin' as const };
const BOX = { top: THIN, left: THIN, bottom: THIN, right: THIN };
const SHADE = 'FFDDEBF7'; // light blue, every other flat (as the office's sheet)
const NOT_REGULAR_FILL = 'FFE2EFDA';

/** The statement workbook: one sheet per building (as the office's own sheet) and a hidden sheet tying it to DGCRM. */
export function buildStatementWorkbook(ExcelJS: typeof ExcelJSNS, ym: string, buildings: StatementBuilding[]): ExcelJSNS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DGCRM';
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0));
  const firstDay = new Date(Date.UTC(y, m - 1, 1));
  const taken = new Set<string>();

  for (const b of buildings) {
    const ws = wb.addWorksheet(sheetName(b.name, ym, taken), { views: [{ state: 'frozen', ySplit: 4 }] });
    ws.columns = [11, 30, 8, 12, 10, 12, 15, 14, 11, 13].map((width) => ({ width }));
    // Prints on A4 landscape, all columns on one page across.
    ws.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4' };

    ws.mergeCells('A1:H1');
    Object.assign(ws.getCell('A1'), { value: firstDay, numFmt: 'mmm-yy' });
    ws.getCell('A1').font = { italic: true, size: 16 };
    ws.getCell('A1').alignment = { horizontal: 'center' };
    ws.getRow(1).height = 21;
    ws.getCell('J1').value = 'Fill RECEIVED DATE and RECEIVED from Tally. Do not change CUSTOMER ID.';
    ws.getCell('J1').font = { italic: true, size: 9, color: { argb: 'FF6B7280' } };

    ws.mergeCells('A3:H3');
    ws.getCell('A3').value = b.name.toUpperCase();
    ws.getCell('A3').font = { size: 20, bold: true };
    ws.getCell('A3').alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getCell('A3').border = BOX;
    ws.getRow(3).height = 27;

    const head = ws.getRow(4);
    HEADER.forEach((h, i) => {
      const c = head.getCell(i + 1);
      c.value = h; c.font = { bold: true, size: 11 }; c.border = BOX;
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i === 6 || i === 7 ? 'FFFFF2CC' : 'FFF2F2F2' } };
    });
    head.height = 22;

    // One row per flat, as the office's sheet. Two payments in the month: one
    // row with both dates ("8 & 25 may") and the total, or a row inserted
    // under it with the same FLAT NO.
    let r = 5;
    b.rows.forEach((row, idx) => {
      const line = ws.getRow(r);
      line.getCell(1).value = row.flat;
      line.getCell(2).value = row.name;
      if (row.regular) {
        line.getCell(3).value = row.emi_day;
        line.getCell(4).value = row.account || null;
        line.getCell(5).value = row.mode || null;
        line.getCell(6).value = row.amount;
      } else {
        ws.mergeCells(r, 3, r, 6);
        line.getCell(3).value = 'NOT REGULAR';
      }
      line.getCell(9).value = { formula: `IF(H${r}="","PENDING","PAID")` } as ExcelJSNS.CellFormulaValue;
      line.getCell(10).value = row.customer_code;
      const shade = idx % 2 === 1 ? SHADE : undefined;
      for (let col = 1; col <= 10; col++) {
        const c = line.getCell(col);
        c.alignment = { horizontal: col === 2 ? 'left' : 'center', vertical: 'middle' };
        c.border = { bottom: THIN, left: col === 1 || col === 7 ? THIN : undefined, right: col === 8 ? THIN : undefined };
        if (!row.regular && col >= 3 && col <= 6) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NOT_REGULAR_FILL } };
        else if (shade) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: shade } };
      }
      line.getCell(6).numFmt = RUPEE;
      line.getCell(7).numFmt = 'dd-mmm-yy';
      line.getCell(8).numFmt = RUPEE;
      line.getCell(9).font = { bold: true };
      line.getCell(10).font = { size: 9, color: { argb: 'FF6B7280' } };
      r++;
    });
    const lastData = Math.max(5, r - 1);

    r++;
    const tot = ws.getRow(r);
    tot.getCell(1).value = `${b.rows.length} FLATS`;
    ws.mergeCells(r, 2, r, 5);
    tot.getCell(2).value = 'TOTAL →';
    tot.getCell(6).value = { formula: `SUM(F5:F${lastData})` } as ExcelJSNS.CellFormulaValue;
    tot.getCell(7).value = 'COLLECTED';
    tot.getCell(8).value = { formula: `SUM(H5:H${lastData})` } as ExcelJSNS.CellFormulaValue;
    for (let col = 1; col <= 8; col++) {
      const c = tot.getCell(col);
      c.border = BOX; c.font = { bold: true, size: 12 }; c.alignment = { horizontal: 'center' };
    }
    tot.getCell(6).numFmt = RUPEE; tot.getCell(8).numFmt = RUPEE;

    r += 2;
    ws.getCell(r, 2).value = 'NOTES';
    ws.getCell(r, 2).font = { bold: true };
    ws.mergeCells(r, 4, r, 6); ws.getCell(r, 4).value = 'TOTAL PAID';
    ws.getCell(r, 7).value = { formula: `COUNTIF(I5:I${lastData},"PAID")` } as ExcelJSNS.CellFormulaValue;
    ws.mergeCells(r + 1, 4, r + 1, 6); ws.getCell(r + 1, 4).value = 'TOTAL PENDING';
    ws.getCell(r + 1, 7).value = { formula: `COUNTIF(I5:I${lastData},"PENDING")` } as ExcelJSNS.CellFormulaValue;
    for (const rr of [r, r + 1]) for (const col of [4, 7]) { ws.getCell(rr, col).border = BOX; ws.getCell(rr, col).alignment = { horizontal: 'center' }; }
  }

  const meta = wb.addWorksheet(META_SHEET, { state: 'veryHidden' });
  meta.getCell('A1').value = META_MARK;
  meta.getCell('A2').value = ym;
  meta.getCell('A3').value = buildings.map((b) => b.id).join(',');
  return wb;
}

const pad = (n: number) => String(n).padStart(2, '0');
const ymdUTC = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** A RECEIVED DATE cell → yyyy-mm-dd (a date, an Excel serial, "12/05/2026", "12-May" in the statement's year), else null. */
export function readDate(v: unknown, ym: string): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : ymdUTC(v);
  if (typeof v === 'number' && v > 20000 && v < 80000) return ymdUTC(new Date(Date.UTC(1899, 11, 30) + v * 86400000));
  const s = String(v ?? '').trim();
  if (!s) return null;
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const d = new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[1])));
    return d.getUTCDate() === Number(m[1]) ? ymdUTC(d) : null;
  }
  m = /^(\d{1,2})[\s-]*([a-z]{3})[a-z]*[\s-]*(\d{2,4})?$/i.exec(s);
  if (m) {
    const mi = MONTHS.indexOf(m[2].toUpperCase());
    if (mi < 0) return null;
    const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : Number(ym.slice(0, 4));
    const d = new Date(Date.UTC(y, mi, Number(m[1])));
    return d.getUTCDate() === Number(m[1]) ? ymdUTC(d) : null;
  }
  return null;
}

/**
 * Every date in a RECEIVED DATE cell: a date, or text such as "8 & 25 may",
 * "03&18 jun", "12/05/2026, 25/05/2026". A bare day takes the month named
 * in the cell, else the statement's month.
 */
export function readDates(v: unknown, ym: string): string[] {
  const one = readDate(v, ym);
  if (one) return [one];
  const s = String(v ?? '').trim();
  if (!s) return [];
  const named = /([a-z]{3})[a-z]*/i.exec(s.replace(/\d+/g, ' '));
  const mi = named ? MONTHS.indexOf(named[1].toUpperCase()) : -1;
  const monthYm = mi >= 0 ? `${ym.slice(0, 4)}-${pad(mi + 1)}` : ym;
  const out: string[] = [];
  for (const part of s.split(/\s*(?:&|,|\band\b|\+)\s*/i)) {
    const full = readDate(part, ym);
    if (full) { out.push(full); continue; }
    const day = /^(\d{1,2})(?:st|nd|rd|th)?(?:\s+[a-z]+)?$/i.exec(part.trim());
    if (day) {
      const d = readDate(`${day[1]}/${monthYm.slice(5, 7)}/${monthYm.slice(0, 4)}`, ym);
      if (d) out.push(d);
    }
  }
  return out;
}

/** A RECEIVED cell → amount, else null ("NXT MONTH", "-", blank). */
export function readAmount(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v ?? '').replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

const cellValue = (v: unknown): unknown => {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const o = v as { result?: unknown; text?: unknown; richText?: { text: string }[] };
    if (o.result !== undefined) return o.result;
    if (o.richText) return o.richText.map((t) => t.text).join('');
    if (o.text !== undefined) return o.text;
  }
  return v;
};
const textOf = (v: unknown) => (v instanceof Date ? ymdUTC(v) : String(v ?? '').trim());

/** Reads a statement downloaded from DGCRM (and filled in): its month, buildings and every RECEIVED entry. */
export function parseStatementWorkbook(wb: ExcelJSNS.Workbook): { month: string; buildingIds: number[]; entries: SheetEntry[] } {
  const meta = wb.getWorksheet(META_SHEET);
  if (!meta || String(meta.getCell('A1').value) !== META_MARK) {
    throw new Error('This is not a statement downloaded from DGCRM. Download the statement first, fill RECEIVED DATE and RECEIVED, then upload that file.');
  }
  const month = String(meta.getCell('A2').value ?? '');
  const buildingIds = String(meta.getCell('A3').value ?? '').split(',').map(Number).filter((n) => n > 0);
  const entries: SheetEntry[] = [];
  for (const ws of wb.worksheets) {
    if (ws.name === META_SHEET) continue;
    let inData = false;
    let lastFlat = ''; let lastCode = ''; let lastName = '';
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const a = textOf(cellValue(row.getCell(1).value));
      if (!inData) { if (a.toUpperCase() === 'FLAT NO.') inData = true; return; }
      if (/FLATS$/i.test(a) || /TOTAL/i.test(textOf(cellValue(row.getCell(2).value)))) { inData = false; return; }
      const name = textOf(cellValue(row.getCell(2).value));
      let code = textOf(cellValue(row.getCell(10).value));
      // A row the user inserted: same flat as the row above, so the same customer.
      if (!code && a && a === lastFlat) code = lastCode;
      if (a) lastFlat = a;
      if (code) lastCode = code;
      if (name) lastName = name;
      const rawDate = cellValue(row.getCell(7).value);
      const rawAmount = cellValue(row.getCell(8).value);
      const dateText = textOf(rawDate); const amountText = textOf(rawAmount);
      if (!dateText && !amountText) return;
      entries.push({
        sheet: ws.name, line: n, code, flat: a, name: name || lastName,
        amount: readAmount(rawAmount), dates: readDates(rawDate, month), amountText, dateText,
      });
    });
  }
  return { month, buildingIds, entries };
}

const dmy = (ymd: string | null | undefined) => (ymd ? ymd.split('-').reverse().join('/') : '');
const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const dateList = (dates: string[]) => [...new Set(dates)].sort().map(dmy).join(', ');

/**
 * Compares the sheet with DGCRM flat by flat for the month. Each payment is
 * already in DGCRM, so the sheet may hold one row per flat (both dates and
 * the total): the flat's sheet total must equal its DGCRM total, and the
 * sheet's dates the DGCRM payments' dates. A Multiple Payment is one payment.
 */
export function compareStatement(
  entries: SheetEntry[], payments: ReceivedPayment[], buildings: StatementBuilding[],
): ResultRow[] {
  const byCode = new Map<string, { row: StatementRow; building: string }>();
  for (const b of buildings) for (const r of b.rows) byCode.set(r.customer_code.toUpperCase(), { row: r, building: b.name });
  const paid = new Map<number, ReceivedPayment[]>();
  for (const p of payments) paid.set(p.customer_id, [...(paid.get(p.customer_id) ?? []), p]);
  const sheetOf = new Map<number, SheetEntry[]>();

  const out: ResultRow[] = [];
  for (const e of entries) {
    const c = byCode.get(e.code.toUpperCase());
    if (!c) {
      out.push({ kind: 'unknown_customer', building: e.sheet, flat: e.flat, name: e.name, code: e.code, entries: [e], payments: [],
        sheetTotal: e.amount ?? 0, crmTotal: 0, note: `Row ${e.line}: no CUSTOMER ID — keep the flat's CUSTOMER ID (column J).` });
      continue;
    }
    if (e.amount == null) {
      out.push({ kind: 'note', building: c.building, flat: c.row.flat, name: c.row.name, code: c.row.customer_code, entries: [e], payments: [],
        sheetTotal: 0, crmTotal: 0, note: `"${e.amountText || e.dateText}" — not read as an amount.` });
      continue;
    }
    sheetOf.set(c.row.customer_id, [...(sheetOf.get(c.row.customer_id) ?? []), e]);
  }

  for (const b of buildings) {
    for (const r of b.rows) {
      const sheet = sheetOf.get(r.customer_id) ?? [];
      const crm = paid.get(r.customer_id) ?? [];
      if (!sheet.length && !crm.length) continue; // nothing received, nothing entered
      const sheetTotal = sheet.reduce((s, e) => s + (e.amount ?? 0), 0);
      const crmTotal = crm.reduce((s, p) => s + p.amount, 0);
      const sheetDates = [...new Set(sheet.flatMap((e) => e.dates))].sort();
      const crmDates = [...new Set(crm.map((p) => p.date))].sort();
      const awaiting = crm.some((p) => !p.approved) ? ' · Awaiting approval in DGCRM.' : '';
      const base = { building: b.name, flat: r.flat, name: r.name, code: r.customer_code, entries: sheet, payments: crm, sheetTotal, crmTotal };
      let kind: ResultKind; let note: string;
      if (!sheet.length) { kind = 'missing_in_sheet'; note = `${inr(crmTotal)} received in DGCRM (${dateList(crmDates)}), not in the sheet.`; }
      else if (!crm.length) { kind = 'not_in_dgcrm'; note = `${inr(sheetTotal)} in the sheet, no payment in DGCRM this month.`; }
      else if (Math.abs(sheetTotal - crmTotal) >= 0.5) {
        kind = 'amount_differs';
        note = `Tally ${inr(sheetTotal)}, DGCRM ${inr(crmTotal)} — difference ${inr(Math.abs(sheetTotal - crmTotal))}.`;
      } else if (!sheetDates.length) { kind = 'date_differs'; note = `Received Date not filled; DGCRM ${dateList(crmDates)}.`; }
      else if (sheetDates.join() !== crmDates.join()) { kind = 'date_differs'; note = `Tally ${dateList(sheetDates)}, DGCRM ${dateList(crmDates)}.`; }
      else { kind = 'matched'; note = crm.length > 1 ? `${crm.length} payments in DGCRM.` : ''; }
      out.push({ ...base, kind, note: note + awaiting });
    }
  }
  return out;
}

/** The result as a workbook (one row per flat, with the reason). */
export function buildResultWorkbook(ExcelJS: typeof ExcelJSNS, ym: string, results: ResultRow[]): ExcelJSNS.Workbook {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`RECON ${ym}`, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: 'STATUS', width: 24 }, { header: 'BUILDING', width: 18 }, { header: 'FLAT NO.', width: 10 }, { header: 'NAME', width: 28 },
    { header: 'CUSTOMER ID', width: 12 }, { header: 'TALLY DATE', width: 22 }, { header: 'TALLY AMOUNT', width: 14 },
    { header: 'DGCRM DATE', width: 22 }, { header: 'DGCRM AMOUNT', width: 14 }, { header: 'RECEIPT NO.', width: 22 },
    { header: 'PAYMENT TYPE', width: 22 }, { header: 'NOTE', width: 55 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of results) {
    ws.addRow([
      RESULT_LABEL[r.kind], r.building, r.flat, r.name, r.code,
      r.entries.map((e) => (e.dates.length ? dateList(e.dates) : e.dateText)).filter(Boolean).join(' | '),
      r.entries.length ? (r.kind === 'note' ? r.entries[0].amountText : r.sheetTotal) : '',
      dateList(r.payments.map((p) => p.date)), r.payments.length ? r.crmTotal : '',
      r.payments.map((p) => p.receipt || '—').join(', '), [...new Set(r.payments.flatMap((p) => p.types))].join(' + '), r.note,
    ]);
  }
  for (const col of [7, 9]) ws.getColumn(col).numFmt = RUPEE;
  return wb;
}
