// ==========================================
// DGCRM — MONTHLY COLLECTION STATEMENT (reconciliation)
// ==========================================
// V_32.0 (client review). The statement of a month is its collection list:
// made on the 1st, it has every due of the month (EMI, Booster, Possession,
// Booking …), one row each — no "NOT REGULAR" rows. One sheet per building:
//   Flat No | Customer Name (Cust ID) | Payment Type | Payment Date |
//   Received Date | Amount to be Paid | Amount Received | Mode of Payment |
//   Received By Employee
// DGCRM fills the due columns; the employee fills Received Date, Amount
// Received, Mode of Payment and Received By Employee (and inserts a row
// under the flat for a payment not listed), then uploads the sheet. Each
// row is compared side by side with DGCRM: the due (type, date, amount to
// be paid) and the payment received in DGCRM (date, amount, mode, employee).
// Nothing in DGCRM is changed.
//
// Pure functions + the workbook layout (ExcelJS is passed in, so the page
// loads it only when needed).
import type ExcelJSNS from 'exceljs';

export interface StatementDue { key: string; type: string; date: string; amount: number }
export interface StatementRow { customer_id: number; customer_code: string; flat: string; name: string; dues: StatementDue[] }
export interface StatementBuilding { id: number; name: string; rows: StatementRow[] }
export interface ReceivedPayment {
  customer_id: number; key: string; receipt: string | null; amount: number; date: string;
  types: string[]; mode: string | null; received_by: string | null; approved: boolean;
}

/** One data row of the uploaded sheet. */
export interface SheetEntry {
  sheet: string; line: number; code: string; flat: string; name: string;
  /** The DGCRM due this row stands for ('' = a row the employee added). */
  key: string;
  type: string; dueDate: string | null; dueDateText: string; toPay: number | null; toPayText: string;
  /** Received Date (a cell like "8 & 25 may" gives two). */
  dates: string[]; dateText: string;
  amount: number | null; amountText: string;
  mode: string; by: string;
}

/** A field shown in red in the comparison. */
export type DiffField = 'type' | 'dueDate' | 'toPay' | 'date' | 'amount' | 'mode' | 'by' | 'short';
export type ResultKind = 'matched' | 'differs' | 'short' | 'not_in_dgcrm' | 'missing_in_sheet' | 'removed' | 'pending' | 'unknown_customer' | 'note';
/** One row of the comparison: the sheet's row beside DGCRM's due and payment. */
export interface ResultRow {
  kind: ResultKind; building: string; flat: string; name: string; code: string;
  /** A row the employee inserted (not made by DGCRM). */
  added: boolean;
  entry: SheetEntry | null; due: StatementDue | null; payment: ReceivedPayment | null;
  diffs: DiffField[]; note: string;
}
export const RESULT_LABEL: Record<ResultKind, string> = {
  matched: 'Matched',
  differs: 'Does not match DGCRM',
  short: 'Received ≠ To be paid',
  not_in_dgcrm: 'Not in DGCRM',
  missing_in_sheet: 'In DGCRM, not in sheet',
  removed: 'Row removed from sheet',
  pending: 'Not received',
  unknown_customer: 'Customer not found',
  note: 'Not read as an amount',
};

