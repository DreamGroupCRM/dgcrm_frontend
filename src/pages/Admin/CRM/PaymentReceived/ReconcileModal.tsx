// Client review (#16) — Payment Received: check a CSV/Excel list of payments
// (a bank statement, an accounts sheet) against what is entered in DGCRM for
// the chosen months. Rows are tied to a booking by Flat + Customer Name and
// to a payment by Amount + Received Date; every mismatch is listed with the
// reason. Read-only: nothing in DGCRM is changed.
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { MdClose, MdCompareArrows, MdUploadFile, MdDownload } from 'react-icons/md';
import { AppTheme } from '../../../../styles/theme';
import { fetchPaymentList, PaymentListRow } from '../../../../services/paymentService';
import { serverToday, serverTodayYmd } from '../../../../utils/serverTime';
import DateInput from '../../../../components/common/DateInput';
import {
  ColumnKey, ColumnMap, ResultKind, ResultRow, RESULT_LABEL, SystemPayment,
  guessColumns, monthsRange, parseCsv, reconcile, toFileRows,
} from './reconcile';

const MONTH_OPTIONS = [1, 2, 3, 6, 12];
const COLUMNS: { key: ColumnKey; label: string; required: boolean }[] = [
  { key: 'flat', label: 'Flat', required: true },
  { key: 'name', label: 'Customer Name', required: true },
  { key: 'amount', label: 'Amount', required: true },
  { key: 'date', label: 'Date', required: true },
  { key: 'reference', label: 'UTR / Cheque / Ref (optional)', required: false },
];
const KIND_COLOR: Record<ResultKind, string> = {
  matched: '#15803d', date_differs: '#b45309', amount_differs: '#c2410c', not_in_dgcrm: '#b91c1c',
  customer_not_found: '#b91c1c', unreadable: '#6b7280', missing_in_file: '#7c3aed',
};
const KIND_ORDER: ResultKind[] = ['amount_differs', 'date_differs', 'not_in_dgcrm', 'customer_not_found', 'missing_in_file', 'unreadable', 'matched'];

