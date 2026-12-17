// ==========================================
// DGCRM — MONTHLY COLLECTION STATEMENT (reconciliation with Tally)
// ==========================================
// V_31.0 (client review) — replaces the earlier "upload any CSV" check.
// The office's own sheet, one per building per month:
//   FLAT NO. | NAME | DATE | A/C | MODE | AMOUNT | RECEIVED DATE | RECEIVED
// DGCRM makes one row per payment it has for the flat that month (an empty
// row when none) and fills everything except RECEIVED DATE and RECEIVED. The
// employee enters those from Tally, inserts a row under the flat for a
// payment Tally has and DGCRM does not, and uploads the sheet; each row is
// compared with its own DGCRM payment (hidden ENTRY column). Nothing in DGCRM
// is changed.
//
// Pure functions + the workbook layout (ExcelJS is passed in, so the page
// loads it only when needed).
import type ExcelJSNS from 'exceljs';

export interface StatementRow {
  customer_id: number; customer_code: string; flat: string; name: string;
  regular: boolean; emi_day: number | null; account: string; mode: string; amount: number;
  /** DGCRM's payments of the flat that month: one sheet row each (none = one empty row). */
  payments: { key: string; mode: string | null }[];
}
export interface StatementBuilding { id: number; name: string; rows: StatementRow[] }
export interface ReceivedPayment {
  customer_id: number; key: string; receipt: string | null; amount: number; date: string;
  types: string[]; mode: string | null; approved: boolean;
}

/** One filled RECEIVED DATE / RECEIVED row of the uploaded sheet. */
export interface SheetEntry {
  sheet: string; line: number; code: string; flat: string; name: string;
  /** The DGCRM payment this row stands for ('' = a row the employee added). */
  key: string;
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
const HEADER = ['FLAT NO.', 'NAME', 'DATE', 'A/C', 'MODE', 'AMOUNT', 'RECEIVED DATE', 'RECEIVED', 'STATUS', 'CUSTOMER ID', 'ENTRY'];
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
    ws.columns = [11, 30, 8, 12, 10, 12, 15, 14, 11, 13, 10].map((width) => ({ width }));
    ws.getColumn(11).hidden = true; // ENTRY: ties a row to its DGCRM payment
    // Prints on A4 landscape, all columns on one page across.
    ws.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4' };

    ws.mergeCells('A1:H1');
    Object.assign(ws.getCell('A1'), { value: firstDay, numFmt: 'mmm-yy' });
    ws.getCell('A1').font = { italic: true, size: 16 };
    ws.getCell('A1').alignment = { horizontal: 'center' };
    ws.getRow(1).height = 21;
    ws.getCell('J1').value = 'Fill RECEIVED DATE and RECEIVED from Tally, one row per payment. For a payment not listed, insert a row under the flat (same FLAT NO.). Do not change CUSTOMER ID.';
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

    // One row per payment DGCRM has for the flat this month (an empty row
    // when none), so the employee fills each from Tally; a payment Tally has
    // and DGCRM does not goes on a row inserted under the flat (same FLAT NO.).
    let r = 5;
    b.rows.forEach((row, idx) => {
      const shade = idx % 2 === 1 ? SHADE : undefined;
      const slots = row.payments.length ? row.payments : [{ key: '', mode: null }];
      slots.forEach((pay, k) => {
        const line = ws.getRow(r);
        const first = k === 0;
        line.getCell(1).value = row.flat;
        line.getCell(2).value = row.name;
        if (first && row.regular) {
          line.getCell(3).value = row.emi_day;
          line.getCell(4).value = row.account || null;
          line.getCell(6).value = row.amount;
        } else if (first) {
          ws.mergeCells(r, 3, r, 6);
          line.getCell(3).value = 'NOT REGULAR';
        }
        if (row.regular || !first) line.getCell(5).value = pay.mode || (first ? row.mode : null) || null;
        line.getCell(9).value = { formula: `IF(H${r}="","PENDING","PAID")` } as ExcelJSNS.CellFormulaValue;
        line.getCell(10).value = row.customer_code;
        line.getCell(11).value = pay.key || null;
        const last = k === slots.length - 1;
        for (let col = 1; col <= 11; col++) {
          const c = line.getCell(col);
          c.alignment = { horizontal: col === 2 ? 'left' : 'center', vertical: 'middle' };
          c.border = { bottom: last ? THIN : { style: 'hair' }, left: col === 1 || col === 7 ? THIN : undefined, right: col === 8 ? THIN : undefined };
          if (first && !row.regular && col >= 3 && col <= 6) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NOT_REGULAR_FILL } };
          else if (shade) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: shade } };
        }
        line.getCell(6).numFmt = RUPEE;
        line.getCell(7).numFmt = 'dd-mmm-yy';
        line.getCell(8).numFmt = RUPEE;
        line.getCell(9).font = { bold: true };
        line.getCell(10).font = { size: 9, color: { argb: 'FF6B7280' } };
        r++;
      });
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
      const key = textOf(cellValue(row.getCell(11).value));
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
        sheet: ws.name, line: n, code, key, flat: a, name: name || lastName,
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
 * Compares the sheet with DGCRM row by row: each row made for a DGCRM payment
 * (ENTRY) against that payment — same amount and date = matched, else what
 * differs; left empty = not in Tally. A row the employee added (or filled on
 * a flat with no payment) is a payment not in DGCRM — unless it matches one
 * entered in DGCRM after the statement was downloaded. A Multiple Payment is
 * one payment (one receipt).
 */
