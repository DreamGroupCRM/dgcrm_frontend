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
import { MdCheck, MdClose, MdDeleteOutline } from 'react-icons/md';
import { AppTheme } from '../../styles/theme';
import { paymentForLabel } from '../../services/paymentService';
import { formatDate } from '../../utils';
import { BackdatedDot } from './BackdatedDot';
import { PartsBadgeGrid, OrdinalLabel, ordinalLabelText, ordinalSuffix } from './MultiPaymentParts';
import { HoverTip } from './HoverTip';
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
  /** Client review — which installment of its kind, from the schedule (server). */
  installment_no?: number | null;
  /** Client review — every EMI number an EMI payment cleared. */
  installment_nos?: number[];
  /** Client review — every EMI date an EMI payment cleared. */
  installment_dates?: string[];
  /** Client review — how much of the payment went to each of those EMIs. */
  installment_amounts?: number[];
  /** Client review — the account credited, masked ("HDFC - XXXX1234"). */
  account_label?: string | null;
}

// V_25.0 — the one mapping from a customer's payment record to a history
// row, shared by every page that shows payment history.
export const toPaymentHistoryRow = (p: CustomerPaymentRecord): PaymentHistoryRow => ({
  id: p.id, receipt_number: p.receipt_number, payment_type: p.payment_type, payment_tag: p.payment_tag,
  is_after_possession_emi: p.is_after_possession_emi, mode: p.mode, cheque_number: p.cheque_number, amount: p.amount, inst_date: p.inst_date,
  payment_date: p.paid_on, created_at: p.created_at, company: p.company, received_by: p.received_by, is_approved: p.is_approved,
  delete_requested: p.delete_requested, payment_group: p.payment_group ?? null,
  installment_no: p.installment_no ?? null, installment_nos: p.installment_nos ?? [], installment_dates: p.installment_dates ?? [], installment_amounts: p.installment_amounts ?? [], account_label: p.account_label ?? null,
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
// Client review — "Received By" replaced by the account the money went to.
const HEADERS = ['Actions', 'Status', 'Receipt No.', 'Payment Type', 'Payment Method', 'Amount', 'Payment Date', 'Received Date', 'Company', 'Account'];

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

// Client review — "EMI Before-3", "Booster After-1": the installment number
// comes from the customer's schedule on the server (installment_no).
const NUMBERED = new Set(['EMI Before', 'EMI After', 'Booster Before', 'Booster After']);
// Client review — "2nd EMI Before" (suffix raised in the badge), the number from the schedule.
const nosOf = (p: PaymentHistoryRow): number[] => (!NUMBERED.has(typeLabel(p)) ? [] : p.installment_nos?.length ? p.installment_nos : p.installment_no ? [p.installment_no] : []);
const partName = (p: PaymentHistoryRow): string => ordinalLabelText(typeLabel(p), nosOf(p));
const PartNode: React.FC<{ p: PaymentHistoryRow }> = ({ p }) => <OrdinalLabel label={typeLabel(p)} nos={nosOf(p)} />;

/**
 * Client review — one line per amount: a Multiple Payment gives one per
 * part, and an EMI payment that cleared several EMIs gives one per EMI with
 * the amount that went to it ("1st EMI Before - ₹5,000", "2nd EMI Before -
 * ₹15,000"), oldest EMI first, each with its own EMI date.
 */
type Line = { key: string; name: string; node: React.ReactNode; amount: number; date: string | null };
const linesOf = (p: PaymentHistoryRow): Line[] => {
  const dates = p.installment_dates ?? [];
  const amounts = p.installment_amounts ?? [];
  const isEmi = p.payment_type === 'EMIAmount' && p.payment_tag !== 'Extra Pay';
  if (isEmi && dates.length > 1 && amounts.length === dates.length) {
    const nos = p.installment_nos?.length === dates.length ? p.installment_nos : [];
    return dates.map((d, k) => ({ d, a: amounts[k], n: nos[k] }))
      .sort((x, y) => x.d.localeCompare(y.d))
      .map(({ d, a, n }) => ({
        key: `${p.id}-${d}`, name: ordinalLabelText(typeLabel(p), n ? [n] : []),
        node: <OrdinalLabel label={typeLabel(p)} nos={n ? [n] : []} />, amount: a, date: d,
      }));
  }
  return [{ key: String(p.id), name: partName(p), node: <PartNode p={p} />, amount: p.amount, date: p.payment_tag !== 'Extra Pay' ? p.inst_date ?? null : null }];
};

const PaymentHistoryTable: React.FC<{
  t: AppTheme;
  isDark?: boolean;
  rows: PaymentHistoryRow[];
  renderActions: (row: PaymentHistoryRow) => React.ReactNode;
  emptyText?: string;
}> = ({ t, isDark, rows, renderActions, emptyText = 'No payment history found.' }) => {
  // Client review — fits the popup (no horizontal scroll bar): tighter cells, long texts wrap.
  const td: React.CSSProperties = { padding: '8px 8px', fontSize: 11.5, color: t.textPrimary, whiteSpace: 'nowrap' };
  const wrap: React.CSSProperties = { ...td, whiteSpace: 'normal', overflowWrap: 'anywhere' };
  return (
    <div style={{ overflowX: 'auto', border: `1px solid ${t.surfaceBorder}`, borderRadius: 10 }}>
      <table className="master-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr className="master-table-header-gradient">
            {HEADERS.map((h) => (
              <th key={h} style={{ padding: '9px 8px', textAlign: h === 'Status' ? 'center' : 'left', fontSize: 10.5, fontWeight: 700, color: '#fff', whiteSpace: 'nowrap' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={HEADERS.length} style={{ padding: 18, textAlign: 'center', color: t.textSecondary, fontSize: 12 }}>{emptyText}</td></tr>
          ) : groupRows(rows).map(({ head: r, parts }) => {
            const lines = parts.flatMap(linesOf);
            const multi = lines.length > 1;
            const total = parts.reduce((s, p) => s + (p.amount || 0), 0);
            const instDates = parts.filter((p) => p.payment_tag !== 'Extra Pay' && p.inst_date).map((p) => p.inst_date as string).sort();
            return (
            <tr key={r.id} className="master-table-row-hover" style={{ borderTop: `1px solid ${t.divider}` }}>
              <td style={{ padding: '8px 8px' }}>{renderActions(r)}</td>
              <td style={{ padding: '8px 8px', textAlign: 'center' }}>
                {/* Client review — same as Payment Received: green tick = Approved, red X = UnApproved, centred. */}
                <span role="img" title={r.is_approved ? 'Approved' : 'UnApproved'} aria-label={r.is_approved ? 'Approved' : 'UnApproved'}
                  style={{ display: 'inline-flex', justifyContent: 'center' }}>
                  {r.is_approved ? <MdCheck size={20} color="#16a34a" aria-hidden="true" /> : <MdClose size={20} color="#dc2626" aria-hidden="true" />}
                </span>
                {r.delete_requested && <div><DeleteRequestedTag /></div>}
              </td>
              <td style={{ ...td, fontWeight: 600 }}>{r.receipt_number || '—'}</td>
              <td style={{ padding: '8px 8px' }}>
                {multi ? (
                  // Client review — one thin badge per payment ("Booking Amount - ₹2,00,000"), two per line.
                  <PartsBadgeGrid columns={1} parts={lines.map((l) => ({ label: l.name, node: l.node, amount: l.amount }))} />
                ) : (
                  <span className="inline-flex items-center px-2 py-1 rounded-md font-semibold" style={{ background: '#2563eb', color: '#fff', fontSize: 10.5, whiteSpace: 'nowrap' }}>
                    <PartNode p={r} />
                  </span>
                )}
              </td>
              <td style={{ padding: '8px 8px' }}>
                <span className="inline-flex items-center px-2 py-1 rounded-md font-semibold" style={{ background: isDark ? 'rgba(0,0,255,0.18)' : '#efebe9', color: 'var(--brand-ink)', fontSize: 10.5, whiteSpace: 'nowrap' }}>
                  {r.mode || '—'}{r.mode === 'Cheque' && r.cheque_number ? ` · ${r.cheque_number}` : ''}
                </span>
              </td>
              <td style={{ ...td, fontSize: 12.5, fontWeight: 700 }}>₹{total.toLocaleString('en-IN')}</td>
              {/* Extra Pay is its own payment, separate from EMIs, so it
                  settles no installment — no Payment Date. */}
              <td style={{ ...td, color: t.textSecondary }}>
                {multi ? (
                  // Client review — every payment's own date, one under the other (no "+2").
                  <div className="flex flex-col" style={{ gap: 2 }}>
                    {lines.map((l) => (
                      <span key={l.key} title={l.name} style={{ lineHeight: '18px' }}>{l.date ? formatDate(l.date) : '—'}</span>
                    ))}
                  </div>
                ) : instDates.length === 0 ? '—' : (
                  <span className="inline-flex items-center gap-1">
                    {formatDate(instDates[0])}
                    {/* Client review — several EMIs in one payment: "+N", hover lists each EMI and its date (as on Payment Received). */}
                    {(r.installment_dates?.length ?? 0) > 1 && (
                      <HoverTip text={r.installment_dates!.map((d, k) => { const n = r.installment_nos?.[k]; return `${n ? `${n}${ordinalSuffix(n)} ` : ''}${typeLabel(r)} - ${formatDate(d)}`; }).join('\n')}>
                        <span tabIndex={0} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 20, height: 20, padding: '0 5px', borderRadius: 999,
                          background: isDark ? 'rgba(59,130,246,0.25)' : '#dbeafe', color: isDark ? '#bfdbfe' : '#1d4ed8', fontSize: 10.5, fontWeight: 800, cursor: 'help' }}>
                          +{r.installment_dates!.length - 1}
                        </span>
                      </HoverTip>
                    )}
                  </span>
                )}
              </td>
              <td style={{ ...td, color: t.textSecondary }}>
                <div className="flex items-center gap-1.5">
                  {formatDate(r.payment_date || r.created_at || '')}
                  <BackdatedDot paymentDate={r.payment_date ?? null} createdAt={r.created_at ?? undefined} />
                </div>
              </td>
              <td style={{ ...wrap, minWidth: 90 }}>{r.company || '—'}</td>
              <td style={{ ...wrap, minWidth: 90, color: r.account_label ? t.textPrimary : t.textSecondary }}>{r.account_label || '—'}</td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export default PaymentHistoryTable;
