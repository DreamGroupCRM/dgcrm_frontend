// ==========================================
// DREAM GROUP CRM - PAYMENT HISTORY TABLE (shared)
// ==========================================
// One customer's payments, laid out exactly like the office's Payment
// Received table (minus the customer/building columns, which are the same on
// every row here): Actions, Status (Approved / UnApproved in colour),
// Receipt No., Payment Type, Payment Method, Amount, Payment Date, Received
// Date, Company, Received By. Used by Customer Details' Payment History
// popup and by the customer portal's Payment History page, so both always
// look the same. Each caller supplies its own Actions (what an office user
// may do differs from what a customer may do).
import React from 'react';
import { MdDeleteOutline, MdCheckCircle, MdHourglassEmpty } from 'react-icons/md';
import { AppTheme } from '../../styles/theme';
import { paymentForLabel } from '../../services/paymentService';
import { formatDate } from '../../utils';
import { BackdatedDot } from './BackdatedDot';
import type { CustomerPaymentRecord } from '../../types';

export interface PaymentHistoryRow {
  id: string | number;
  receipt_number?: string | null;
  payment_type: string;
  payment_tag?: string | null;
  is_after_possession_emi?: boolean;
  mode?: string | null;
  cheque_number?: string | null;
  amount: number;
  inst_date?: string | null;
  payment_date?: string | null;
  created_at?: string | null;
  company?: string | null;
  received_by?: string | null;
  is_approved: boolean;
  delete_requested?: boolean;
  /** V_31.0 — set on each part of a Multiple Payment (one receipt). */
  payment_group?: string | null;
}

// V_25.0 — the one mapping from a customer's payment record to a history
// row, shared by every page that shows payment history.
export const toPaymentHistoryRow = (p: CustomerPaymentRecord): PaymentHistoryRow => ({
  id: p.id, receipt_number: p.receipt_number, payment_type: p.payment_type, payment_tag: p.payment_tag,
  is_after_possession_emi: p.is_after_possession_emi, mode: p.mode, cheque_number: p.cheque_number, amount: p.amount, inst_date: p.inst_date,
  payment_date: p.paid_on, created_at: p.created_at, company: p.company, received_by: p.received_by, is_approved: p.is_approved,
  delete_requested: p.delete_requested, payment_group: p.payment_group ?? null,
});

/**
 * V_29.0 — there is a receipt only for an approved payment that was given
 * a receipt number. An old payment (Received Date before the Admin's
 * "Receipts start from" date) is approved without one.
 */
export const hasReceipt = (row: { is_approved: boolean; receipt_number?: string | null }): boolean =>
  row.is_approved && Boolean(row.receipt_number);
/** V_29.0 (18 Nov) — shown for an approved payment that has no system receipt (old records). */
export const OLD_PAYMENT_NO_RECEIPT = 'Receipt not available for this payment. Please contact the office.';

export const noReceiptReason = (row: { is_approved: boolean }): string =>
  row.is_approved ? OLD_PAYMENT_NO_RECEIPT : 'available after admin approval';