export function compareStatement(
  entries: SheetEntry[], payments: ReceivedPayment[], buildings: StatementBuilding[],
): ResultRow[] {
  const byCode = new Map<string, { row: StatementRow; building: string }>();
  for (const b of buildings) for (const r of b.rows) byCode.set(r.customer_code.toUpperCase(), { row: r, building: b.name });
  const byKey = new Map(payments.map((p) => [p.key, p]));
  const used = new Set<string>();
  const out: ResultRow[] = [];
  const same = (a: number, b: number) => Math.abs(a - b) < 0.5;
  const result = (kind: ResultKind, c: { row: StatementRow; building: string } | undefined, e: SheetEntry | null, p: ReceivedPayment | null, note: string): ResultRow => ({
    kind, building: c?.building ?? e?.sheet ?? '', flat: c?.row.flat ?? e?.flat ?? '', name: c?.row.name ?? e?.name ?? '',
    code: c?.row.customer_code ?? e?.code ?? '', entries: e ? [e] : [], payments: p ? [p] : [],
    sheetTotal: e?.amount ?? 0, crmTotal: p?.amount ?? 0, note: note + (p && !p.approved ? ' · Awaiting approval in DGCRM.' : ''),
  });
  const compareRow = (c: { row: StatementRow; building: string } | undefined, e: SheetEntry, p: ReceivedPayment) => {
    used.add(p.key);
    if (!same(e.amount!, p.amount)) {
      return result('amount_differs', c, e, p, `Tally ${inr(e.amount!)}, DGCRM ${inr(p.amount)} — difference ${inr(Math.abs(e.amount! - p.amount))}.`);
    }
    if (!e.dates.length) return result('date_differs', c, e, p, `Received Date not filled; DGCRM ${dmy(p.date)}.`);
    if (!e.dates.includes(p.date)) return result('date_differs', c, e, p, `Tally ${dateList(e.dates)}, DGCRM ${dmy(p.date)}.`);
    return result('matched', c, e, p, '');
  };

  const added: { c: { row: StatementRow; building: string } | undefined; e: SheetEntry }[] = [];
  for (const e of entries) {
    const c = byCode.get(e.code.toUpperCase());
    // A copied row carries the same ENTRY: only the first row is that payment's.
    const p = e.key && !used.has(e.key) ? byKey.get(e.key) : undefined;
    if (!c) { out.push(result('unknown_customer', undefined, e, null, `Row ${e.line}: no CUSTOMER ID — keep the flat's CUSTOMER ID (column J).`)); continue; }
    if (e.amount == null) {
      if (p) used.add(p.key);
      out.push(result(p ? 'missing_in_sheet' : 'note', c, e, p ?? null, `"${e.amountText || e.dateText}" — not read as an amount.`));
      continue;
    }
    if (e.key && !p && !byKey.has(e.key)) { out.push(result('not_in_dgcrm', c, e, null, 'This payment is no longer in DGCRM (deleted after the statement was downloaded).')); continue; }
    if (p) { out.push(compareRow(c, e, p)); continue; }
    added.push({ c, e });
  }
  // A row the employee added: a payment entered in DGCRM after the download
  // (not on any row) with the same amount, else not in DGCRM.
  for (const { c, e } of added) {
    const p = payments.find((x) => !used.has(x.key) && x.customer_id === c!.row.customer_id && same(x.amount, e.amount!)
      && (!e.dates.length || e.dates.includes(x.date)))
      ?? payments.find((x) => !used.has(x.key) && x.customer_id === c!.row.customer_id && same(x.amount, e.amount!));
    out.push(p ? compareRow(c, e, p) : result('not_in_dgcrm', c, e, null, `${inr(e.amount!)} in Tally, no such payment in DGCRM this month.`));
  }
  // DGCRM payments with nothing filled for them.
  for (const b of buildings) {
    for (const r of b.rows) {
      for (const p of payments.filter((x) => x.customer_id === r.customer_id && !used.has(x.key))) {
        out.push(result('missing_in_sheet', { row: r, building: b.name }, null, p, `${inr(p.amount)} on ${dmy(p.date)} (${p.types.join(' + ')}) in DGCRM, not filled from Tally.`));
      }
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
