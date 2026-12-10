// V_31.0 — one booking's EMI Schedule (every installment with its date,
// amount and paid / due / upcoming status), opened from Payment Due's
// Follow Up actions so whoever is following up sees the whole plan without
// leaving the page. Same rows as the customer's Scheme page (GET
// /payments/customer/:id/due-grid); ₹0 rows are not shown.
// V_31.0 (client review) — laid out like the Scheme page: the scheme summary
// (A) Before / (B) After Possession, then the schedule in the same two
// parts, each with its own total, instead of one long list of installments.
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { MdClose, MdCalendarMonth } from 'react-icons/md';
import { AppTheme } from '../../styles/theme';
import { fetchCustomerDueGrid, DueGridRow } from '../../services/paymentService';
import { combineGridRows } from '../../utils/scheduleCombine';
import { fetchCustomerScheme } from '../../services/customerDetailsService';
import type { CustomerSchemeData } from '../../types';

const rupee = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const dmy = (ymd: string | null) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '—');
const STATUS: Record<DueGridRow['status'], { label: string; bg: string; fg: string }> = {
  paid: { label: 'Paid', bg: '#dcfce7', fg: '#15803d' },
  due: { label: 'Due', bg: '#fee2e2', fg: '#b91c1c' },
  upcoming: { label: 'Upcoming', bg: '#fef3c7', fg: '#a16207' },
};

