// Payment History & Receipt — every payment recorded against this booking,
// newest first, in the same table the office uses (Actions, Status,
// Receipt No., Payment Type, ... — see components/common/
// PaymentHistoryTable), then the refunds of any cancelled booking with
// their cancelled receipts, in an accordion underneath (these used to be a
// separate "Cancelled Receipts" page).
//
// Every payment is listed regardless of approval: the customer handed the
// money over and needs to see that it was recorded. Only an APPROVED
// payment has a receipt to view or download.
import React, { useEffect, useMemo, useState } from 'react';
import { CircularProgress } from '@mui/material';
import { toast } from '@/utils/toast';
import { MdVisibility, MdDownload } from 'react-icons/md';
import { formatDate } from '../../../utils';
import { useAppearanceTokens } from '../../../styles/appearanceTokens';
import PaymentHistoryTable, { hasReceipt, OLD_PAYMENT_NO_RECEIPT } from '../../../components/common/PaymentHistoryTable';
import {
  fetchMyBookingPayments, fetchMyBookingDueGrid, fetchMyPaymentReceipt, fetchMyCancelledReceipt, PortalPaymentRow,
} from '../../../services/customerPortalService';
import { PaymentReceiptViewModal } from '../../../components/common/PaymentReceiptViewModal';
import { exportPaymentReceiptPdf, exportPaymentHistoryPdf } from '../../Admin/CRM/Customer-Details/paymentPdfExport.lazy';
import { PaymentReceipt, Customer, CustomerPaymentRecord } from '../../../types/index';
import { HistoryCard, HistorySection, customerInfoItems, propertyInfoItems } from '../../../components/common/HistoryPopup';
import RefundHistoryTable from '../../../components/common/RefundHistoryTable';
import { useCustomerPortal } from '../CustomerPortalContext';
import { PageHead, rupee, totalsFromDueGrid, BookingTotals, AwaitingNote } from '../CustomerPortalUi';