export const META_SHEET = '_dgcrm';
/** V_32.0 format; a V_31 statement (…-1) has other columns and is refused on upload. */
const META_MARK = 'DGCRM-STATEMENT-2';
const OLD_MARK = 'DGCRM-STATEMENT-1';
export const HEADER = [
  'FLAT NO', 'CUSTOMER NAME (CUST ID)', 'PAYMENT TYPE', 'PAYMENT DATE', 'RECEIVED DATE',
  'AMOUNT TO BE PAID', 'AMOUNT RECEIVED', 'MODE OF PAYMENT', 'RECEIVED BY EMPLOYEE', 'CUSTOMER ID', 'DUE',
];
/** Column numbers (1-based). */
const C = { flat: 1, name: 2, type: 3, dueDate: 4, date: 5, toPay: 6, amount: 7, mode: 8, by: 9, code: 10, key: 11 } as const;
const FILL_COLS: number[] = [C.date, C.amount, C.mode, C.by];
export const MODE_OPTIONS = ['Cash', 'Cheque', 'Online', 'Other'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** "DAISY DEC26" — the sheet's name (Excel: 31 characters, no []:*?/\). */
export function sheetName(building: string, ym: string, taken: Set<string>): string {
  const [y, m] = ym.split('-');
  const suffix = ` ${MONTHS[Number(m) - 1]}${y.slice(2)}`;
  const base = building.toUpperCase().replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31 - suffix.length);
  let name = `${base}${suffix}`;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base.slice(0, 31 - suffix.length - 3)}-${n}${suffix}`;
  taken.add(name.toLowerCase());
  return name;
}

/** "RAHUL SHARMA (C0012)" — and back. */
export const nameWithCode = (name: string, code: string) => (code ? `${name} (${code})` : name);
export const codeFromName = (text: string) => /\(([^()]+)\)\s*$/.exec(text)?.[1]?.trim() ?? '';

const RUPEE = '"₹" #,##0';
const THIN = { style: 'thin' as const };
const BOX = { top: THIN, left: THIN, bottom: THIN, right: THIN };
const SHADE = 'FFDDEBF7'; // light blue, every other flat
const FILL_HEAD = 'FFFFF2CC'; // the columns the employee fills
const ymdDate = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

/** The statement workbook: one sheet per building and a hidden sheet tying it to DGCRM. */
export function buildStatementWorkbook(ExcelJS: typeof ExcelJSNS, ym: string, buildings: StatementBuilding[]): ExcelJSNS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DGCRM';
  const [y, m] = ym.split('-').map(Number);
  const firstDay = new Date(Date.UTC(y, m - 1, 1));
  const taken = new Set<string>();

  for (const b of buildings) {
    const ws = wb.addWorksheet(sheetName(b.name, ym, taken), { views: [{ state: 'frozen', ySplit: 4 }] });
    ws.columns = [10, 38, 24, 13, 14, 15, 15, 16, 22, 12, 8].map((width) => ({ width }));
    ws.getColumn(C.code).hidden = true;
    ws.getColumn(C.key).hidden = true;
    ws.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4' };

    ws.mergeCells('A1:I1');
    Object.assign(ws.getCell('A1'), { value: firstDay, numFmt: 'mmmm yyyy' });
    ws.getCell('A1').font = { bold: true, size: 15 };
    ws.getCell('A1').alignment = { horizontal: 'center' };
    ws.getRow(1).height = 21;
    ws.mergeCells('A2:I2');
    ws.getCell('A2').value = 'Fill the yellow columns: Received Date, Amount Received, Mode of Payment, Received By Employee. For a payment not listed, insert a row under the flat (same Flat No and Customer Name).';
    ws.getCell('A2').font = { italic: true, size: 9, color: { argb: 'FF6B7280' } };
    ws.getCell('A2').alignment = { horizontal: 'center', wrapText: true };
    ws.getRow(2).height = 26;

    ws.mergeCells('A3:I3');
    ws.getCell('A3').value = b.name.toUpperCase();
    ws.getCell('A3').font = { size: 18, bold: true };
    ws.getCell('A3').alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getCell('A3').border = BOX;
    ws.getRow(3).height = 26;

    const head = ws.getRow(4);
    HEADER.forEach((h, i) => {
      const c = head.getCell(i + 1);
      c.value = h; c.font = { bold: true, size: 10.5 }; c.border = BOX;
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL_COLS.includes(i + 1) ? FILL_HEAD : 'FFF2F2F2' } };
    });
    head.height = 30;

    let r = 5;
    b.rows.forEach((row, idx) => {
      const shade = idx % 2 === 1 ? SHADE : undefined;
      row.dues.forEach((due, k) => {
        const line = ws.getRow(r);
        line.getCell(C.flat).value = row.flat;
        line.getCell(C.name).value = nameWithCode(row.name, row.customer_code);
        line.getCell(C.type).value = due.type;
        line.getCell(C.dueDate).value = ymdDate(due.date);
        line.getCell(C.toPay).value = due.amount;
        line.getCell(C.code).value = row.customer_code;
        line.getCell(C.key).value = due.key;
        line.getCell(C.mode).dataValidation = {
          type: 'list', allowBlank: true, formulae: [`"${MODE_OPTIONS.join(',')}"`], showErrorMessage: false,
        };
        const last = k === row.dues.length - 1;
        for (let col = 1; col <= C.key; col++) {
          const c = line.getCell(col);
          c.alignment = { horizontal: col === C.name || col === C.type || col >= C.by ? 'left' : 'center', vertical: 'middle' };
          c.border = { top: THIN, bottom: last ? THIN : { style: 'hair' }, left: THIN, right: THIN };
          if (shade) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: shade } };
        }
        line.getCell(C.dueDate).numFmt = 'dd-mmm-yy';
        line.getCell(C.date).numFmt = 'dd-mmm-yy';
        line.getCell(C.toPay).numFmt = RUPEE;
        line.getCell(C.amount).numFmt = RUPEE;
        line.getCell(C.code).font = { size: 9, color: { argb: 'FF6B7280' } };
        r++;
      });
    });
    const lastData = Math.max(5, r - 1);
    if (!b.rows.length) {
      ws.mergeCells(r, 1, r, 9);
      ws.getCell(r, 1).value = 'No dues this month.';
      ws.getCell(r, 1).alignment = { horizontal: 'center' };
      r++;
    }

    r++;
    const tot = ws.getRow(r);
    tot.getCell(C.flat).value = `${b.rows.length} FLATS`;
    ws.mergeCells(r, C.name, r, C.date);
    tot.getCell(C.name).value = 'TOTAL →';
    tot.getCell(C.toPay).value = { formula: `SUM(F5:F${lastData})` } as ExcelJSNS.CellFormulaValue;
    tot.getCell(C.amount).value = { formula: `SUM(G5:G${lastData})` } as ExcelJSNS.CellFormulaValue;
    for (let col = 1; col <= C.by; col++) {
      const c = tot.getCell(col);
      c.border = BOX; c.font = { bold: true, size: 11.5 }; c.alignment = { horizontal: 'center' };
    }
    tot.getCell(C.toPay).numFmt = RUPEE; tot.getCell(C.amount).numFmt = RUPEE;
    ws.pageSetup.printArea = `A1:I${r}`; // the hidden CUSTOMER ID / DUE columns are not printed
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
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) return readDate(`${iso[3]}/${iso[2]}/${iso[1]}`, ym);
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

/** Saves a workbook as a download. */
export async function saveWorkbook(wb: { xlsx: { writeBuffer: () => Promise<ArrayBuffer> } }, fileName: string) {
  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const isHeader = (a: string) => /^FLAT NO\.?$/i.test(a);

/** Reads a statement downloaded from DGCRM (and filled in): its month, buildings and every data row. */
export function parseStatementWorkbook(wb: ExcelJSNS.Workbook): { month: string; buildingIds: number[]; entries: SheetEntry[] } {
  const meta = wb.getWorksheet(META_SHEET);
  const mark = meta ? String(meta.getCell('A1').value) : '';
  if (mark === OLD_MARK) {
    throw new Error('This statement downloaded from DGCRM is in the old format. Download the statement again and fill that one.');
  }
  if (mark !== META_MARK) {
    throw new Error('This is not a statement downloaded from DGCRM. Download the statement first, fill the yellow columns, then upload that file.');
  }
  const month = String(meta!.getCell('A2').value ?? '');
  const buildingIds = String(meta!.getCell('A3').value ?? '').split(',').map(Number).filter((n) => n > 0);
  const entries: SheetEntry[] = [];
  for (const ws of wb.worksheets) {
    if (ws.name === META_SHEET) continue;
    let inData = false;
    let lastFlat = ''; let lastCode = ''; let lastName = '';
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const get = (col: number) => cellValue(row.getCell(col).value);
      const flat = textOf(get(C.flat));
      if (!inData) { if (isHeader(flat)) inData = true; return; }
      if (/FLATS$/i.test(flat) || /TOTAL/i.test(textOf(get(C.name)))) { inData = false; return; }
      const nameText = textOf(get(C.name));
      const key = textOf(get(C.key));
      let code = textOf(get(C.code)) || codeFromName(nameText);
      // A row the user inserted: the customer of the row above when the flat is the same (or blank).
      if (!code && (!flat || flat === lastFlat)) code = lastCode;
      const all = [C.type, C.dueDate, C.date, C.toPay, C.amount, C.mode, C.by].map((col) => textOf(get(col)));
      if (!flat && !nameText && all.every((v) => !v)) return;
      if (flat) lastFlat = flat;
      if (code) lastCode = code;
      const name = nameText.replace(/\s*\([^()]*\)\s*$/, '') || lastName;
      if (name) lastName = name;
      const rawDue = get(C.dueDate); const rawDate = get(C.date); const rawToPay = get(C.toPay); const rawAmount = get(C.amount);
      entries.push({
        sheet: ws.name, line: n, code, key, flat: flat || lastFlat, name,
        type: textOf(get(C.type)), dueDate: readDate(rawDue, month), dueDateText: textOf(rawDue),
        toPay: readAmount(rawToPay), toPayText: textOf(rawToPay),
        dates: readDates(rawDate, month), dateText: textOf(rawDate),
        amount: readAmount(rawAmount), amountText: textOf(rawAmount),
        mode: textOf(get(C.mode)), by: textOf(get(C.by)),
      });
    });
  }
  return { month, buildingIds, entries };
}

export const dmy = (ymd: string | null | undefined) => (ymd ? ymd.split('-').reverse().join('/') : '');
const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const norm = (s: string | null | undefined) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const same = (a: number, b: number) => Math.abs(a - b) < 0.5;
/** "Sohel" for "Sohel Khan" is the same employee; any other spelling differs. */
export function sameEmployee(sheet: string, crm: string | null): boolean {
  const a = norm(sheet); const b = norm(crm);
  if (!a || !b) return a === b;
  return a === b || b.split(' ')[0] === a || a.split(' ')[0] === b;
}
const isFilled = (e: SheetEntry) => !!(e.amountText || e.dateText || e.mode || e.by);

/**
 * Compares the sheet with DGCRM, row by row:
 * - the due columns (Payment Type, Payment Date, Amount to be Paid) with the
 *   due DGCRM put on that row — a change is shown in red;
 * - the four filled columns with the payment received in DGCRM that month
 *   for the customer (same amount first, then same date, then any left);
 * - Amount Received with Amount to be Paid.
 * A row the employee inserted is checked the same way (its customer is the
 * flat's). A DGCRM payment no row was filled for is shown beside the
 * customer's empty row, else on its own.
 */
export function compareStatement(entries: SheetEntry[], payments: ReceivedPayment[], buildings: StatementBuilding[]): ResultRow[] {
  const byCode = new Map<string, { row: StatementRow; building: string }>();
  for (const b of buildings) for (const r of b.rows) byCode.set(r.customer_code.toUpperCase(), { row: r, building: b.name });
  // A customer with a payment this month but no due is not on the statement: known all the same for an added row.
  const out: ResultRow[] = [];
  const used = new Set<string>();
  const seenDue = new Set<string>();
  const base = (c: { row: StatementRow; building: string } | undefined, e: SheetEntry | null): Omit<ResultRow, 'kind' | 'diffs' | 'note' | 'payment' | 'due'> => ({
    building: c?.building ?? e?.sheet ?? '', flat: c?.row.flat ?? e?.flat ?? '', name: c?.row.name ?? e?.name ?? '',
    code: c?.row.customer_code ?? e?.code ?? '', added: !!e && !e.key, entry: e,
  });

  // 1. Each sheet row: its customer and due.
  type Pending = { c: { row: StatementRow; building: string }; e: SheetEntry; due: StatementDue | null; dueDiffs: DiffField[] };
  const rows: Pending[] = [];
  for (const e of entries) {
    const c = byCode.get(e.code.toUpperCase());
    if (!c) {
      if (isFilled(e) || e.toPayText) out.push({ ...base(undefined, e), kind: 'unknown_customer', due: null, payment: null, diffs: [], note: `${e.sheet} row ${e.line}: no customer with ID "${e.code || '—'}" on this statement. Keep the flat's Customer Name (Cust ID).` });
      continue;
    }
    const dueKey = `${c.row.customer_id}:${e.key}`;
    const due = e.key && !seenDue.has(dueKey) ? c.row.dues.find((d) => d.key === e.key) ?? null : null;
    if (due) seenDue.add(dueKey);
    const dueDiffs: DiffField[] = [];
    if (due) {
      if (norm(e.type) !== norm(due.type)) dueDiffs.push('type');
      if (e.dueDate !== due.date) dueDiffs.push('dueDate');
      if (e.toPay == null || !same(e.toPay, due.amount)) dueDiffs.push('toPay');
    } else if (e.toPayText || e.type || e.dueDateText) {
      // An inserted (or copied) row with due columns: not a due in DGCRM.
      if (e.type) dueDiffs.push('type');
      if (e.dueDateText) dueDiffs.push('dueDate');
      if (e.toPayText) dueDiffs.push('toPay');
    }
    rows.push({ c, e, due, dueDiffs });
  }

  // 2. Pair the filled rows with the customer's payments of the month.
  const pay = new Map<SheetEntry, ReceivedPayment>();
  const passes: ((e: SheetEntry, p: ReceivedPayment) => boolean)[] = [
    (e, p) => e.amount != null && same(e.amount, p.amount) && e.dates.includes(p.date),
    (e, p) => e.amount != null && same(e.amount, p.amount),
    (e, p) => e.dates.includes(p.date),
    () => true,
  ];
  for (const test of passes) {
    for (const { c, e } of rows) {
      if (pay.has(e) || !isFilled(e) || (e.amount == null && e.amountText)) continue;
      const p = payments.find((x) => !used.has(x.key) && x.customer_id === c.row.customer_id && test(e, x));
      if (p) { pay.set(e, p); used.add(p.key); }
    }
  }
  // A payment no row was filled for goes beside the customer's first empty row.
  for (const r of rows) {
    if (isFilled(r.e) || pay.has(r.e)) continue;
    const p = payments.find((x) => !used.has(x.key) && x.customer_id === r.c.row.customer_id);
    if (p) { pay.set(r.e, p); used.add(p.key); }
  }

  // 3. Each row's result.
  for (const { c, e, due, dueDiffs } of rows) {
    const p = pay.get(e) ?? null;
    const diffs: DiffField[] = [...dueDiffs];
    const notes: string[] = [];
    let kind: ResultKind;
    if (e.amount == null && e.amountText) {
      kind = 'note';
      notes.push(`Amount Received "${e.amountText}" is not a number.`);
    } else if (!isFilled(e)) {
      kind = p ? 'missing_in_sheet' : 'pending';
      if (p) { diffs.push('date', 'amount', 'mode', 'by'); notes.push(`DGCRM has ${inr(p.amount)} received on ${dmy(p.date)}; the row is empty.`); }
    } else if (!p) {
      kind = 'not_in_dgcrm';
      diffs.push('date', 'amount', 'mode', 'by');
      notes.push(`No payment of this customer in DGCRM this month for ${e.amount != null ? inr(e.amount) : 'this row'}.`);
    } else {
      if (e.amount == null || !same(e.amount, p.amount)) { diffs.push('amount'); notes.push(`Amount: sheet ${e.amount != null ? inr(e.amount) : '—'}, DGCRM ${inr(p.amount)}.`); }
      if (!e.dates.includes(p.date)) { diffs.push('date'); notes.push(`Received Date: sheet ${e.dateText || '—'}, DGCRM ${dmy(p.date)}.`); }
      if (norm(e.mode) !== norm(p.mode)) { diffs.push('mode'); notes.push(`Mode: sheet ${e.mode || '—'}, DGCRM ${p.mode || '—'}.`); }
      if (!sameEmployee(e.by, p.received_by)) { diffs.push('by'); notes.push(`Received By: sheet ${e.by || '—'}, DGCRM ${p.received_by || '—'}.`); }
      kind = diffs.length ? 'differs' : 'matched';
    }
    // Amount Received against Amount to be Paid (the due's, else the row's).
    const toPay = due?.amount ?? e.toPay;
    if (e.amount != null && toPay != null && !same(e.amount, toPay)) {
      diffs.push('short');
      notes.push(`Received ${inr(e.amount)} against ${inr(toPay)} to be paid (${e.amount < toPay ? 'short' : 'more'} by ${inr(Math.abs(toPay - e.amount))}).`);
      if (kind === 'matched') kind = 'short';
    }
    if (dueDiffs.length) {
      notes.unshift(due ? 'Due columns changed in the sheet (DGCRM values shown).' : 'Row added in the sheet.');
      if (kind === 'matched' || kind === 'short') kind = 'differs';
    }
    if (p && !p.approved) notes.push('Awaiting approval in DGCRM.');
    out.push({ ...base(c, e), kind, due, payment: p, diffs: [...new Set(diffs)], note: notes.join(' ') });
  }

  // 4. Dues whose row was deleted from the sheet, and payments with no row.
  for (const b of buildings) {
    for (const r of b.rows) {
      for (const d of r.dues) {
        if (seenDue.has(`${r.customer_id}:${d.key}`)) continue;
        const p = payments.find((x) => !used.has(x.key) && x.customer_id === r.customer_id) ?? null;
        if (p) used.add(p.key);
        out.push({ building: b.name, flat: r.flat, name: r.name, code: r.customer_code, added: false, entry: null, due: d, payment: p,
          kind: 'removed', diffs: ['type', 'dueDate', 'toPay', 'date', 'amount', 'mode', 'by'], note: 'This due is in DGCRM but its row is not in the uploaded sheet.' });
      }
      for (const p of payments.filter((x) => x.customer_id === r.customer_id && !used.has(x.key))) {
        used.add(p.key);
        out.push({ building: b.name, flat: r.flat, name: r.name, code: r.customer_code, added: false, entry: null, due: null, payment: p,
          kind: 'missing_in_sheet', diffs: ['date', 'amount', 'mode', 'by'], note: `${inr(p.amount)} received on ${dmy(p.date)} (${p.types.join(' + ')}) is in DGCRM, not in the sheet.` });
      }
    }
  }
  return out;
}