export const CustomerEmiScheduleModal: React.FC<{
  t: AppTheme;
  customer: { id: number | string; name: string; code?: string | null; unit?: string };
  onClose: () => void;
}> = ({ t, customer, onClose }) => {
  const [rows, setRows] = useState<DueGridRow[] | null>(null);
  const [scheme, setScheme] = useState<CustomerSchemeData | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchCustomerDueGrid(customer.id)
      .then((g) => { if (!cancelled) setRows(g.rows); })
      .catch(() => { if (!cancelled) setError(true); });
    // The scheme gives the Before / After Possession split and summary; if
    // it cannot load, the schedule is still shown as one list.
    fetchCustomerScheme(String(customer.id))
      .then((r) => { if (!cancelled && r.data) setScheme(r.data); })
      .catch(() => { /* schedule alone */ });
    return () => { cancelled = true; };
  }, [customer.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // V_31.0 — a same-date EMI + Booster (Before Possession) is one row.
  const shown = useMemo(() => combineGridRows(rows ?? []).filter((r) => r.amount !== 0), [rows]);
  // Grid rows come in schedule order: the first scheduleA.length rows are
  // Before Possession, the rest After Possession.
  const parts = useMemo(() => {
    if (!rows || !scheme) return null;
    const n = scheme.scheduleA.length;
    const clean = (rs: DueGridRow[]) => combineGridRows(rs).filter((r) => r.amount !== 0);
    return [
      { key: 'A', title: 'A) Before Possession', rows: clean(rows.slice(0, n)), color: '#1d4ed8' },
      { key: 'B', title: 'B) After Possession', rows: clean(rows.slice(n)), color: '#15803d' },
    ].filter((p) => p.rows.length > 0);
  }, [rows, scheme]);
  const totals = useMemo(() => shown.reduce((acc, r) => {
    acc.total += r.amount; acc.due += r.status === 'due' ? r.due_amount : 0; acc.left += r.due_amount;
    return acc;
  }, { total: 0, due: 0, left: 0 }), [shown]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`EMI Schedule — ${customer.name}`} className="rounded-2xl w-full"
        style={{ maxWidth: 820, maxHeight: '88vh', display: 'flex', flexDirection: 'column', background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: `1px solid ${t.divider}` }}>
          <div className="flex items-center gap-2.5">
            <span className="flex items-center justify-center rounded-lg" style={{ width: 32, height: 32, background: 'var(--brand-gradient)', color: '#fff' }}><MdCalendarMonth size={17} /></span>
            <div>
              <div style={{ fontSize: 14, fontWeight: 800, color: t.textPrimary }}>EMI Schedule — {customer.name}{customer.code ? ` (${customer.code})` : ''}</div>
              {customer.unit && <div style={{ fontSize: 11.5, color: t.textSecondary }}>{customer.unit}</div>}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', cursor: 'pointer', color: t.textSecondary, display: 'flex' }}><MdClose size={20} /></button>
        </div>
        {rows && (
          <div className="grid grid-cols-3 gap-2 px-5 pt-3">
            {[['Scheme total', totals.total, t.textPrimary], ['Due now', totals.due, '#b91c1c'], ['Still to pay', totals.left, '#1d4ed8']].map(([label, v, color]) => (
              <div key={label as string} className="rounded-xl px-3 py-2" style={{ background: t.insetBg, border: `1px solid ${t.surfaceBorder}` }}>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: t.textSecondary, textTransform: 'uppercase', letterSpacing: 0.3 }}>{label as string}</div>
                <div style={{ fontSize: 15, fontWeight: 800, color: color as string, fontVariantNumeric: 'tabular-nums' }}>{rupee(v as number)}</div>
              </div>
            ))}
          </div>
        )}
        <div style={{ padding: '12px 20px 18px', overflowY: 'auto' }}>
          {error ? <div style={{ fontSize: 12.5, color: '#dc2626', padding: 16, textAlign: 'center' }}>Could not load the EMI Schedule. Please try again.</div>
            : !rows ? <div style={{ fontSize: 12.5, color: t.textSecondary, padding: 16, textAlign: 'center' }}>Loading EMI Schedule…</div>
            : (
              <>
                {scheme && (
                  <div className="mb-4">
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: t.textPrimary, margin: '2px 0 8px' }}>EMI Scheme</div>
                    <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
                      {[{ title: 'A) Before Possession', rows: scheme.summaryA, total: scheme.totalA, color: '#1d4ed8' },
                        { title: 'B) After Possession', rows: scheme.summaryB, total: scheme.totalB, color: '#15803d' }]
                        .filter((x) => x.rows.some((r) => r.amount !== 0)).map((x) => (
                        <div key={x.title} className="rounded-xl" style={{ border: `1px solid ${t.surfaceBorder}`, overflow: 'hidden' }}>
                          <div style={{ padding: '6px 10px', fontSize: 11.5, fontWeight: 800, color: x.color, background: t.insetBg }}>{x.title}</div>
                          {x.rows.filter((r) => r.amount !== 0).map((r, i) => (
                            <div key={i} className="flex justify-between gap-3" style={{ padding: '5px 10px', fontSize: 11.5, color: t.textPrimary, borderTop: `1px solid ${t.divider}` }}>
                              <span>{r.label}</span><span style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{rupee(r.amount)}</span>
                            </div>
                          ))}
                          <div className="flex justify-between" style={{ padding: '6px 10px', fontSize: 11.5, fontWeight: 800, color: x.color, borderTop: `1px solid ${t.surfaceBorder}`, background: t.insetBg }}>
                            <span>Total</span><span>{rupee(x.total)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div style={{ fontSize: 12.5, fontWeight: 800, color: t.textPrimary, margin: '2px 0 8px' }}>EMI Schedule</div>
                {(parts ?? [{ key: 'all', title: '', rows: shown, color: t.textPrimary }]).map((part) => {
                  const sub = part.rows.reduce((a, r) => ({ total: a.total + r.amount, left: a.left + r.due_amount }), { total: 0, left: 0 });
                  return (
                    <div key={part.key} className="mb-4">
                      {part.title && (
                        <div className="flex items-center justify-between" style={{ margin: '4px 0 6px' }}>
                          <span style={{ fontSize: 12, fontWeight: 800, color: part.color }}>{part.title}</span>
                          <span style={{ fontSize: 11, color: t.textSecondary }}>{part.rows.length} installment(s) · {rupee(sub.total)}</span>
                        </div>
                      )}
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' }}>
                        <thead>
                          <tr className="master-table-header-gradient" style={{ background: t.tableHeaderBg }}>
                            {['#', 'Due Date', 'Installment', 'Amount', 'Still to pay', 'Status'].map((h) => (
                              <th key={h} style={{ padding: '7px 10px', fontSize: 11, fontWeight: 700, textAlign: h === 'Amount' || h === 'Still to pay' ? 'right' : 'left' }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {part.rows.map((r, i) => (
                            <tr key={`${r.sr}-${i}`} style={{ borderTop: `1px solid ${t.divider}` }}>
                              <td style={{ padding: '6px 10px', fontSize: 11.5, color: t.textSecondary }}>{i + 1}</td>
                              <td style={{ padding: '6px 10px', fontSize: 11.5, color: t.textPrimary, whiteSpace: 'nowrap' }}>{dmy(r.date)}</td>
                              <td style={{ padding: '6px 10px', fontSize: 11.5, color: t.textPrimary }}>{r.label}</td>
                              <td style={{ padding: '6px 10px', fontSize: 11.5, color: t.textPrimary, textAlign: 'right' }}>{rupee(r.amount)}</td>
                              <td style={{ padding: '6px 10px', fontSize: 11.5, fontWeight: 700, color: r.due_amount > 0 && r.status === 'due' ? '#b91c1c' : r.due_amount > 0 ? t.textPrimary : t.textSecondary, textAlign: 'right' }}>{r.due_amount > 0 ? rupee(r.due_amount) : '—'}</td>
                              <td style={{ padding: '6px 10px' }}>
                                <span className="rounded-full" style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 8px', background: STATUS[r.status].bg, color: STATUS[r.status].fg }}>
                                  {r.settled_via_extra_pay ? 'Paid (Adv.)' : STATUS[r.status].label}
                                </span>
                              </td>
                            </tr>
                          ))}
                          {part.title && (
                            <tr style={{ borderTop: `1px solid ${t.surfaceBorder}`, background: t.insetBg }}>
                              <td colSpan={3} style={{ padding: '7px 10px', fontSize: 11.5, fontWeight: 800, color: part.color }}>Total {part.title.slice(3)}</td>
                              <td style={{ padding: '7px 10px', fontSize: 11.5, fontWeight: 800, color: part.color, textAlign: 'right' }}>{rupee(sub.total)}</td>
                              <td style={{ padding: '7px 10px', fontSize: 11.5, fontWeight: 800, color: t.textPrimary, textAlign: 'right' }}>{sub.left > 0 ? rupee(sub.left) : '—'}</td>
                              <td />
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  );
                })}
              </>
            )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default CustomerEmiScheduleModal;
