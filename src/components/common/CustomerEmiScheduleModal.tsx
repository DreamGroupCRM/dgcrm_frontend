// V_31.0 — one booking's EMI Schedule (every installment with its date,
// amount and paid / due / upcoming status), opened from Payment Due's
// Follow Up actions so whoever is following up sees the whole plan without
// leaving the page. Same rows as the customer's Scheme page (GET
// /payments/customer/:id/due-grid); ₹0 rows are not shown.
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { MdClose, MdCalendarMonth } from 'react-icons/md';
import { AppTheme } from '../../styles/theme';
import { fetchCustomerDueGrid, DueGridRow } from '../../services/paymentService';
import { combineGridRows } from '../../utils/scheduleCombine';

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
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchCustomerDueGrid(customer.id)
      .then((g) => { if (!cancelled) setRows(g.rows); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [customer.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // V_31.0 — a same-date EMI + Booster (Before Possession) is one row.
  const shown = useMemo(() => combineGridRows(rows ?? []).filter((r) => r.amount !== 0), [rows]);
  const totals = useMemo(() => shown.reduce((acc, r) => {
    acc.total += r.amount; acc.due += r.status === 'due' ? r.due_amount : 0; acc.left += r.due_amount;
    return acc;
  }, { total: 0, due: 0, left: 0 }), [shown]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`EMI Schedule — ${customer.name}`} className="rounded-2xl w-full"
        style={{ maxWidth: 720, maxHeight: '86vh', display: 'flex', flexDirection: 'column', background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}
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
              <table style={{ width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' }}>
                <thead>
                  <tr className="master-table-header-gradient" style={{ background: t.tableHeaderBg }}>
                    {['#', 'Due Date', 'Installment', 'Amount', 'Still to pay', 'Status'].map((h) => (
                      <th key={h} style={{ padding: '7px 10px', fontSize: 11, fontWeight: 700, textAlign: h === 'Amount' || h === 'Still to pay' ? 'right' : 'left' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r, i) => (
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
                </tbody>
              </table>
            )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default CustomerEmiScheduleModal;