/** The comparison as a workbook: sheet and DGCRM side by side, differences in red. */
export function buildResultWorkbook(ExcelJS: typeof ExcelJSNS, ym: string, results: ResultRow[]): ExcelJSNS.Workbook {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`RECON ${ym}`, { views: [{ state: 'frozen', ySplit: 2 }] });
  const cols: [string, number][] = [
    ['STATUS', 22], ['BUILDING', 16], ['FLAT NO', 9], ['CUSTOMER NAME (CUST ID)', 30], ['PAYMENT TYPE', 22], ['PAYMENT DATE', 12], ['AMOUNT TO BE PAID', 14],
    ['RECEIVED DATE', 13], ['AMOUNT RECEIVED', 14], ['MODE OF PAYMENT', 13], ['RECEIVED BY EMPLOYEE', 20],
    ['RECEIVED DATE', 13], ['AMOUNT RECEIVED', 14], ['MODE OF PAYMENT', 13], ['RECEIVED BY EMPLOYEE', 20], ['RECEIPT NO.', 18],
    ['NOTE', 60],
  ];
  ws.columns = cols.map(([, width]) => ({ width }));
  ws.mergeCells(1, 1, 1, 7); ws.getCell(1, 1).value = 'DUE';
  ws.mergeCells(1, 8, 1, 11); ws.getCell(1, 8).value = 'UPLOADED SHEET';
  ws.mergeCells(1, 12, 1, 16); ws.getCell(1, 12).value = 'DGCRM';
  cols.forEach(([h], i) => { ws.getCell(2, i + 1).value = h; });
  for (const r of [1, 2]) ws.getRow(r).eachCell((c) => { c.font = { bold: true }; c.alignment = { horizontal: 'center', wrapText: true }; c.border = BOX; });
  const RED = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFFDE2E2' } };
  for (const r of results) {
    const e = r.entry; const p = r.payment;
    const row = ws.addRow([
      RESULT_LABEL[r.kind] + (r.added ? ' (added row)' : ''), r.building, r.flat, nameWithCode(r.name, r.code),
      r.due?.type ?? e?.type ?? '', dmy(r.due?.date ?? e?.dueDate) || e?.dueDateText || '', r.due?.amount ?? e?.toPay ?? '',
      e ? (e.dates.length ? e.dates.map(dmy).join(', ') : e.dateText) : '', e?.amount ?? e?.amountText ?? '', e?.mode ?? '', e?.by ?? '',
      dmy(p?.date), p?.amount ?? '', p?.mode ?? '', p?.received_by ?? '', p ? p.receipt || '—' : '',
      r.note,
    ]);
    const red: Record<DiffField, number[]> = { type: [5], dueDate: [6], toPay: [7], date: [8, 12], amount: [9, 13], mode: [10, 14], by: [11, 15], short: [7, 9] };
    for (const d of r.diffs) for (const col of red[d]) row.getCell(col).fill = RED;
  }
  for (const col of [7, 9, 13]) ws.getColumn(col).numFmt = RUPEE;
  return wb;
}
