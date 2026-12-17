// ==========================================
// DGCRM — MONTHLY COLLECTION STATEMENT (reconciliation with Tally)
// ==========================================
// V_31.0 (client review) — replaces the earlier "upload any CSV" check.
// The office's own sheet, one per building per month:
//   FLAT NO. | NAME | DATE | A/C | MODE | AMOUNT | RECEIVED DATE | RECEIVED
// DGCRM fills everything except RECEIVED DATE and RECEIVED. The employee
// enters those from Tally (one row per payment: each flat has two spare
// rows), uploads the sheet back, and every entry is compared with the
// payments entered in DGCRM for that month. Nothing in DGCRM is changed.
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

/** One RECEIVED DATE / RECEIVED pair read from the uploaded sheet. */
export interface SheetEntry {
  sheet: string; line: number; code: string; flat: string; name: string;
  amount: number | null; date: string | null; amountText: string; dateText: string;
}

export type ResultKind = 'matched' | 'amount_differs' | 'date_differs' | 'not_in_dgcrm' | 'missing_in_sheet' | 'unknown_customer' | 'note';
export interface ResultRow {
  kind: ResultKind; building: string; flat: string; name: string; code: string;
  entry?: SheetEntry; payment?: ReceivedPayment; note: string;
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
const EXTRA_ROWS = 2; // spare rows per flat for a 2nd / 3rd payment in the month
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
    ws.getCell('J1').value = 'Fill RECEIVED DATE and RECEIVED from Tally (one row per payment).';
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

    let r = 5;
    b.rows.forEach((row, idx) => {
      const first = r;
      const shade = idx % 2 === 1 ? SHADE : undefined;
      for (let k = 0; k <= EXTRA_ROWS; k++) {
        const line = ws.getRow(r);
        const main = k === 0;
        line.getCell(1).value = row.flat;
        line.getCell(2).value = main ? row.name : `  ↳ ${k === 1 ? '2nd' : '3rd'} payment (if any)`;
        if (main) {
          if (row.regular) {
            line.getCell(3).value = row.emi_day;
            line.getCell(4).value = row.account || null;
            line.getCell(5).value = row.mode || null;
            line.getCell(6).value = row.amount;
          } else {
            ws.mergeCells(r, 3, r, 6);
            line.getCell(3).value = 'NOT REGULAR';
            line.getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NOT_REGULAR_FILL } };
          }
        }
        line.getCell(10).value = row.customer_code;
        for (let col = 1; col <= 10; col++) {
          const c = line.getCell(col);
          c.alignment = { horizontal: col === 2 ? 'left' : 'center', vertical: 'middle' };
          c.border = { bottom: k === EXTRA_ROWS ? THIN : undefined, left: col === 1 || col === 7 ? THIN : undefined, right: col === 8 ? THIN : undefined };
          if (shade && !(main && !row.regular && col >= 3 && col <= 6)) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: shade } };
          if (!main && col <= 2) c.font = { size: 9, color: { argb: 'FF9CA3AF' } };
        }
        line.getCell(6).numFmt = RUPEE;
        line.getCell(7).numFmt = 'dd-mmm-yy';
        line.getCell(8).numFmt = RUPEE;
        line.getCell(10).font = { size: 9, color: { argb: 'FF6B7280' } };
        // A Received Date in this month; an amount above zero (a warning, not a block).
        line.getCell(7).dataValidation = {
          type: 'date', operator: 'between', allowBlank: true, showErrorMessage: true, errorStyle: 'warning',
          formulae: [firstDay, lastDay], errorTitle: 'Received Date', error: `Expected a date in ${MONTHS[m - 1]} ${y}.`,
        };
        line.getCell(8).dataValidation = {
          type: 'decimal', operator: 'greaterThan', allowBlank: true, showErrorMessage: true, errorStyle: 'warning',
          formulae: [0], errorTitle: 'Received', error: 'Enter the amount received (a number).',
        };
        r++;
      }
      ws.getCell(first, 9).value = { formula: `IF(SUM(H${first}:H${r - 1})=0,"PENDING","PAID")` } as ExcelJSNS.CellFormulaValue;
      ws.getCell(first, 9).font = { bold: true };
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
      if (name && !name.startsWith('↳')) lastName = name;
      const rawDate = cellValue(row.getCell(7).value);
      const rawAmount = cellValue(row.getCell(8).value);
      const dateText = textOf(rawDate); const amountText = textOf(rawAmount);
      if (!dateText && !amountText) return;
      entries.push({
        sheet: ws.name, line: n, code, flat: a, name: name.startsWith('↳') || !name ? lastName : name,
        amount: readAmount(rawAmount), date: readDate(rawDate, month), amountText, dateText,
      });
    });
  }
  return { month, buildingIds, entries };
}

const dmy = (ymd: string | null | undefined) => (ymd ? ymd.split('-').reverse().join('/') : '');