const CustomerPaymentHistoryPage: React.FC = () => {
  const { selectedId, selected, cancelled, detail } = useCustomerPortal();
  const isCancelled = !!selected?.is_cancelled;
  const { t, isDark } = useAppearanceTokens();
  const [rows, setRows] = useState<PortalPaymentRow[]>([]);
  const [totals, setTotals] = useState<BookingTotals | null>(null);
  const [loading, setLoading] = useState(selectedId != null);
  const [error, setError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ data: PaymentReceipt; variant: 'payment' | 'cancelled' } | null>(null);

  useEffect(() => {
    if (selectedId == null) { setLoading(false); return; }
    let stale = false;
    (async () => {
      setLoading(true);
      setError(false);
      try {
        // A cancelled booking has no dues left (the office's due grid only
        // covers active bookings): its tiles come from the booking amount
        // and the payments it actually received.
        const [payments, grid] = await Promise.all([
          fetchMyBookingPayments(selectedId),
          isCancelled ? Promise.resolve(null) : fetchMyBookingDueGrid(selectedId),
        ]);
        if (stale) return;
        setRows(payments);
        setTotals(grid
          ? totalsFromDueGrid(grid, selected?.flat_amount)
          // V_26.0 — approved payments only, as everywhere else.
          : { totalCost: Number(selected?.flat_amount || 0), paid: payments.filter((r) => r.is_approved).reduce((n, r) => n + Number(r.amount || 0), 0), pending: 0,
              awaiting: payments.filter((r) => !r.is_approved).reduce((n, r) => n + Number(r.amount || 0), 0) });
      } catch {
        if (!stale) setError(true);
      } finally {
        if (!stale) setLoading(false);
      }
    })();
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, isCancelled]);

  // V_30.0 — Oldest first, latest last, by the actual Received Date
  // (payment_date, else date, else created_at) — matching the backend's
  // own findAllForCustomer order, so every payment type interleaves in
  // true chronological order instead of grouping by when each was entered.
  const sorted = useMemo(
    () => [...rows].sort((a, b) =>
      new Date(a.payment_date ?? a.date ?? a.created_at).getTime() - new Date(b.payment_date ?? b.date ?? b.created_at).getTime()),
    [rows]
  );

  // View and Download both need the receipt endpoint's data — the list row
  // does not carry enough to render a receipt.
  const withReceipt = async (key: string, load: () => Promise<PaymentReceipt>, use: (data: PaymentReceipt) => void | Promise<void>) => {
    setBusyId(key);
    try {
      await use(await load());
    } catch {
      toast.error('We could not open this receipt. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  // V_29.0 (18 Nov) — the customer can download their own payment history,
  // the same PDF the office downloads.
  const [historyBusy, setHistoryBusy] = useState(false);
  const downloadHistory = async () => {
    setHistoryBusy(true);
    try {
      const unitNo = selected?.unit_type === 'shop' ? selected?.shop_no : selected?.flat_no;
      const customer = {
        id: String(selectedId ?? ''), customer_code: selected?.customer_code ?? '',
        customer_name: detail ? [detail.name, detail.middle_name, detail.last_name].filter(Boolean).join(' ') : '',
        address: detail?.address ?? '', email: detail?.email ?? '',
        mobile_number: detail?.mobile_number ? `${detail.mobile_country_code || ''} ${detail.mobile_number}`.trim() : '',
        building_name: selected?.building_name ?? '', wing_name: selected?.unit_type === 'shop' ? '' : (selected?.wing_name ?? ''),
        flat_no: unitNo ?? '', location: detail?.building?.location ?? '',
      } as unknown as Customer;
      const payments: CustomerPaymentRecord[] = sorted.map((r) => ({
        id: String(r.id), paid_on: String(r.payment_date ?? r.date ?? r.created_at ?? ''), inst_date: r.inst_date ?? undefined,
        amount: Number(r.amount || 0), mode: r.mode_of_payment ?? undefined, is_approved: r.is_approved,
        payment_type: r.payment_type, payment_tag: r.payment_tag ?? null, receipt_number: r.receipt_number,
        company: r.company ?? undefined, received_by: r.received_by ?? null, is_after_possession_emi: r.is_after_possession_emi,
      }));
      await exportPaymentHistoryPdf(customer, payments, totals?.totalCost ?? null, isCancelled ? null : (totals?.pending ?? null));
    } catch {
      toast.error('We could not download your payment history. Please try again.');
    } finally {
      setHistoryBusy(false);
    }
  };

  const iconBtn = (color: string, bg: string): React.CSSProperties => ({
    width: 28, height: 28, border: 'none', borderRadius: 8, cursor: 'pointer', color, background: bg,
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  });
  // V_25.0 — a cancelled booking owes nothing more: its third tile is what
  // has been refunded (approved refunds only; pending ones are listed below).
  const refundedApproved = cancelled.reduce((n, b) => n + b.refunds.filter((r) => r.status === 'approved').reduce((s, r) => s + Number(r.refunded_amount || 0), 0), 0);
  const refundPending = cancelled.reduce((n, b) => n + b.refunds.filter((r) => r.status !== 'approved').reduce((s, r) => s + Number(r.refunded_amount || 0), 0), 0);

  if (loading) return <div className="cp-center"><CircularProgress size={28} /></div>;
  if (error) return <div className="cp-empty cp-empty-error">We could not load your payment history. Please try again.</div>;

  // V_25.0 — the same layout as every Payment History: customer left,
  // property right, then Payment Details (+ Refund
  // Details for a cancelled booking), each with its total underneath.
  const name = detail ? [detail.name, detail.middle_name, detail.last_name].filter(Boolean).join(' ') : '';
  const paidTotal = sorted.reduce((n, r) => n + Number(r.amount || 0), 0);
  const booking = cancelled[0];
  const customer = customerInfoItems({
    name: name || '—', code: selected?.customer_code,
    mobile: detail?.mobile_number ? `${detail.mobile_country_code || ''} ${detail.mobile_number}`.trim() : null,
    email: detail?.email, address: detail?.address, joint: detail?.joint_owner_name,
  });
  const property = propertyInfoItems({
    project: detail?.building?.project_name, location: detail?.building?.location, building: selected?.building_name, wing: selected?.unit_type === 'shop' ? null : selected?.wing_name,
    unitType: selected?.unit_type === 'shop' ? 'shop' : 'flat', unitNo: selected?.unit_type === 'shop' ? selected?.shop_no : selected?.flat_no,
    flatAmount: totals?.totalCost, paid: totals?.paid,
    // A cancelled booking owes nothing more — its refund block replaces Pending.
    ...(isCancelled ? {} : { pending: totals?.pending }),
  });

  return (
    <>
      <PageHead title="Payment History & Receipt" />
      {selectedId != null && sorted.length > 0 && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
          <button type="button" onClick={downloadHistory} disabled={historyBusy}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 10, border: 'none', cursor: historyBusy ? 'wait' : 'pointer',
              background: 'var(--brand, #0f766e)', color: '#fff', fontWeight: 700, fontSize: 13, opacity: historyBusy ? 0.7 : 1 }}>
            <MdDownload size={16} /> {historyBusy ? 'Preparing…' : 'Download Payment History'}
          </button>
        </div>
      )}

      {/* V_29.0 (C4) — no summary boxes here (they are on Home); a cancelled
          booking says so in one line at the top instead of its own box. */}
      {isCancelled && selectedId != null && (
        <div className="cp-cancel-note" role="note">
          This booking was cancelled{selected?.cancelled_at ? ` on ${formatDate(selected.cancelled_at)}` : ''}.
          {' '}Refunded so far: <b>{rupee(refundedApproved)}</b>
          {refundPending > 0 && <> ({rupee(refundPending)} awaiting approval)</>}
          {' '}· Balance to refund: <b>{rupee(Math.max(0, (totals?.paid ?? 0) - refundedApproved))}</b>
        </div>
      )}
      {selectedId != null && <AwaitingNote amount={totals?.awaiting} />}

      {selectedId != null && (
        <HistoryCard t={t} title={`Payments History - Total Transaction (${sorted.length})`} customer={customer} property={property}>
          <HistorySection t={t} title="Payment Details" total={sorted.length ? { label: (totals?.awaiting ?? 0) > 0 ? 'Grand Total (incl. awaiting confirmation):' : 'Grand Total:', value: rupee(paidTotal) } : undefined}>
            <PaymentHistoryTable
              t={t} isDark={isDark} emptyText="No payments have been recorded yet."
              rows={sorted.map((r) => ({
                id: r.id, receipt_number: r.receipt_number, payment_type: r.payment_type, payment_tag: r.payment_tag,
                is_after_possession_emi: r.is_after_possession_emi, mode: r.mode_of_payment, amount: r.amount,
                inst_date: r.inst_date, payment_date: r.payment_date ?? r.date, created_at: r.created_at,
                company: r.company, received_by: r.received_by, is_approved: r.is_approved,
                payment_group: r.payment_group ?? null, cheque_number: r.cheque_number ?? null,
                installment_no: r.installment_no ?? null, installment_nos: r.installment_nos ?? [], installment_dates: r.installment_dates ?? [], installment_amounts: r.installment_amounts ?? [], account_label: r.account_label ?? null,
              }))}
              // View / Download stay disabled until an admin approves the
              // payment (only then is there a receipt).
              renderActions={(row) => hasReceipt(row) ? (
                <span className="inline-flex items-center gap-1.5">
                  <button type="button" title="View Receipt" aria-label="View Receipt" disabled={busyId === `p${row.id}`}
                    onClick={() => withReceipt(`p${row.id}`, () => fetchMyPaymentReceipt(row.id), (data) => setReceipt({ data, variant: 'payment' }))}
                    style={iconBtn('var(--brand-ink)', isDark ? 'rgba(0,0,255,0.18)' : '#e0f2ff')}>
                    <MdVisibility size={14} />
                  </button>
                  <button type="button" title="Download Receipt" aria-label="Download Receipt" disabled={busyId === `p${row.id}`}
                    onClick={() => withReceipt(`p${row.id}`, () => fetchMyPaymentReceipt(row.id), (data) => exportPaymentReceiptPdf(data))}
                    style={iconBtn('#16a34a', isDark ? 'rgba(22,163,74,0.15)' : '#dcfce7')}>
                    <MdDownload size={14} />
                  </button>
                </span>
              ) : row.is_approved ? (
                // V_29.0 (18 Nov) — an old payment entered without a system receipt.
                <span title={OLD_PAYMENT_NO_RECEIPT}
                  style={{ fontSize: 11, color: t.textSecondary, lineHeight: 1.3, display: 'inline-block', width: 96, whiteSpace: 'normal' }}>
                  No receipt. Please contact the office.
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5" title="Receipt available after admin approval" style={{ opacity: 0.4 }}>
                  <button type="button" disabled aria-label="View Receipt (after approval)" style={{ ...iconBtn('var(--brand-ink)', isDark ? 'rgba(0,0,255,0.18)' : '#e0f2ff'), cursor: 'not-allowed' }}>
                    <MdVisibility size={14} />
                  </button>
                  <button type="button" disabled aria-label="Download Receipt (after approval)" style={{ ...iconBtn('#16a34a', isDark ? 'rgba(22,163,74,0.15)' : '#dcfce7'), cursor: 'not-allowed' }}>
                    <MdDownload size={14} />
                  </button>
                </span>
              )}
            />
            <div style={{ fontSize: 11.5, color: t.textSecondary, marginTop: 8 }}>Receipts are generated only after payment approval.</div>
          </HistorySection>

          {isCancelled && (
            <HistorySection t={t} title="Refund Details"
              total={booking && booking.refunds.length ? { label: 'Total Refunded:', value: rupee(refundedApproved) } : undefined}>
              {refundPending > 0 && (
                <p style={{ color: '#b45309', fontSize: 12, marginBottom: 6 }}>Awaiting approval: {rupee(refundPending)}</p>
              )}
              <RefundHistoryTable t={t} emptyText="No refund has been recorded for this booking yet."
                rows={(booking?.refunds ?? []).map((r) => ({
                  id: r.refund_id, receipt_number: r.receipt_number, refunded_amount: r.refunded_amount,
                  refund_date: r.refund_date as string, mode_of_payment: r.mode_of_payment, status: r.status,
                }))}
                renderActions={(r) => {
                  // View / Download only once an admin approves the refund.
                  const approved = r.status === 'approved' && !!r.receipt_number;
                  const key = `c${r.id}`;
                  return (
                    <span className="inline-flex items-center gap-1.5" title={approved ? undefined : 'Cancelled receipt available after admin approval'} style={{ opacity: approved ? 1 : 0.4 }}>
                      <button type="button" title="View Cancelled Receipt" aria-label="View Cancelled Receipt" disabled={!approved || busyId === key}
                        onClick={() => withReceipt(key, () => fetchMyCancelledReceipt(String(r.id)), (data) => setReceipt({ data, variant: 'cancelled' }))}
                        style={{ ...iconBtn('var(--brand-ink)', isDark ? 'rgba(0,0,255,0.18)' : '#e0f2ff'), cursor: approved ? 'pointer' : 'not-allowed' }}>
                        <MdVisibility size={14} />
                      </button>
                      <button type="button" title="Download Cancelled Receipt" aria-label="Download Cancelled Receipt" disabled={!approved || busyId === key}
                        onClick={() => withReceipt(key, () => fetchMyCancelledReceipt(String(r.id)), (data) => exportPaymentReceiptPdf(data, 'cancelled'))}
                        style={{ ...iconBtn('#16a34a', isDark ? 'rgba(22,163,74,0.15)' : '#dcfce7'), cursor: approved ? 'pointer' : 'not-allowed' }}>
                        <MdDownload size={14} />
                      </button>
                    </span>
                  );
                }} />
              <div style={{ fontSize: 11.5, color: t.textSecondary, marginTop: 8 }}>Cancelled receipts are generated only after the refund is approved.</div>
            </HistorySection>
          )}
        </HistoryCard>
      )}

      {receipt && (
        <PaymentReceiptViewModal
          data={receipt.data} variant={receipt.variant}
          onClose={() => setReceipt(null)}
          onDownload={() => exportPaymentReceiptPdf(receipt.data, receipt.variant)}
        />
      )}
    </>
  );
};

export default CustomerPaymentHistoryPage;
