// V_31.0 (client review) — Payment Received → Statement: reconciliation with
// Tally in the office's own sheet. Step 1: choose the month and buildings and
// download the statement (everything filled except RECEIVED DATE and
// RECEIVED). Step 2: fill those two columns from Tally and upload the same
// file; every entry is compared with the payments entered in DGCRM.
// Read-only: nothing in DGCRM is changed.
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { MdClose, MdCompareArrows, MdUploadFile, MdDownload } from 'react-icons/md';
import { AppTheme } from '../../../../styles/theme';
import { fetchCollectionStatement, fetchStatementReceived } from '../../../../services/paymentService';
import { serverTodayYmd } from '../../../../utils/serverTime';
import {
  ResultKind, ResultRow, RESULT_LABEL, StatementBuilding,
  buildResultWorkbook, buildStatementWorkbook, compareStatement, parseStatementWorkbook,
} from './statementSheet';

const KIND_COLOR: Record<ResultKind, string> = {
  matched: '#15803d', amount_differs: '#c2410c', date_differs: '#b45309', not_in_dgcrm: '#b91c1c',
  missing_in_sheet: '#7c3aed', unknown_customer: '#6b7280', note: '#6b7280',
};
const KIND_ORDER: ResultKind[] = ['amount_differs', 'date_differs', 'not_in_dgcrm', 'missing_in_sheet', 'unknown_customer', 'note', 'matched'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthTitle = (ym: string) => (ym ? `${MONTH_NAMES[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}` : '');
const dmy = (ymd: string | null | undefined) => (ymd ? ymd.split('-').reverse().join('/') : '—');
const rupee = (n: number | null | undefined) => (n == null ? '—' : `₹${Number(n).toLocaleString('en-IN')}`);

async function saveWorkbook(wb: { xlsx: { writeBuffer: () => Promise<ArrayBuffer> } }, fileName: string) {
  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const StatementModal: React.FC<{ t: AppTheme; buildings: { id: string | number; building_name: string }[]; onClose: () => void }> = ({ t, buildings, onClose }) => {
  const [month, setMonth] = useState(() => serverTodayYmd().slice(0, 7));
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState<'' | 'download' | 'upload'>('');
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');
  const [checked, setChecked] = useState<{ month: string; buildings: StatementBuilding[]; results: ResultRow[] } | null>(null);
  const [show, setShow] = useState<'issues' | ResultKind>('issues');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const togglePicked = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const allPicked = buildings.length > 0 && picked.length === buildings.length;

  const download = async () => {
    setError('');
    if (!/^\d{4}-\d{2}$/.test(month)) { setError('Choose the month.'); return; }
    if (!picked.length) { setError('Choose at least one building.'); return; }
    setBusy('download');
    try {
      const data = await fetchCollectionStatement(month, picked);
      if (!data.buildings.length) { setError('No customers in the chosen buildings.'); return; }
      const ExcelJS = (await import('exceljs')).default;
      const wb = buildStatementWorkbook(ExcelJS, data.month, data.buildings);
      const names = data.buildings.length === 1 ? data.buildings[0].name.replace(/\s+/g, '_') : `${data.buildings.length}_buildings`;
      await saveWorkbook(wb, `Statement_${names}_${data.month}.xlsx`);
    } catch {
      setError('Could not make the statement. Please try again.');
    } finally {
      setBusy('');
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setError(''); setChecked(null); setFileName(file.name); setBusy('upload');
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const sheet = parseStatementWorkbook(wb);
      // The customers and payments of the statement's own month and buildings.
      const [statement, received] = await Promise.all([
        fetchCollectionStatement(sheet.month, sheet.buildingIds), fetchStatementReceived(sheet.month, sheet.buildingIds),
      ]);
      setChecked({ month: sheet.month, buildings: statement.buildings, results: compareStatement(sheet.entries, received.payments, statement.buildings) });
      setShow('issues');
    } catch (e) {
      setError(e instanceof Error && /statement downloaded from DGCRM/.test(e.message) ? e.message : 'Could not read this file. Upload the statement downloaded here, as an .xlsx file.');
    } finally {
      setBusy('');
    }
  };

  const results = checked?.results ?? null;
  const counts = useMemo(() => {
    const c = {} as Record<ResultKind, number>;
    for (const k of KIND_ORDER) c[k] = 0;
    for (const r of results ?? []) c[r.kind]++;
    return c;
  }, [results]);
  const issues = results ? results.length - counts.matched : 0;
  const totals = useMemo(() => {
    const sheet = (results ?? []).reduce((s, r) => s + (r.kind === 'note' ? 0 : r.sheetTotal), 0);
    const crm = (results ?? []).reduce((s, r) => s + r.crmTotal, 0);
    return { sheet, crm };
  }, [results]);
  const visible = (results ?? [])
    .filter((r) => (show === 'issues' ? r.kind !== 'matched' : r.kind === show))
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.building.localeCompare(b.building) || a.flat.localeCompare(b.flat, 'en', { numeric: true }));

  const downloadResult = async () => {
    if (!checked) return;
    const ExcelJS = (await import('exceljs')).default;
    await saveWorkbook(buildResultWorkbook(ExcelJS, checked.month, checked.results), `Reconciliation_${checked.month}.xlsx`);
  };

  const label: React.CSSProperties = { fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4, color: t.textSecondary, marginBottom: 4, display: 'block' };
  const input: React.CSSProperties = { width: '100%', background: t.inputBg, border: `1px solid ${t.inputBorder}`, color: t.inputText, borderRadius: 10, padding: '8px 10px', fontSize: 12, outline: 'none' };
  const th: React.CSSProperties = { padding: '8px 10px', fontSize: 11, fontWeight: 800, color: '#fff', textAlign: 'left', whiteSpace: 'nowrap', background: 'var(--brand-ink, #0f766e)' };
  const td: React.CSSProperties = { padding: '8px 10px', fontSize: 11.5, color: t.textPrimary, borderTop: `1px solid ${t.divider}`, verticalAlign: 'top' };
  const step: React.CSSProperties = { border: `1px solid ${t.surfaceBorder}`, borderRadius: 12, padding: 14, background: t.surfaceBg };
  const stepTitle = (n: number, text: string) => (
    <div className="flex items-center gap-2" style={{ fontSize: 13, fontWeight: 800, color: t.textPrimary, marginBottom: 10 }}>
      <span className="flex items-center justify-center rounded-full" style={{ width: 22, height: 22, background: 'var(--brand-gradient)', color: '#fff', fontSize: 12 }}>{n}</span>{text}
    </div>
  );

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Collection statement" className="rounded-2xl w-full"
        style={{ maxWidth: 1180, maxHeight: '92vh', display: 'flex', flexDirection: 'column', background: t.pageBg, border: `1px solid ${t.surfaceBorder}` }}
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: `1px solid ${t.divider}`, background: t.surfaceBg, borderRadius: '16px 16px 0 0' }}>
          <div className="flex items-center gap-2.5">
            <span className="flex items-center justify-center rounded-lg" style={{ width: 32, height: 32, background: 'var(--brand-gradient)', color: '#fff' }}><MdCompareArrows size={18} /></span>
            <div>
              <div style={{ fontSize: 14, fontWeight: 800, color: t.textPrimary }}>Collection statement</div>
              <div style={{ fontSize: 11.5, color: t.textSecondary }}>Download the month's statement, fill RECEIVED DATE and RECEIVED from Tally, upload it to check against DGCRM. Nothing in DGCRM is changed.</div>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', cursor: 'pointer', color: t.textSecondary, display: 'flex' }}><MdClose size={20} /></button>
        </div>

        <div style={{ padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div style={step}>
              {stepTitle(1, 'Download the statement')}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label style={label} htmlFor="st-month">Month</label>
                  <input id="st-month" type="month" value={month} max={serverTodayYmd().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} style={input} />
                </div>
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <span style={label}>Buildings</span>
                    <button type="button" onClick={() => setPicked(allPicked ? [] : buildings.map((b) => String(b.id)))}
                      style={{ background: 'none', border: 'none', padding: 0, color: 'var(--brand-ink)', fontWeight: 700, fontSize: 11, cursor: 'pointer' }}>
                      {allPicked ? 'Clear' : 'Select all'}
                    </button>
                  </div>
                  <div role="group" aria-label="Buildings" className="flex flex-wrap gap-1.5" style={{ maxHeight: 92, overflowY: 'auto' }}>
                    {buildings.map((b) => {
                      const on = picked.includes(String(b.id));
                      return (
                        <button key={b.id} type="button" aria-pressed={on} onClick={() => togglePicked(String(b.id))}
                          style={{ fontSize: 11.5, fontWeight: 700, padding: '4px 10px', borderRadius: 999, cursor: 'pointer',
                            border: `1px solid ${on ? 'var(--brand-ink)' : t.inputBorder}`, background: on ? 'var(--brand-ink)' : t.inputBg, color: on ? '#fff' : t.textPrimary }}>
                          {b.building_name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
              <button type="button" onClick={download} disabled={busy !== ''} className="flex items-center gap-1.5"
                style={{ marginTop: 12, fontSize: 12.5, fontWeight: 800, padding: '8px 14px', borderRadius: 10, border: 'none', cursor: busy ? 'wait' : 'pointer', background: 'var(--brand-gradient)', color: '#fff' }}>
                <MdDownload size={16} /> {busy === 'download' ? 'Preparing…' : `Download ${monthTitle(month)} statement`}
              </button>
              <div style={{ fontSize: 11, color: t.textSecondary, marginTop: 6 }}>
                One sheet per building: FLAT NO., NAME, DATE, A/C, MODE and AMOUNT filled; RECEIVED DATE and RECEIVED left for you.
                One row for each payment DGCRM has for the flat that month (an empty row when none). A payment in Tally that is not
                listed: insert a row under the flat with the same FLAT NO.
              </div>
            </div>

            <div style={step}>
              {stepTitle(2, 'Upload the filled statement')}
              <label htmlFor="st-file" className="flex items-center gap-2" style={{ ...input, cursor: 'pointer' }}>
                <MdUploadFile size={16} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{busy === 'upload' ? 'Checking…' : fileName || 'Choose the filled .xlsx statement'}</span>
              </label>
              <input id="st-file" type="file" accept=".xlsx" style={{ display: 'none' }} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
              <div style={{ fontSize: 11, color: t.textSecondary, marginTop: 6 }}>
                The month and buildings are read from the file. Each row is checked against its own DGCRM payment (amount and date); rows you
                added are checked as payments not in DGCRM.
              </div>
            </div>
          </div>

          {error && <div role="alert" style={{ fontSize: 12, color: '#b91c1c', fontWeight: 600 }}>{error}</div>}

          {checked && results && (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span style={{ fontSize: 13, fontWeight: 800, color: issues ? '#b91c1c' : '#15803d' }}>
                  {monthTitle(checked.month)} · {checked.buildings.map((b) => b.name).join(', ')} — {issues ? `${issues} to check` : 'Everything matches'}
                </span>
                <span style={{ fontSize: 11.5, color: t.textSecondary }}>Tally {rupee(totals.sheet)} · DGCRM {rupee(totals.crm)}</span>
                <button type="button" onClick={downloadResult} className="flex items-center gap-1" style={{ marginLeft: 'auto', fontSize: 11.5, fontWeight: 700, padding: '4px 10px', borderRadius: 8, cursor: 'pointer', border: `1px solid ${t.inputBorder}`, background: t.surfaceBg, color: t.textPrimary }}>
                  <MdDownload size={14} /> Download result
                </button>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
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
              </div>
              <div style={{ overflowX: 'auto', border: `1px solid ${t.divider}`, borderRadius: 12 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' }}>
                  <thead>
                    <tr>
                      <th style={th}>Status</th>
                      <th style={th}>Flat · Name</th>
                      <th style={th}>Tally (sheet)</th>
                      <th style={th}>DGCRM</th>
                      <th style={th}>What differs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.length === 0 ? (
                      <tr><td colSpan={5} style={{ ...td, textAlign: 'center', color: t.textSecondary }}>Nothing here.</td></tr>
                    ) : visible.map((r, i) => (
                      <tr key={i}>
                        <td style={td}>
                          <span style={{ display: 'inline-block', fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 999, color: '#fff', background: KIND_COLOR[r.kind], whiteSpace: 'nowrap' }}>{RESULT_LABEL[r.kind]}</span>
                        </td>
                        <td style={td}>
                          <div style={{ fontWeight: 700 }}>{r.flat || '—'} · {r.name || '—'}</div>
                          <div style={{ color: t.textSecondary, fontSize: 11 }}>{r.building}{r.code ? ` · ${r.code}` : ''}</div>
                        </td>
                        <td style={td}>
                          {r.entries.length ? (<>
                            <div style={{ fontWeight: 700 }}>{r.kind === 'note' ? r.entries[0].amountText || '—' : rupee(r.sheetTotal)}</div>
                            <div style={{ color: t.textSecondary, fontSize: 11 }}>
                              {r.entries.map((e) => (e.dates.length ? e.dates.map(dmy).join(', ') : e.dateText || 'No date')).join(' | ')}
                              {' · '}{r.entries[0].sheet} row {r.entries.map((e) => e.line).join(', ')}
                            </div>
                          </>) : <span style={{ color: t.textSecondary }}>—</span>}
                        </td>
                        <td style={td}>
                          {r.payments.length ? (<>
                            <div style={{ fontWeight: 700 }}>{rupee(r.crmTotal)}</div>
                            {r.payments.map((p) => (
                              <div key={p.key} style={{ color: t.textSecondary, fontSize: 11 }}>{dmy(p.date)} · {rupee(p.amount)} · {p.types.join(' + ')} · {p.receipt || 'No receipt yet'}</div>
                            ))}
                          </>) : <span style={{ color: t.textSecondary }}>—</span>}
                        </td>
                        <td style={{ ...td, color: t.textSecondary }}>{r.note || '—'}</td>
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

export default StatementModal;