// V_26.0 — a delete request is waiting for Admin. The payment still counts
// as paid until the Admin approves the delete.
export const DeleteRequestedTag: React.FC = () => (
  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold"
    title="A delete request is waiting for Admin approval. It still counts as paid until approved."
    style={{ background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5', fontSize: 10, whiteSpace: 'nowrap', marginTop: 3 }}>
    <MdDeleteOutline size={11} /> Delete requested
  </span>
);

// V_31.0 — no separate Cheque No. column: a cheque's number is shown with
// its Payment Method ("Cheque · 543438").
const HEADERS = ['Actions', 'Status', 'Receipt No.', 'Payment Type', 'Payment Method', 'Amount', 'Payment Date', 'Received Date', 'Company', 'Received By'];

/**
 * V_31.0 — the parts of one Multiple Payment (same payment_group, one
 * receipt) are listed as ONE row, as on Payment Received; any other payment
 * is its own row. Order is kept (a group sits where its first part was).
 */
const groupRows = (rows: PaymentHistoryRow[]): { head: PaymentHistoryRow; parts: PaymentHistoryRow[] }[] => {
  const out: { head: PaymentHistoryRow; parts: PaymentHistoryRow[] }[] = [];
  const byGroup = new Map<string, { head: PaymentHistoryRow; parts: PaymentHistoryRow[] }>();
  for (const r of rows) {
    if (r.payment_group) {
      const g = byGroup.get(r.payment_group);
      if (g) { g.parts.push(r); continue; }
      const ng = { head: r, parts: [r] };
      byGroup.set(r.payment_group, ng);
      out.push(ng);
    } else {
      out.push({ head: r, parts: [r] });
    }
  }
  return out;
};

const typeLabel = (r: PaymentHistoryRow): string => {
  if (r.payment_tag === 'Extra Pay') return 'Extra Pay';
  if (r.payment_type === 'EMIAmount') return r.is_after_possession_emi ? 'EMI After' : 'EMI Before';
  return paymentForLabel(r.payment_type as Parameters<typeof paymentForLabel>[0]);
};

// Client review — "EMI Before - 1", "EMI Before - 2", "Booster After - 1"…:
// which installment of its kind a payment is for, by the installment
// (Payment) date. Part payments of the same installment share the number.
const NUMBERED = new Set(['EMI Before', 'EMI After', 'Booster Before', 'Booster After']);
const installmentNumbers = (rows: PaymentHistoryRow[]): Map<string | number, number> => {
  const dates = new Map<string, Set<string>>();
  for (const r of rows) {
    const k = typeLabel(r);
    if (!NUMBERED.has(k) || !r.inst_date) continue;
    if (!dates.has(k)) dates.set(k, new Set());
    dates.get(k)!.add(r.inst_date.slice(0, 10));
  }
  const rank = new Map<string, Map<string, number>>();
  for (const [k, set] of dates) rank.set(k, new Map([...set].sort().map((d, i) => [d, i + 1])));
  const out = new Map<string | number, number>();
  for (const r of rows) {
    const n = r.inst_date ? rank.get(typeLabel(r))?.get(r.inst_date.slice(0, 10)) : undefined;
    if (n) out.set(r.id, n);
  }
  return out;
};

const PaymentHistoryTable: React.FC<{
  t: AppTheme;
  isDark?: boolean;
  rows: PaymentHistoryRow[];
  renderActions: (row: PaymentHistoryRow) => React.ReactNode;
  emptyText?: string;
}> = ({ t, isDark, rows, renderActions, emptyText = 'No payment history found.' }) => {
  const td: React.CSSProperties = { padding: '9px 12px', fontSize: 11.5, color: t.textPrimary, whiteSpace: 'nowrap' };
  const numbers = installmentNumbers(rows);
  return (
    <div style={{ overflowX: 'auto', border: `1px solid ${t.surfaceBorder}`, borderRadius: 10 }}>
      <table className="master-table" style={{ width: '100%', borderCollapse: 'collapse', minWidth: 980 }}>
        <thead>
          <tr className="master-table-header-gradient">
            {HEADERS.map((h) => (
              <th key={h} style={{ padding: '9px 12px', textAlign: 'left', fontSize: 10.5, fontWeight: 700, color: '#fff', whiteSpace: 'nowrap' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={HEADERS.length} style={{ padding: 18, textAlign: 'center', color: t.textSecondary, fontSize: 12 }}>{emptyText}</td></tr>
          ) : groupRows(rows).map(({ head: r, parts }) => {
            const multi = parts.length > 1;
            const total = parts.reduce((s, p) => s + (p.amount || 0), 0);
            const instDates = parts.filter((p) => p.payment_tag !== 'Extra Pay' && p.inst_date).map((p) => p.inst_date as string).sort();
            return (
            <tr key={r.id} className="master-table-row-hover" style={{ borderTop: `1px solid ${t.divider}` }}>
              <td style={{ padding: '8px 12px' }}>{renderActions(r)}</td>
              <td style={{ padding: '8px 12px' }}>
                {r.is_approved ? (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md font-semibold" style={{ background: '#15803d', color: '#fff', fontSize: 10.5, whiteSpace: 'nowrap' }}>
                    <MdCheckCircle size={12} /> Approved
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md font-semibold" style={{ background: '#b45309', color: '#fff', fontSize: 10.5, whiteSpace: 'nowrap' }}>
                    <MdHourglassEmpty size={12} /> UnApproved
                  </span>
                )}
                {r.delete_requested && <div><DeleteRequestedTag /></div>}
              </td>
              <td style={{ ...td, fontWeight: 600 }}>{r.receipt_number || '—'}</td>
              <td style={{ padding: '8px 12px' }}>
                <div className="flex flex-col gap-1">
                  {parts.map((p) => (
                    <span key={p.id} className="inline-flex items-center gap-1.5" style={{ whiteSpace: 'nowrap' }}>
                      <span className="inline-flex items-center px-2 py-1 rounded-md font-semibold" style={{ background: '#2563eb', color: '#fff', fontSize: 10.5 }}>
                        {typeLabel(p)}{numbers.has(p.id) ? ` - ${numbers.get(p.id)}` : ''}
                      </span>
                      {multi && <span style={{ fontSize: 11, fontWeight: 700, color: t.textPrimary }}>₹{(p.amount || 0).toLocaleString('en-IN')}</span>}
                    </span>
                  ))}
                </div>
              </td>
              <td style={{ padding: '8px 12px' }}>
                <span className="inline-flex items-center px-2 py-1 rounded-md font-semibold" style={{ background: isDark ? 'rgba(0,0,255,0.18)' : '#efebe9', color: 'var(--brand-ink)', fontSize: 10.5, whiteSpace: 'nowrap' }}>
                  {r.mode || '—'}{r.mode === 'Cheque' && r.cheque_number ? ` · ${r.cheque_number}` : ''}
                </span>
              </td>
              <td style={{ ...td, fontSize: 12.5, fontWeight: 700 }}>₹{total.toLocaleString('en-IN')}</td>
              {/* Extra Pay is its own payment, separate from EMIs, so it
                  settles no installment — no Payment Date. */}
              <td style={{ ...td, color: t.textSecondary }}>
                {instDates.length === 0 ? '—' : formatDate(instDates[0])}
                {instDates.length > 1 && <span style={{ color: '#1d4ed8', fontWeight: 700 }} title={instDates.map((d) => formatDate(d)).join(', ')}> +{instDates.length - 1}</span>}
              </td>
              <td style={{ ...td, color: t.textSecondary }}>
                <div className="flex items-center gap-1.5">
                  {formatDate(r.payment_date || r.created_at || '')}
                  <BackdatedDot paymentDate={r.payment_date ?? null} createdAt={r.created_at ?? undefined} />
                </div>
              </td>
              <td style={td}>{r.company || '—'}</td>
              <td style={td}>{r.received_by || '—'}</td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export default PaymentHistoryTable;