const ymdOf = (v: string | null | undefined): string | null => {
  if (!v) return null;
  const m = String(v).match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dmy = (ymd: string | null | undefined) => (ymd ? ymd.split('-').reverse().join('/') : '—');
const rupee = (n: number | null | undefined) => (n == null ? '—' : `₹${Number(n).toLocaleString('en-IN')}`);

/** Every row of the first sheet / the CSV, as plain cell values. */
async function readFile(file: File): Promise<unknown[][]> {
  if (/\.csv$/i.test(file.name) || file.type === 'text/csv') return parseCsv(await file.text());
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const rows: unknown[][] = [];
  ws.eachRow({ includeEmpty: true }, (row) => {
    const values = (row.values as unknown[]).slice(1).map((v) => {
      if (v && typeof v === 'object' && !(v instanceof Date)) {
        const o = v as { result?: unknown; text?: unknown; richText?: { text: string }[] };
        if (o.result !== undefined) return o.result;
        if (o.richText) return o.richText.map((r) => r.text).join('');
        if (o.text !== undefined) return o.text;
      }
      return v ?? '';
    });
    rows[row.number - 1] = values;
  });
  return Array.from(rows, (r) => r ?? []);
}

function toSystem(r: PaymentListRow): SystemPayment {
  return {
    id: String(r.id), receipt: r.receipt_number, customer_code: r.customer_code, customer_name: r.customer_name,
    joint_owner_name: (r as { joint_owner_name?: string | null }).joint_owner_name ?? null,
    building: [r.building_name, r.wing_name].filter(Boolean).join(' · ') || null, flat: r.flat_no,
    amount: Number(r.amount), date: ymdOf(r.payment_date ?? r.created_at), mode: r.mode_of_payment,
  };
}

function csvOf(results: ResultRow[]): string {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Status', 'File row', 'File date', 'File flat', 'File name', 'File amount', 'File ref', 'Receipt No', 'Customer', 'DGCRM name', 'DGCRM flat', 'DGCRM date', 'DGCRM amount', 'Note'];
  const lines = results.map((r) => [
    RESULT_LABEL[r.kind], r.file?.line ?? '', dmy(r.file?.date), r.file?.flat ?? '', r.file?.name ?? '', r.file?.amount ?? '', r.file?.reference ?? '',
    r.system?.receipt ?? '', r.system?.customer_code ?? '', r.system?.customer_name ?? '', r.system?.flat ?? '', dmy(r.system?.date), r.system?.amount ?? '', r.note,
  ].map(q).join(','));
  return [head.map(q).join(','), ...lines].join('\r\n');
}

export const ReconcileModal: React.FC<{ t: AppTheme; onClose: () => void }> = ({ t, onClose }) => {
  // '1' … '12' = this month / last N months; 'custom' = the From / To dates below.
  const [period, setPeriod] = useState('1');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [fileName, setFileName] = useState('');
  const [cells, setCells] = useState<unknown[][]>([]);
  const [reading, setReading] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<ResultRow[] | null>(null);
  const [outside, setOutside] = useState(0);
  const [show, setShow] = useState<'issues' | ResultKind>('issues');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // The Received Date range checked; null while a custom range is incomplete or reversed.
  const rangeOf = (p: string, cf: string, ct: string): [string, string] | null =>
    p === 'custom' ? (cf && ct && cf <= ct ? [cf, ct] : null) : monthsRange(Number(p), serverToday());
  const range = rangeOf(period, customFrom, customTo);
  const [from, to] = range ?? ['', ''];
  const changeRange = (p: string, cf: string, ct: string) => {
    setPeriod(p); setCustomFrom(cf); setCustomTo(ct); setResults(null);
    const r = rangeOf(p, cf, ct);
    if (r && cells.length > 1) compare(cells, r);
  };

  // Client review — no column picking: the columns are found from the
  // file's header row, and the check runs as soon as a file is chosen (and
  // again when the months change). A file without a needed column gets one
  // plain message naming it, plus a sample file to copy.
  const onFile = async (file: File | undefined) => {
    setResults(null); setError(''); setCells([]); setFileName(file?.name ?? '');
    if (!file) return;
    if (!/\.(csv|xlsx)$/i.test(file.name)) { setError('Please choose a .csv or .xlsx file.'); return; }
    setReading(true);
    let rows: unknown[][] = [];
    try {
      rows = await readFile(file);
    } catch {
      setError('Could not read this file. Save it as .csv or .xlsx and try again.');
      return;
    } finally {
      setReading(false);
    }
    if (rows.length < 2) { setError('The file has no rows under the column names.'); return; }
    setCells(rows);
    if (range) compare(rows, range);
    else setError('Choose the From and To dates to check.');
  };

  const compare = async (rows: unknown[][], [rangeFrom, rangeTo]: [string, string]) => {
    const map: ColumnMap = guessColumns((rows[0] ?? []).map((c) => String(c ?? '')));
    const missing = COLUMNS.filter((c) => c.required && map[c.key] < 0).map((c) => c.label);
    if (missing.length) {
      setResults(null);
      setError(`Could not find the ${missing.join(', ')} column${missing.length > 1 ? 's' : ''} in the first row of the file. Name the columns Flat, Customer Name, Amount and Date (any order), or start from the sample file.`);
      return;
    }
    setComparing(true); setError(''); setResults(null);
    try {
      const system: PaymentListRow[] = [];
      for (let page = 1; page <= 200; page++) {
        const res = await fetchPaymentList(page, 500, { date_from: rangeFrom, date_to: rangeTo });
        system.push(...res.rows);
        if (res.rows.length < 500 || system.length >= res.total) break;
      }
      const all = toFileRows(rows.slice(1), map);
      const inRange = all.filter((r) => !r.date || (r.date >= rangeFrom && r.date <= rangeTo));
      setOutside(all.length - inRange.length);
      setResults(reconcile(inRange, system.map(toSystem)));
      setShow('issues');
    } catch {
      setError('Could not load the DGCRM payments. Please try again.');
    } finally {
      setComparing(false);
    }
  };

  const counts = useMemo(() => {
    const c = {} as Record<ResultKind, number>;
    for (const k of KIND_ORDER) c[k] = 0;
    for (const r of results ?? []) c[r.kind]++;
    return c;
  }, [results]);
  const issues = results ? results.length - counts.matched : 0;
  const visible = (results ?? [])
    .filter((r) => (show === 'issues' ? r.kind !== 'matched' : r.kind === show))
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));

  const download = () => {
    if (!results) return;
    const blob = new Blob(['﻿' + csvOf(results)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `reconciliation_${from}_to_${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const downloadSample = () => {
    const sample = 'Date,Flat,Customer Name,Amount,UTR / Cheque No\r\n05/12/2026,308,Test Kumar,15000,HDFC0001234\r\n';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + sample], { type: 'text/csv;charset=utf-8' }));
    a.download = 'reconciliation_sample.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const label: React.CSSProperties = { fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4, color: t.textSecondary, marginBottom: 4, display: 'block' };
  const input: React.CSSProperties = { width: '100%', background: t.inputBg, border: `1px solid ${t.inputBorder}`, color: t.inputText, borderRadius: 10, padding: '8px 10px', fontSize: 12, outline: 'none' };
  const th: React.CSSProperties = { padding: '8px 10px', fontSize: 11, fontWeight: 800, color: '#fff', textAlign: 'left', whiteSpace: 'nowrap', background: 'var(--brand-ink, #0f766e)' };
  const td: React.CSSProperties = { padding: '8px 10px', fontSize: 11.5, color: t.textPrimary, borderTop: `1px solid ${t.divider}`, verticalAlign: 'top' };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Reconcile payments" className="rounded-2xl w-full"
        style={{ maxWidth: 1180, maxHeight: '92vh', display: 'flex', flexDirection: 'column', background: t.pageBg, border: `1px solid ${t.surfaceBorder}` }}
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: `1px solid ${t.divider}`, background: t.surfaceBg, borderRadius: '16px 16px 0 0' }}>
          <div className="flex items-center gap-2.5">
            <span className="flex items-center justify-center rounded-lg" style={{ width: 32, height: 32, background: 'var(--brand-gradient)', color: '#fff' }}><MdCompareArrows size={18} /></span>
            <div>
              <div style={{ fontSize: 14, fontWeight: 800, color: t.textPrimary }}>Reconcile payments</div>
              <div style={{ fontSize: 11.5, color: t.textSecondary }}>Match a CSV/Excel list with DGCRM by Flat + Customer Name, then Amount + Date. Nothing in DGCRM is changed.</div>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', cursor: 'pointer', color: t.textSecondary, display: 'flex' }}><MdClose size={20} /></button>
        </div>

        <div style={{ padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label style={label} htmlFor="rec-months">Period to check</label>
              <select id="rec-months" value={period} onChange={(e) => changeRange(e.target.value, customFrom, customTo)} style={input}>
                {MONTH_OPTIONS.map((m) => <option key={m} value={String(m)}>{m === 1 ? 'This month' : `Last ${m} months`}</option>)}
                <option value="custom">Custom dates</option>
              </select>
              {/* Client review — any From / To range (Received Date), not only whole months. */}
              {period === 'custom' && (
                <div className="grid grid-cols-2 gap-2" style={{ marginTop: 6 }}>
                  <div>
                    <label style={{ ...label, fontSize: 10 }} htmlFor="rec-from">From</label>
                    <DateInput t={t} id="rec-from" value={customFrom} max={customTo || serverTodayYmd()} onChange={(v) => changeRange('custom', v, customTo)} style={input} />
                  </div>
                  <div>
                    <label style={{ ...label, fontSize: 10 }} htmlFor="rec-to">To</label>
                    <DateInput t={t} id="rec-to" value={customTo} min={customFrom || undefined} max={serverTodayYmd()} onChange={(v) => changeRange('custom', customFrom, v)} style={input} />
                  </div>
                </div>
              )}
              <div style={{ fontSize: 11, color: t.textSecondary, marginTop: 3 }}>{range ? `${dmy(from)} to ${dmy(to)} (Received Date)` : 'Choose From and To (Received Date)'}</div>
            </div>
            <div className="sm:col-span-2">
              <label style={label} htmlFor="rec-file">CSV or Excel file</label>
              <label htmlFor="rec-file" className="flex items-center gap-2" style={{ ...input, cursor: 'pointer' }}>
                <MdUploadFile size={16} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{reading ? 'Reading…' : comparing ? 'Comparing…' : fileName || 'Choose a .csv or .xlsx file'}</span>
              </label>
              <input id="rec-file" type="file" accept=".csv,.xlsx" style={{ display: 'none' }} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
              <div style={{ fontSize: 11, color: t.textSecondary, marginTop: 3 }}>
                Needs columns Flat, Customer Name, Amount and Date (UTR / Cheque optional).{' '}
                <button type="button" onClick={downloadSample} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--brand-ink)', fontWeight: 700, fontSize: 11, cursor: 'pointer', textDecoration: 'underline' }}>Download sample</button>
              </div>
            </div>
          </div>

          {error && <div role="alert" style={{ fontSize: 12, color: '#b91c1c', fontWeight: 600 }}>{error}</div>}

          {results && (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span style={{ fontSize: 13, fontWeight: 800, color: issues ? '#b91c1c' : '#15803d' }}>
                  {issues ? `${issues} to check` : 'Everything matches'}
                </span>
                <button type="button" aria-pressed={show === 'issues'} onClick={() => setShow('issues')}
                  style={{ fontSize: 11.5, fontWeight: 700, padding: '3px 10px', borderRadius: 999, cursor: 'pointer', border: `1px solid ${t.inputBorder}`, background: show === 'issues' ? t.insetBg : 'transparent', color: t.textPrimary }}>
                  All issues
                </button>
                {KIND_ORDER.filter((k) => counts[k] > 0).map((k) => (
                  <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)}
                    style={{ fontSize: 11.5, fontWeight: 700, padding: '3px 10px', borderRadius: 999, cursor: 'pointer', border: `1px solid ${KIND_COLOR[k]}`, background: show === k ? KIND_COLOR[k] : 'transparent', color: show === k ? '#fff' : KIND_COLOR[k] }}>
                    {RESULT_LABEL[k]} · {counts[k]}
                  </button>
                ))}
                <button type="button" onClick={download} className="flex items-center gap-1" style={{ marginLeft: 'auto', fontSize: 11.5, fontWeight: 700, padding: '4px 10px', borderRadius: 8, cursor: 'pointer', border: `1px solid ${t.inputBorder}`, background: t.surfaceBg, color: t.textPrimary }}>
                  <MdDownload size={14} /> Download result
                </button>
              </div>
              {outside > 0 && <div style={{ fontSize: 11.5, color: t.textSecondary }}>{outside} file row{outside > 1 ? 's are' : ' is'} outside {dmy(from)} – {dmy(to)} and {outside > 1 ? 'were' : 'was'} not checked.</div>}
              <div style={{ overflowX: 'auto', border: `1px solid ${t.divider}`, borderRadius: 12 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' }}>
                  <thead>
                    <tr>
                      <th style={th}>Status</th>
                      <th style={th}>File (row · date · flat · name)</th>
                      <th style={{ ...th, textAlign: 'right' }}>File amount</th>
                      <th style={th}>DGCRM (receipt · customer · flat · date)</th>
                      <th style={{ ...th, textAlign: 'right' }}>DGCRM amount</th>
                      <th style={th}>What differs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.length === 0 ? (
                      <tr><td colSpan={6} style={{ ...td, textAlign: 'center', color: t.textSecondary }}>Nothing here.</td></tr>
                    ) : visible.map((r, i) => (
                      <tr key={i}>
                        <td style={td}>
                          <span style={{ display: 'inline-block', fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 999, color: '#fff', background: KIND_COLOR[r.kind], whiteSpace: 'nowrap' }}>{RESULT_LABEL[r.kind]}</span>
                        </td>
                        <td style={td}>
                          {r.file ? (<>
                            <div style={{ fontWeight: 700 }}>{r.file.name || '—'}</div>
                            <div style={{ color: t.textSecondary, fontSize: 11 }}>Row {r.file.line} · {dmy(r.file.date)} · Flat {r.file.flat || '—'}{r.file.reference ? ` · ${r.file.reference}` : ''}</div>
                          </>) : <span style={{ color: t.textSecondary }}>—</span>}
                        </td>
                        <td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{r.file ? rupee(r.file.amount) : '—'}</td>
                        <td style={td}>
                          {r.system ? (<>
                            <div style={{ fontWeight: 700 }}>{r.system.customer_name}{r.system.customer_code ? ` · ${r.system.customer_code}` : ''}</div>
                            <div style={{ color: t.textSecondary, fontSize: 11 }}>{r.system.receipt || 'No receipt yet'} · {r.system.building ? `${r.system.building} · ` : ''}Flat {r.system.flat || '—'} · {dmy(r.system.date)}</div>
                          </>) : <span style={{ color: t.textSecondary }}>—</span>}
                        </td>
                        <td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{r.system ? rupee(r.system.amount) : '—'}</td>
                        <td style={{ ...td, color: t.textSecondary }}>{r.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default ReconcileModal;