/**
 * Compares the sheet's entries with DGCRM's payments of the month, flat by
 * flat: same amount and date = matched; same amount, other date = date
 * differs; same date, other amount = amount differs; what is left on either
 * side is missing on the other. A Multiple Payment is one entry (one receipt).
 */
export function compareStatement(
  entries: SheetEntry[], payments: ReceivedPayment[], buildings: StatementBuilding[],
): ResultRow[] {
  const who = new Map<string, { id: number; flat: string; name: string; building: string }>();
  for (const b of buildings) for (const r of b.rows) who.set(r.customer_code.toUpperCase(), { id: r.customer_id, flat: r.flat, name: r.name, building: b.name });
  const byId = new Map<number, ReceivedPayment[]>();
  for (const p of payments) byId.set(p.customer_id, [...(byId.get(p.customer_id) ?? []), p]);

  const out: ResultRow[] = [];
  const sheetByCustomer = new Map<number, SheetEntry[]>();
  for (const e of entries) {
    const c = who.get(e.code.toUpperCase());
    if (!c) {
      out.push({ kind: 'unknown_customer', building: e.sheet, flat: e.flat, name: e.name, code: e.code, entry: e,
        note: `Row ${e.line}: no CUSTOMER ID — copy it from the flat's row (column J).` });
      continue;
    }
    if (e.amount == null) {
      out.push({ kind: 'note', building: c.building, flat: c.flat, name: c.name, code: e.code, entry: e,
        note: `"${e.amountText || e.dateText}" — not read as a payment.` });
      continue;
    }
    sheetByCustomer.set(c.id, [...(sheetByCustomer.get(c.id) ?? []), e]);
  }

  for (const b of buildings) {
    for (const r of b.rows) {
      const sheet = [...(sheetByCustomer.get(r.customer_id) ?? [])];
      const crm = [...(byId.get(r.customer_id) ?? [])];
      const base = { building: b.name, flat: r.flat, name: r.name, code: r.customer_code };
      const take = (test: (e: SheetEntry, p: ReceivedPayment) => boolean, kind: ResultKind, note: (e: SheetEntry, p: ReceivedPayment) => string) => {
        for (let i = 0; i < sheet.length; i++) {
          const e = sheet[i];
          const j = crm.findIndex((p) => test(e, p));
          if (j < 0) continue;
          const p = crm[j];
          out.push({ ...base, kind, entry: e, payment: p, note: note(e, p) + (p.approved ? '' : ' · Awaiting approval in DGCRM.') });
          sheet.splice(i, 1); crm.splice(j, 1); i--;
        }
      };
      const same = (a: number, b2: number) => Math.abs(a - b2) < 0.5;
      take((e, p) => same(e.amount!, p.amount) && e.date === p.date, 'matched', () => '');
      take((e, p) => same(e.amount!, p.amount), 'date_differs',
        (e, p) => (e.date ? `Tally ${dmy(e.date)}, DGCRM ${dmy(p.date)}.` : `Received Date not filled in the sheet; DGCRM ${dmy(p.date)}.`));
      take((e, p) => !!e.date && e.date === p.date, 'amount_differs',
        (e, p) => `Tally ₹${e.amount!.toLocaleString('en-IN')}, DGCRM ₹${p.amount.toLocaleString('en-IN')}.`);
      for (const e of sheet) out.push({ ...base, kind: 'not_in_dgcrm', entry: e, note: 'Entered in the sheet, no matching payment in DGCRM this month.' });
      for (const p of crm) out.push({ ...base, kind: 'missing_in_sheet', payment: p, note: `${p.types.join(' + ')} entered in DGCRM, not in the sheet.` });
    }
  }
  return out;
}

/** The result as a workbook (one row per check, with the reason). */
export function buildResultWorkbook(ExcelJS: typeof ExcelJSNS, ym: string, results: ResultRow[]): ExcelJSNS.Workbook {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`RECON ${ym}`, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: 'STATUS', width: 24 }, { header: 'BUILDING', width: 18 }, { header: 'FLAT NO.', width: 10 }, { header: 'NAME', width: 28 },
    { header: 'CUSTOMER ID', width: 12 }, { header: 'TALLY DATE', width: 12 }, { header: 'TALLY AMOUNT', width: 13 },
    { header: 'DGCRM DATE', width: 12 }, { header: 'DGCRM AMOUNT', width: 13 }, { header: 'RECEIPT NO.', width: 14 },
    { header: 'PAYMENT TYPE', width: 18 }, { header: 'NOTE', width: 50 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of results) {
    ws.addRow([
      RESULT_LABEL[r.kind], r.building, r.flat, r.name, r.code,
      r.entry ? (r.entry.date ? dmy(r.entry.date) : r.entry.dateText) : '', r.entry ? (r.entry.amount ?? r.entry.amountText) : '',
      r.payment ? dmy(r.payment.date) : '', r.payment?.amount ?? '', r.payment?.receipt ?? '', r.payment?.types.join(' + ') ?? '', r.note,
    ]);
  }
  for (const col of [7, 9]) ws.getColumn(col).numFmt = RUPEE;
  return wb;
}
