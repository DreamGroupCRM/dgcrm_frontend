// V_32.0 (client review) — the uploaded statement beside DGCRM, row by row,
// in a large popup: the due (type, date, amount to be paid), what the sheet
// says was received and what DGCRM has received, every difference in red.
// Read-only.
import React, { useEffect, useMemo, useState } from 'react';
import { MdClose, MdDownload, MdCompareArrows } from 'react-icons/md';
import { AppTheme } from '../../../../styles/theme';
import { DiffField, ResultKind, ResultRow, RESULT_LABEL, StatementBuilding, buildResultWorkbook, dmy, saveWorkbook } from './statementSheet';

const KIND_COLOR: Record<ResultKind, string> = {
  matched: '#15803d', differs: '#dc2626', short: '#c2410c', not_in_dgcrm: '#b91c1c', missing_in_sheet: '#7c3aed',
  removed: '#9d174d', pending: '#64748b', unknown_customer: '#6b7280', note: '#6b7280',
};
const KIND_ORDER: ResultKind[] = ['differs', 'not_in_dgcrm', 'missing_in_sheet', 'short', 'removed', 'unknown_customer', 'note', 'pending', 'matched'];
const ISSUE = (k: ResultKind) => k !== 'matched' && k !== 'pending';
const rupee = (n: number | null | undefined) => (n == null ? '' : `₹${Number(n).toLocaleString('en-IN')}`);
const RED_BG = 'rgba(239, 68, 68, 0.16)';
const RED_INK = '#dc2626';
const AMBER_BG = 'rgba(234, 88, 12, 0.14)';
const AMBER_INK = '#c2410c';

