// ==========================================
// DGCRM — PAYMENT RECONCILIATION (client review #16)
// ==========================================
// Compares a CSV/Excel list of payments with the payments entered in DGCRM
// for the chosen months. A file row is tied to a booking by Flat and
// Customer Name, then to one of that booking's payments by Amount and
// Received Date. Anything that does not line up is listed with the reason.
// Pure functions only (no React), so the rules sit in one place.

export type ColumnKey = 'flat' | 'name' | 'amount' | 'date' | 'reference';

export interface ColumnMap { flat: number; name: number; amount: number; date: number; reference: number }

export interface FileRow {
  line: number; // row number in the file (header = 1)
  flat: string;
  name: string;
  amount: number | null;
  date: string | null; // yyyy-mm-dd
  reference: string;
}

export interface SystemPayment {
  id: string;
  receipt: string | null;
  customer_code: string | null;
  customer_name: string;
  joint_owner_name?: string | null;
  building: string | null;
  flat: string | null;
  amount: number;
  date: string | null; // received date, yyyy-mm-dd
  mode: string | null;
}

export type ResultKind =
  | 'matched'
  | 'date_differs'
  | 'amount_differs'
  | 'not_in_dgcrm'
  | 'customer_not_found'
  | 'unreadable'
  | 'missing_in_file';

export interface ResultRow {
  kind: ResultKind;
  file?: FileRow;
  system?: SystemPayment;
  note: string;
}

export const RESULT_LABEL: Record<ResultKind, string> = {
  matched: 'Matched',
  date_differs: 'Date differs',
  amount_differs: 'Amount differs',
  not_in_dgcrm: 'Not in DGCRM',
  customer_not_found: 'Flat / name not found',
  unreadable: 'Could not read row',
  missing_in_file: 'Missing in file',
};

// ── Reading the file ───────────────────────────────────────────────────

/** Splits CSV text into rows of cells (quotes, "" escapes, commas and new lines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      // Blank lines are kept so row numbers match the file; matching skips them.
      row.push(cell); cell = '';
      rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  while (rows.length > 0 && rows[rows.length - 1].every((c) => c.trim() === '')) rows.pop();
  return rows;
}

const HEADER_HINTS: Record<ColumnKey, RegExp[]> = {
  flat: [/^flat/i, /flat\s*no/i, /unit/i, /apartment/i, /^shop/i],
  name: [/customer/i, /^name$/i, /party/i, /payer/i, /^name/i, /narration/i, /description/i],
  amount: [/^amount/i, /credit/i, /deposit/i, /received/i, /amt/i],
  date: [/^date$/i, /value\s*date/i, /txn\s*date/i, /transaction\s*date/i, /date/i],
  reference: [/utr/i, /cheque/i, /chq/i, /ref/i, /transaction\s*id/i],
};

/** Guesses which column holds what from the header row; -1 when nothing fits. */
export function guessColumns(header: string[]): ColumnMap {
  const used = new Set<number>();
  const pick = (key: ColumnKey): number => {
    for (const re of HEADER_HINTS[key]) {
      const i = header.findIndex((h, idx) => !used.has(idx) && re.test(h.trim()));
      if (i >= 0) { used.add(i); return i; }
    }
    return -1;
  };
  // Most specific first, so "Amount" is not taken as the name, etc.
  const reference = pick('reference');
  const amount = pick('amount');
  const date = pick('date');
  const flat = pick('flat');
  const name = pick('name');
  return { flat, name, amount, date, reference };
}