export const StatementCompare: React.FC<{
  t: AppTheme; month: string; monthTitle: string; fileName: string;
  buildings: StatementBuilding[]; results: ResultRow[]; onClose: () => void;
}> = ({ t, month, monthTitle, fileName, buildings, results, onClose }) => {
  const [show, setShow] = useState<'issues' | 'all' | ResultKind>(() => (results.some((r) => ISSUE(r.kind)) ? 'issues' : 'all'));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const counts = useMemo(() => {
    const c = {} as Record<ResultKind, number>;
    for (const k of KIND_ORDER) c[k] = 0;
    for (const r of results) c[r.kind]++;
    return c;
  }, [results]);
  const issues = results.filter((r) => ISSUE(r.kind)).length;
  const totals = useMemo(() => ({
    toPay: results.reduce((s, r) => s + (r.due?.amount ?? 0), 0),
    sheet: results.reduce((s, r) => s + (r.entry?.amount ?? 0), 0),
    crm: results.reduce((s, r) => s + (r.payment?.amount ?? 0), 0),
  }), [results]);
  const visible = results
    .filter((r) => (show === 'all' ? true : show === 'issues' ? ISSUE(r.kind) : r.kind === show))
    .sort((a, b) => a.building.localeCompare(b.building) || a.flat.localeCompare(b.flat, 'en', { numeric: true })
      || (a.entry?.line ?? 1e9) - (b.entry?.line ?? 1e9));

  const downloadResult = async () => {
    const ExcelJS = (await import('exceljs')).default;
    await saveWorkbook(buildResultWorkbook(ExcelJS, month, results), `Reconciliation_${month}.xlsx`);
  };

  const th: React.CSSProperties = { padding: '7px 9px', fontSize: 11, fontWeight: 800, textAlign: 'left', whiteSpace: 'nowrap', position: 'sticky', top: 30, zIndex: 1 };
  const group: React.CSSProperties = { padding: '6px 9px', fontSize: 11.5, fontWeight: 900, letterSpacing: 0.5, textTransform: 'uppercase', textAlign: 'center', position: 'sticky', top: 0, zIndex: 2, height: 30 };
  const td: React.CSSProperties = { padding: '7px 9px', fontSize: 12, color: t.textPrimary, borderTop: `1px solid ${t.divider}`, verticalAlign: 'top', whiteSpace: 'nowrap' };
  const SHEET_BG = 'rgba(245, 158, 11, 0.07)';
  const CRM_BG = 'rgba(14, 116, 144, 0.07)';
  const cell = (r: ResultRow, f: DiffField | DiffField[], value: React.ReactNode, side?: 'sheet' | 'crm', extra?: React.CSSProperties) => {
    const fields = ([] as DiffField[]).concat(f).filter((x) => r.diffs.includes(x));
    const red = fields.some((x) => x !== 'short');
    const amber = !red && fields.length > 0; // only Received ≠ To be paid
    const ink = red ? RED_INK : amber ? AMBER_INK : t.textPrimary;
    return (
      <td style={{ ...td, background: red ? RED_BG : amber ? AMBER_BG : side === 'sheet' ? SHEET_BG : side === 'crm' ? CRM_BG : undefined, color: ink, fontWeight: red || amber ? 800 : 500, ...extra }}>
        {value === '' || value == null ? <span style={{ color: red ? RED_INK : t.textSecondary }}>—</span> : value}
      </td>
    );
  };
  /** A due column: DGCRM's value; the sheet's struck through above it when changed. */
  const dueCell = (r: ResultRow, f: DiffField | DiffField[], crm: string, sheet: string) => cell(r, f, (
    ([] as DiffField[]).concat(f).some((x) => x !== 'short' && r.diffs.includes(x)) && sheet && sheet !== crm ? (
      <div>
        <div style={{ textDecoration: 'line-through', fontSize: 11 }} title="In the uploaded sheet">{sheet}</div>
        <div style={{ color: t.textPrimary, fontWeight: 700 }} title="In DGCRM">{crm || '—'}</div>
      </div>
    ) : crm || sheet
  ));

  const chip = (key: 'issues' | 'all' | ResultKind, text: string, color: string) => (
    <button key={key} type="button" aria-pressed={show === key} onClick={() => setShow(key)}
      style={{ fontSize: 11.5, fontWeight: 800, padding: '4px 11px', borderRadius: 999, cursor: 'pointer', border: `1px solid ${color}`,
        background: show === key ? color : 'transparent', color: show === key ? '#fff' : color, whiteSpace: 'nowrap' }}>
      {text}
    </button>
  );
  const stat = (label: string, value: string, color?: string) => (
    <div style={{ padding: '8px 12px', borderRadius: 10, border: `1px solid ${t.surfaceBorder}`, background: t.surfaceBg, minWidth: 140 }}>
      <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.4, color: t.textSecondary }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 900, color: color ?? t.textPrimary, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
    </div>
  );
  const diffTotal = totals.sheet - totals.crm;

  return (
    <div className="fixed inset-0 flex items-center justify-center" style={{ zIndex: 60, background: 'rgba(0,0,0,0.6)', padding: 'min(2vw, 16px)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Compare statement with DGCRM" onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', maxWidth: 1600, height: '100%', maxHeight: '96vh', display: 'flex', flexDirection: 'column', borderRadius: 16, background: t.pageBg, border: `1px solid ${t.surfaceBorder}`, overflow: 'hidden' }}>
        <div className="flex items-center gap-3 flex-wrap" style={{ padding: '12px 16px', borderBottom: `1px solid ${t.divider}`, background: t.surfaceBg }}>
          <span className="flex items-center justify-center rounded-lg" style={{ width: 34, height: 34, background: 'var(--brand-gradient)', color: '#fff' }}><MdCompareArrows size={19} /></span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 15, fontWeight: 900, color: t.textPrimary }}>Uploaded sheet vs DGCRM — {monthTitle}</div>
            <div style={{ fontSize: 11.5, color: t.textSecondary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {fileName} · {buildings.map((b) => b.name).join(', ')} · differences with DGCRM in <b style={{ color: RED_INK }}>red</b>, Received ≠ To be paid in <b style={{ color: AMBER_INK }}>orange</b>
            </div>
          </div>
          <button type="button" onClick={downloadResult} className="flex items-center gap-1"
            style={{ fontSize: 12, fontWeight: 800, padding: '6px 12px', borderRadius: 9, cursor: 'pointer', border: `1px solid ${t.inputBorder}`, background: t.inputBg, color: t.textPrimary }}>
            <MdDownload size={15} /> Download result
          </button>
          <button type="button" onClick={onClose} aria-label="Close comparison" style={{ background: 'none', border: 'none', cursor: 'pointer', color: t.textSecondary, display: 'flex' }}><MdClose size={22} /></button>
        </div>

        <div className="flex gap-2 flex-wrap" style={{ padding: '10px 16px 0' }}>
          {stat('Result', issues ? `${issues} to check` : 'All match', issues ? RED_INK : '#15803d')}
          {stat('Amount to be paid', rupee(totals.toPay))}
          {stat('Received — sheet', rupee(totals.sheet), diffTotal ? RED_INK : undefined)}
          {stat('Received — DGCRM', rupee(totals.crm), diffTotal ? RED_INK : undefined)}
          {diffTotal !== 0 && stat('Difference', rupee(Math.abs(diffTotal)), RED_INK)}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap" style={{ padding: '10px 16px' }}>
          {chip('issues', `All to check · ${issues}`, RED_INK)}
          {chip('all', `All rows · ${results.length}`, '#334155')}
          {KIND_ORDER.filter((k) => counts[k] > 0).map((k) => chip(k, `${RESULT_LABEL[k]} · ${counts[k]}`, KIND_COLOR[k]))}
        </div>

        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', margin: '0 16px 16px', border: `1px solid ${t.divider}`, borderRadius: 12, background: t.surfaceBg }}>
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontVariantNumeric: 'tabular-nums' }}>
            <thead>
              <tr>
                <th rowSpan={2} style={{ ...group, background: '#334155', color: '#fff', minWidth: 200, verticalAlign: 'bottom', zIndex: 3 }}>Status</th>
                <th colSpan={5} style={{ ...group, background: '#334155', color: '#fff', borderLeft: '3px solid #fff' }}>Due (DGCRM)</th>
                <th colSpan={4} style={{ ...group, background: '#b45309', color: '#fff', borderLeft: '3px solid #fff' }}>Uploaded sheet</th>
                <th colSpan={5} style={{ ...group, background: '#0e7490', color: '#fff', borderLeft: '3px solid #fff' }}>DGCRM — received</th>
              </tr>
              <tr>
                {['Flat No', 'Customer Name (Cust ID)', 'Payment Type', 'Payment Date', 'Amount to be Paid'].map((h, i) => <th key={h} style={{ ...th, background: '#e2e8f0', color: '#0f172a', borderLeft: i === 0 ? '3px solid #fff' : undefined }}>{h}</th>)}
                {['Received Date', 'Amount Received', 'Mode of Payment', 'Received By Employee'].map((h, i) => <th key={`s${h}`} style={{ ...th, background: '#fef3c7', color: '#78350f', borderLeft: i === 0 ? '3px solid #fff' : undefined }}>{h}</th>)}
                {['Received Date', 'Amount Received', 'Mode of Payment', 'Received By Employee', 'Receipt No.'].map((h, i) => <th key={`c${h}`} style={{ ...th, background: '#cffafe', color: '#164e63', borderLeft: i === 0 ? '3px solid #fff' : undefined }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr><td colSpan={15} style={{ ...td, textAlign: 'center', color: t.textSecondary, padding: 24 }}>Nothing here.</td></tr>
              ) : visible.map((r, i) => {
                const e = r.entry; const p = r.payment;
                return (
                  <tr key={i}>
                    <td style={{ ...td, whiteSpace: 'normal', minWidth: 200, maxWidth: 260 }}>
                      <span style={{ display: 'inline-block', fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 999, color: '#fff', background: KIND_COLOR[r.kind], whiteSpace: 'nowrap' }}>{RESULT_LABEL[r.kind]}</span>
                      {r.note && <div style={{ fontSize: 11, color: ISSUE(r.kind) ? RED_INK : t.textSecondary, marginTop: 3 }}>{r.note}</div>}
                    </td>
                    <td style={{ ...td, fontWeight: 800, borderLeft: `3px solid ${t.divider}` }}>{r.flat || '—'}</td>
                    <td style={{ ...td, whiteSpace: 'normal', minWidth: 180 }}>
                      <div style={{ fontWeight: 700 }}>{r.name || '—'}{r.code ? <span style={{ color: t.textSecondary, fontWeight: 600 }}> ({r.code})</span> : null}</div>
                      <div style={{ color: t.textSecondary, fontSize: 11 }}>
                        {r.building}{e ? ` · row ${e.line}` : ''}
                        {r.added && <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 999, background: '#fde68a', color: '#78350f' }}>Added row</span>}
                      </div>
                    </td>
                    {dueCell(r, 'type', r.due?.type ?? '', e?.type ?? '')}
                    {dueCell(r, 'dueDate', dmy(r.due?.date), e ? dmy(e.dueDate) || e.dueDateText : '')}
                    {dueCell(r, ['toPay', 'short'], rupee(r.due?.amount), e ? (e.toPay != null ? rupee(e.toPay) : e.toPayText) : '')}
                    {cell(r, 'date', e ? (e.dates.length ? e.dates.map(dmy).join(', ') : e.dateText) : '', 'sheet', { borderLeft: `3px solid ${t.divider}` })}
                    {cell(r, ['amount', 'short'], e ? (e.amount != null ? rupee(e.amount) : e.amountText) : '', 'sheet')}
                    {cell(r, 'mode', e?.mode ?? '', 'sheet')}
                    {cell(r, 'by', e?.by ?? '', 'sheet')}
                    {cell(r, 'date', dmy(p?.date), 'crm', { borderLeft: `3px solid ${t.divider}` })}
                    {cell(r, 'amount', rupee(p?.amount), 'crm')}
                    {cell(r, 'mode', p?.mode ?? '', 'crm')}
                    {cell(r, 'by', p?.received_by ?? '', 'crm')}
                    <td style={{ ...td, background: CRM_BG }}>{p ? (p.receipt || <span style={{ color: t.textSecondary }}>No receipt yet</span>) : <span style={{ color: t.textSecondary }}>—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default StatementCompare;