/** "1,10,000.00", "₹ 5000", "5000 Cr" → number; null when there is no number. */
export function parseAmount(v: string): number | null {
  const cleaned = String(v ?? '').replace(/[₹,\s]|cr|dr|inr|rs\.?/gi, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, '0');
const valid = (y: number, m: number, d: number) => {
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
};

/**
 * Indian-style dates (day first): 05/11/2026, 5-11-26, 05.11.2026,
 * 05 Nov 2026, 5-Nov-26, plus ISO 2026-11-05. Returns yyyy-mm-dd or null.
 */
export function parseDate(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  const s = String(v ?? '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) { const [y, mo, d] = [+m[1], +m[2], +m[3]]; return valid(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null; }
  m = s.match(/^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{2,4})/);
  if (m) {
    const d = +m[1]; const mo = +m[2]; let y = +m[3]; if (y < 100) y += 2000;
    return valid(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }
  m = s.match(/^(\d{1,2})[/.\-\s]([A-Za-z]{3})[A-Za-z]*[/.\-\s,]*(\d{2,4})/);
  if (m) {
    const d = +m[1]; const mo = MONTHS[m[2].toLowerCase()]; let y = +m[3]; if (y < 100) y += 2000;
    return mo && valid(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }
  return null;
}

/** File rows from the cells of every row after the header. */
export function toFileRows(cells: unknown[][], map: ColumnMap): FileRow[] {
  const at = (r: unknown[], i: number) => (i >= 0 && i < r.length && r[i] != null ? r[i] : '');
  return cells.map((r, idx) => ({
    line: idx + 2,
    flat: String(at(r, map.flat)).trim(),
    name: String(at(r, map.name)).trim(),
    amount: typeof at(r, map.amount) === 'number' ? (at(r, map.amount) as number) : parseAmount(String(at(r, map.amount))),
    date: parseDate(at(r, map.date)),
    reference: String(at(r, map.reference)).trim(),
  }));
}

// ── Matching ───────────────────────────────────────────────────────────

/** "Flat 308", "A-308", "308" → "308"; "S3-2" stays "s32". Letters and digits only, lower case. */
export function flatKey(v: string | null | undefined): string {
  const s = String(v ?? '').toLowerCase().replace(/\b(flat|unit|shop|no|number)\b\.?/g, '').replace(/[^a-z0-9]/g, '');
  return s;
}

const nameWords = (v: string | null | undefined): string[] =>
  String(v ?? '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !['mr', 'mrs', 'ms', 'dr', 'shri', 'smt'].includes(w));

/** Same person when every word of the shorter name is in the other (order and initials aside). */
export function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
  const wa = nameWords(a); const wb = nameWords(b);
  if (wa.length === 0 || wb.length === 0) return false;
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  return short.every((w) => long.includes(w));
}

/** The flat in DGCRM ends with the file's flat (a file may write only "308" for "Flat 308"). */
export function sameFlat(fileFlat: string, systemFlat: string | null): boolean {
  const f = flatKey(fileFlat); const s = flatKey(systemFlat);
  if (!f || !s) return false;
  return s === f || s.endsWith(f) || f.endsWith(s);
}

const rupee = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const dmy = (ymd: string | null) => (ymd ? ymd.split('-').reverse().join('/') : '—');

/**
 * Each file row against the DGCRM payments; then every DGCRM payment no
 * file row used is reported as "Missing in file". A payment is used once.
 */
export function reconcile(fileRows: FileRow[], system: SystemPayment[]): ResultRow[] {
  const out: ResultRow[] = [];
  const used = new Set<string>();

  for (const f of fileRows) {
    if (!f.flat && !f.name) continue; // blank line / totals row
    if (f.amount == null || !f.date) {
      out.push({ kind: 'unreadable', file: f, note: f.amount == null ? 'No amount on this row.' : 'Date not recognised (use DD/MM/YYYY).' });
      continue;
    }
    const booking = system.filter((p) => sameFlat(f.flat, p.flat) && (sameName(f.name, p.customer_name) || sameName(f.name, p.joint_owner_name)));
    if (booking.length === 0) {
      out.push({ kind: 'customer_not_found', file: f, note: 'No DGCRM payment in these months for this flat and name.' });
      continue;
    }
    const open = booking.filter((p) => !used.has(p.id));
    const exact = open.find((p) => p.amount === f.amount && p.date === f.date);
    if (exact) { used.add(exact.id); out.push({ kind: 'matched', file: f, system: exact, note: '' }); continue; }
    const sameAmount = open.find((p) => p.amount === f.amount);
    if (sameAmount) {
      used.add(sameAmount.id);
      out.push({ kind: 'date_differs', file: f, system: sameAmount, note: `File ${dmy(f.date)}, DGCRM ${dmy(sameAmount.date)}.` });
      continue;
    }
    const sameDate = open.find((p) => p.date === f.date);
    if (sameDate) {
      used.add(sameDate.id);
      out.push({ kind: 'amount_differs', file: f, system: sameDate, note: `File ${rupee(f.amount)}, DGCRM ${rupee(sameDate.amount)}.` });
      continue;
    }
    out.push({ kind: 'not_in_dgcrm', file: f, note: `No ${rupee(f.amount)} payment on ${dmy(f.date)} for this flat.` });
  }

  for (const p of system) {
    if (!used.has(p.id)) out.push({ kind: 'missing_in_file', system: p, note: 'Entered in DGCRM but not in the file.' });
  }
  return out;
}

/** yyyy-mm-dd of the first day N months back (this month counts as one) and today. */
export function monthsRange(months: number, today: Date): [string, string] {
  const from = new Date(today.getFullYear(), today.getMonth() - (months - 1), 1);
  const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return [ymd(from), ymd(today)];
}
