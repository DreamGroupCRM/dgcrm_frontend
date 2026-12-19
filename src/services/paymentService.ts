// src/services/paymentService.ts
// ==========================================
// DREAM GROUP CRM - PAYMENT SERVICE
// ==========================================
// Talks to the real backend `payments` module (`/api/payments`, ported
// from legacy's AmountTransactionsController — see payment.service.ts /
// payment.routes.ts in dgcrm_backend). Same pattern as every other
// service file in this app: plain axios calls against axiosInstance
// (baseURL already ends in /api, token already attached by the request
// interceptor), JSDoc `/** METHOD /api/path */` above each export, and a
// grouped default-style export at the bottom.
//
// `fetchCustomerPaymentHistory` (GET /payments/customer/:id, the existing
// "Payment History" viewer) already lives in customerDetailsService.ts and
// is deliberately NOT duplicated here — this file only adds the payment
// endpoints nothing currently calls: collect payment, due report, a single
// customer's due/remaining amounts, and one transaction's receipt data.
//
// ── Response-shape note (verified against payment.service.ts /
// payment.controller.ts at V_13.0, not guessed) ──────────────────────────
// GET /payments/:id/receipt's `customer` lookup now loads the
// building/wing/flat relations (fixed in payment.service.ts's
// getPaymentReceipt), so building_name/wing_name/flat_no below are real
// names, not just the raw foreign-key ids.

import { jointOwnerFullName } from '../utils/jointOwner';
import axiosInstance from './axiosConfig';
import {
  CollectPaymentPayload,
  CollectPaymentResponse,
  DueReportResponse,
  DueListResponse,
  CustomerDueResponse,
  CustomerRemainingResponse,
  PaymentReceiptResponse,
  PaymentReceiptTransaction,
  PaymentReceiptCustomer,
  PaymentFor,
  DefaultAmountData,
  DefaultAmountResponse,
  EmiCoverageMonth,
  PaymentGroupItem,
} from '../types/index';

// ── Backend response shapes (V_13.0) — only the fields this file reads.
// See AmountTransaction.entity.ts / Customer.entity.ts in dgcrm_backend
// for the authoritative field list. ──────────────────────────────────────
interface BackendAmountTransaction {
  id: number | string;
  // V_23.0 item 2 — null until an admin approves the payment.
  receipt_number: string | null;
  payment_type: string;
  company: string | null;
  mode_of_payment: string | null;
  date: string | null;
  inst_date: string | null;
  payment_date: string | null;
  cheque_number: string | null;
  clearance_date: string | null;
  maintanance1: number | null; // legacy-spelled column — not a typo to "fix"
  received_by: string | null;
  emi_amnt: number | null;
  booking_amount: number | null;
  pay_after_booking: number | null;
  possession_amount: number | null;
  annual_amount: number | null;
  annual_amount1: number | null;
  payment_tag: string | null;
  is_approved: boolean;
  created_at: string;
  is_after_possession_emi: boolean;
}

interface BackendReceiptCustomer {
  id: number | string;
  customer_code: string;
  name: string | null;
  middle_name: string | null;
  last_name: string | null;
  mobile_number: string | null;
  email: string | null;
  address: string | null;
  building_id: number | string | null;
  building: { id: number | string; name: string } | null;
  wing_id: number | string | null;
  wing: { id: number | string; name: string } | null;
  flat_id: number | string | null;
  flat: { id: number | string; flat_number: string } | null;
}

// AmountTransaction -> the clean PaymentReceiptTransaction shape. Same
// "whichever type-specific column is non-null" logic customerDetailsService's
// mapTransactionToPaymentRecord already uses for the payment-history list.
const mapReceiptTransaction = (t: BackendAmountTransaction): PaymentReceiptTransaction => ({
  id: String(t.id),
  receipt_number: t.receipt_number,
  payment_type: t.payment_type as PaymentFor,
  amount: t.emi_amnt ?? t.booking_amount ?? t.pay_after_booking ?? t.possession_amount ?? t.annual_amount ?? t.annual_amount1 ?? 0,
  company: t.company,
  mode_of_payment: t.mode_of_payment,
  date: t.date,
  inst_date: t.inst_date,
  payment_date: t.payment_date,
  cheque_number: t.cheque_number,
  clearance_date: t.clearance_date,
  maintenance: t.maintanance1,
  received_by: t.received_by,
  payment_tag: t.payment_tag,
  is_approved: t.is_approved,
  created_at: t.created_at,
  is_after_possession_emi: t.is_after_possession_emi,
});

// Backend Customer (building/wing/flat relations now loaded — see file
// header) -> the clean PaymentReceiptCustomer shape.
const mapReceiptCustomer = (c: BackendReceiptCustomer): PaymentReceiptCustomer => ({
  id: String(c.id),
  customer_code: c.customer_code,
  customer_name: [c.name, c.middle_name, c.last_name].filter(Boolean).join(' '),
  joint_owner_name: jointOwnerFullName(c as Parameters<typeof jointOwnerFullName>[0]),
  mobile_number: c.mobile_number ?? '',
  email: c.email ?? '',
  address: c.address ?? '',
  building_id: c.building_id != null ? Number(c.building_id) : null,
  building_name: c.building?.name ?? null,
  wing_id: c.wing_id != null ? Number(c.wing_id) : null,
  wing_name: c.wing?.name ?? null,
  flat_id: c.flat_id != null ? Number(c.flat_id) : null,
  flat_no: c.flat?.flat_number ?? null,
});

// Readable labels for the 6 payment_for enum values — shared by the
// Collect Payment form, Customer History (PaymentHistoryTable) and the
// receipt view (ReceiptSheet).
// V_30.0 — AnnualAmount/AnnualAmount1 used to read "Annual Amount (Before/
// After Possession)" here, while every other screen that shows the same
// two values (Payment Received, Payment Dues/Upcoming, the change-request
// values table) already called them "Booster Before/After Possession" —
// the name the booster feature is actually built and sold under. Customer
// History (and the Collect Payment dropdown, and receipts) showed "Annual"
// for the exact same payment as a result. Renamed to match everywhere else
// instead of adding yet another one-off label map.
export const PAYMENT_FOR_OPTIONS: { value: PaymentFor; label: string }[] = [
  { value: 'EMIAmount', label: 'EMI Amount' },
  { value: 'BookingAmount', label: 'Booking Amount' },
  { value: 'PossessionAmount', label: 'Possession Amount' },
  { value: 'PayAfterbooking', label: 'Remaining Booking Amount' },
  { value: 'AnnualAmount', label: 'Booster Before' },
  { value: 'AnnualAmount1', label: 'Booster After' },
];

export const paymentForLabel = (value: string): string =>
  PAYMENT_FOR_OPTIONS.find((o) => o.value === value)?.label ?? value;

// ── Collect a payment ────────────────────────────────────────────────────
/** POST /api/payments */
// V_29.0 — a likely duplicate (same amount, type, mode and Received Date
// for this customer in the last few minutes) is a warning, not a block:
// whoever is entering may go ahead, since the Admin approves every payment.
export const collectPayment = async (payload: CollectPaymentPayload): Promise<CollectPaymentResponse> => {
  try {
    const res = await axiosInstance.post('/payments', payload);
    return res.data;
  } catch (err) {
    const data = (err as { response?: { status?: number; data?: { code?: string; message?: string } } })?.response;
    if (data?.status !== 409 || data.data?.code !== 'DUPLICATE_PAYMENT') throw err;
    const { default: Swal } = await import('sweetalert2');
    const go = await Swal.fire({
      icon: 'warning', title: 'Possible duplicate payment',
      text: data.data?.message ?? 'The same payment was entered for this customer a few minutes ago.',
      showCancelButton: true, confirmButtonText: 'Enter it anyway', cancelButtonText: 'Cancel',
    });
    if (!go.isConfirmed) {
      throw Object.assign(new Error('Payment not entered.'), { response: { status: 409, data: { message: 'Payment not entered.' } } });
    }
    const res = await axiosInstance.post('/payments', { ...payload, confirm_duplicate: true });
    return res.data;
  }
};

// ── V_31.0 — Multiple Payment: several Payment Types in one entry, saved
// all-or-nothing, one receipt. Same duplicate-warning flow as above. ──
export type MultiPaymentType = 'booking' | 'pay_after_booking' | 'emi_before' | 'booster_before' | 'possession' | 'emi_after' | 'booster_after' | 'extra_pay';
export interface CollectMultiPaymentPayload {
  customer_id: number;
  items: { type: MultiPaymentType; amount: number }[];
  payment_date?: string;
  mode_of_payment: string;
  cheque_number?: string;
  confirm_duplicate?: boolean;
}
export interface CollectMultiPaymentResponse { success: boolean; paymentGroup: string; transactionIds: number[]; total: number; message: string }
export const collectMultiPayment = async (payload: CollectMultiPaymentPayload): Promise<CollectMultiPaymentResponse> => {
  try {
    const res = await axiosInstance.post('/payments/multi', payload);
    return res.data;
  } catch (err) {
    const data = (err as { response?: { status?: number; data?: { code?: string; message?: string } } })?.response;
    if (data?.status !== 409 || data.data?.code !== 'DUPLICATE_PAYMENT') throw err;
    const { default: Swal } = await import('sweetalert2');
    const go = await Swal.fire({
      icon: 'warning', title: 'Possible duplicate payment',
      text: data.data?.message ?? 'The same payment was entered for this customer a few minutes ago.',
      showCancelButton: true, confirmButtonText: 'Enter it anyway', cancelButtonText: 'Cancel',
    });
    if (!go.isConfirmed) {
      throw Object.assign(new Error('Payment not entered.'), { response: { status: 409, data: { message: 'Payment not entered.' } } });
    }
    const res = await axiosInstance.post('/payments/multi', { ...payload, confirm_duplicate: true });
    return res.data;
  }
};

// ── Due report — every active customer's due status for the 4 "simple"
// payment types (EMIAmount/AnnualAmount1 are deliberately not part of
// this report — see payment.service.ts's getDueReport comment) ──────────
/** GET /api/payments/due-report */
export const fetchDueReport = async (): Promise<DueReportResponse> => {
  const res = await axiosInstance.get('/payments/due-report');
  return { success: res.data.success, rows: res.data.rows ?? [], total: res.data.total ?? 0 };
};

// ── Every customer who currently owes something — powers the Payment
// Dues page's default "show everyone with a due" view, before any
// customer is searched/selected. ────────────────────────────────────────
/** GET /api/payments/due-list */
export const fetchDueList = async (): Promise<DueListResponse> => {
  const res = await axiosInstance.get('/payments/due-list');
  return { success: res.data.success, rows: res.data.rows ?? [], total: res.data.total ?? 0 };
};

// ── Flat, per-due-item list across every customer — one row per overdue
// (or due-today) installment/one-time amount (Customer Code/Name, Company/
// Project/Location, Assigned Employee+Code, Building/Wing/Flat, Contact
// (Email/Mobile), Payment For, Amount, Due Status text). Powers the
// Payment Dues table directly. ───────────────────────────────────────────
// `at` — when that assignment was made (ISO date-time).
export interface AssigneeRef { id: number; name: string; code: string | null; at?: string | null }

export interface DueListDetailRow {
  customer_id: number;
  customer_code: string;
  customer_name: string;
  email: string | null;
  assigned_employee_name: string | null;
  assigned_employee_code: string | null;
  /** V_25.0 — Admin's assignee (Head) and the Head's sub-assignee (Executive). */
  assigned_head?: AssigneeRef | null;
  assigned_sub?: AssigneeRef | null;
  company_name: string | null;
  project_name: string | null;
  location: string | null;
  building_name: string | null;
  wing_name: string | null;
  flat_no: string | null;
  mobile_number: string | null;
  /** V_31.0 — the customer's photo (stored path). */
  customer_image?: string | null;
  payment_for: string;
  payment_for_key: PaymentFor;
  amount: number;
  // V_23.0 — replaces the old free-text due_status. Already formatted
  // (DD/MM/YYYY, same as every other date on this page); equal to each
  // other for anything without a true multi-installment range (Due Today,
  // or a one-time due like Booking/Possession/Remaining Booking).
  due_date_from: string;
  due_date_to: string;
  // 'upcoming' = not due yet but inside its early-visibility window.
  due_category: 'overdue' | 'due_today' | 'upcoming';
  // Number of stacked-up monthly EMI installments this row represents;
  // null for one-time dues (Booking/Remaining Booking/Possession/Annual).
  months_pending: number | null;
  // Per-installment EMI amount (amount = per_month_amount * months_pending);
  // null alongside months_pending for one-time dues.
  per_month_amount: number | null;
  /** EMI groups: covered by an earlier over-payment carried forward. */
  carried_forward_amount?: number;
  /** EMI groups: already part-paid towards the current EMI. */
  part_paid_amount?: number;
  /** V_26.0 — EMI groups: the part of that credit still awaiting Admin approval. */
  part_paid_awaiting_amount?: number;
  /** V_26.0 — EMI groups: each EMI (number in its phase, date, amount, what is left). */
  emi_lines?: { n: number; date: string; amount: number; left: number }[];
  // Unused part of the customer's Extra Payment(s) (same on every row of that customer).
  extra_payment_balance?: number;
  // Total the customer paid today (Received Date = today, approved or not).
  received_today?: number;
  /** V_26.0 — the latest payment reminder per channel. */
  reminders?: { channel: 'email' | 'whatsapp'; status: 'sent' | 'failed' | 'skipped' | 'upcoming'; sent_at: string }[];
}
/** GET /api/payments/due-list-detailed */
export const fetchDueListDetailed = async (): Promise<{ success: boolean; rows: DueListDetailRow[]; total: number }> => {
  const res = await axiosInstance.get('/payments/due-list-detailed');
  return { success: res.data.success, rows: res.data.rows ?? [], total: res.data.total ?? 0 };
};

// ── "Show Upcoming Amount" (item 7-9) — total of every customer's
// upcoming (not-yet-due) installment amounts whose due date falls in
// [from, to], reusing the same EMI schedule logic the Due grid already
// uses server-side (see payment.service.ts's getUpcomingAmountInRange).
export interface UpcomingAmountData {
  from: string;
  to: string;
  total_amount: number;
  customer_count: number;
}
/** GET /api/payments/upcoming-amount?from=YYYY-MM-DD&to=YYYY-MM-DD */
export const fetchUpcomingAmount = async (from: string, to: string): Promise<UpcomingAmountData> => {
  const res = await axiosInstance.get('/payments/upcoming-amount', { params: { from, to } });
  return res.data.data;
};

// ── One customer's due amount, from the EMI schedule (independent of the
// partial-payment ledger) ────────────────────────────────────────────────
/** GET /api/payments/customer/:customerId/due */
export const fetchCustomerDue = async (customerId: string | number): Promise<CustomerDueResponse> => {
  const res = await axiosInstance.get(`/payments/customer/${customerId}/due`);
  return { success: res.data.success, data: res.data.data };
};

// ── One customer's remaining amount to collect, per payment type ────────
/** GET /api/payments/customer/:customerId/remaining */
export const fetchCustomerRemaining = async (customerId: string | number): Promise<CustomerRemainingResponse> => {
  const res = await axiosInstance.get(`/payments/customer/${customerId}/remaining`);
  return { success: res.data.success, data: res.data.data };
};

// ── One transaction's receipt data (transactionId is the same id as
// CustomerPaymentRecord.id from the existing payment-history list) ──────
/** GET /api/payments/:id/receipt */
// The receipt payload (GET /payments/:id/receipt, and the customer
// portal's own receipt endpoint, which returns the same shape) -> the
// PaymentReceipt the receipt sheet renders.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const mapPaymentReceiptData = (d: any): PaymentReceiptResponse['data'] => ({
  watermark: d.watermark ?? null,
  transaction: mapReceiptTransaction(d.transaction as BackendAmountTransaction),
  customer: mapReceiptCustomer(d.customer as BackendReceiptCustomer),
  paid_emis: d.paid_emis,
  future_emis: d.future_emis,
  total_emis: d.total_emis,
  emi_number: d.emi_number,
  emi_months: d.emi_months ?? [],
  group_items: d.group_items ?? [],
  // V_29.0 — the building's company the receipt is issued by.
  issuer: d.issuer ?? null,
});

export const fetchPaymentReceipt = async (transactionId: string | number): Promise<PaymentReceiptResponse> => {
  const res = await axiosInstance.get(`/payments/${transactionId}/receipt`);
  return { success: res.data.success, data: mapPaymentReceiptData(res.data.data) };
};

// ── Monthly receipt — every approved payment one customer made in a given
// calendar month, combined into one receipt (as opposed to
// fetchPaymentReceipt above, which is always exactly one transaction). ──
export interface MonthlyReceiptData {
  customer: PaymentReceiptCustomer;
  month: string;
  transactions: PaymentListRow[];
  total_amount: number;
}
/** GET /api/payments/customer/:customerId/monthly-receipt?month=YYYY-MM */
export const fetchMonthlyReceipt = async (customerId: string | number, month: string): Promise<MonthlyReceiptData> => {
  const res = await axiosInstance.get(`/payments/customer/${customerId}/monthly-receipt`, { params: { month } });
  const d = res.data.data;
  return {
    customer: mapReceiptCustomer(d.customer as BackendReceiptCustomer),
    month: d.month,
    transactions: d.transactions ?? [],
    total_amount: d.total_amount ?? 0,
  };
};

// ── Per-installment Due grid for one customer (item 15) ─────────────────
export type DueGridStatus = 'paid' | 'due' | 'upcoming';
export interface DueGridRow {
  sr: number;
  label: string;
  date: string | null;
  amount: number;
  payment_for: PaymentFor | null;
  status: DueGridStatus;
  // Client review — true only for an EMI settled by the customer's Extra Pay,
  // which is adjusted against the LAST EMIs of the schedule. Render struck
  // through with a "Settled via Extra Pay" tag, never hidden.
  settled_via_extra_pay: boolean;
  /** Client review — an EMI paid ahead of its date by an EMI payment ("Paid (Adv.)"), not Extra Pay. */
  paid_in_advance?: boolean;
  /** Client review — how much of the customer's Extra Pay went into this EMI (part of it, or all). */
  extra_pay_applied?: number;
  // What's actually still owed for this row: 0 once paid/settled, otherwise
  // the scheduled `amount` minus any leftover partial Extra Pay credit for
  // the one row immediately following a settled range.
  due_amount: number;
  /** EMI rows: already covered by an earlier over-payment carried forward (e.g. ₹5,000 of a ₹15,000 payment on a ₹10,000 EMI). */
  carried_forward?: number;
  /** EMI rows: already paid in part towards this EMI. */
  part_paid?: number;
}
export interface CustomerDueGrid {
  customer_id: number;
  customer_name: string;
  company_name: string | null;
  rows: DueGridRow[];
  /** Unused Extra Pay — counts as paid in the summary (same as the portal). */
  extra_pay_total?: number;
  /** V_26.0 — approved payments (Extra Pay included): what the tiles count as paid. */
  approved_paid_total?: number;
  /** V_26.0 — entered but still awaiting Admin approval (not counted as paid). */
  awaiting_approval_total?: number;
}
/** GET /api/payments/customer/:customerId/due-grid */
export const fetchCustomerDueGrid = async (customerId: string | number): Promise<CustomerDueGrid> => {
  const res = await axiosInstance.get(`/payments/customer/${customerId}/due-grid`);
  return res.data.data;
};

// ── Payment Received (item 16) ───────────────────────────────────────────
export interface PaymentListRow {
  id: string;
  // V_23.0 item 2 — null until an admin approves the payment.
  receipt_number: string | null;
  payment_type: PaymentFor;
  amount: number;
  customer_id: string;
  customer_code: string | null;
  customer_name: string;
  company: string | null;
  mode_of_payment: string | null;
  received_by: string | null;
  is_approved: boolean;
  // V_26.0 — a delete request is waiting for Admin (still counts as paid).
  delete_requested?: boolean;
  approved_by_name: string | null;
  approved_at: string | null;
  created_at: string;
  // Payment Approvals page (V_21.0) — building/wing/flat come from the
  // customer's own booking; the rest are plain transaction columns.
  building_name: string | null;
  wing_name: string | null;
  flat_no: string | null;
  inst_date: string | null;
  payment_date: string | null;
  maintenance: number | null;
  payment_tag: string | null; // "Extra Pay" — see PAYMENT_FOR_UI_OPTIONS' own use of this tag
  // V_24.0 — lets the Payment Type column show the same "EMI Before"/"EMI
  // After" split DueReportPage's own boxes use. Only meaningful when
  // payment_type === 'EMIAmount'.
  is_after_possession_emi: boolean;
  customer_cancelled?: boolean; // the customer's booking has been cancelled
  // V_29.0 — the bank account the payment was received in (null = saved
  // before this was recorded).
  bank_id?: string | null;
  bank_name?: string | null;
  // V_31.0 — the EMI months this payment cleared (EMI payments only).
  emi_months?: EmiCoverageMonth[];
  // V_31.0 — Multiple Payment: this row is one entry of several Payment
  // Types (amount = their total); empty for a single payment.
  payment_group?: string | null;
  group_items?: PaymentGroupItem[];
}
export interface PaymentListFilters {
  approval?: 'approved' | 'pending';
  search?: string;
  building_id?: string | number;
  // V_31.0 — several buildings, comma-separated ids ("1,3").
  building_ids?: string;
  // V_31.0 — Payment Type: emi_before | emi_after | extra_pay | booking |
  // pay_after_booking | possession | booster_before | booster_after.
  payment_category?: string;
  wing_id?: string | number;
  flat_id?: string | number;
  mode_of_payment?: string;
  company?: string;
  received_by?: string;
  date_from?: string;
  date_to?: string;
  bank_id?: string; // a bank id, or 'none' for "Not recorded"
  /** Client review — Building Details column sort (whole list, server-side). */
  sort?: 'building_asc' | 'building_desc' | 'received_asc' | 'received_desc';
}
/** GET /api/payments?page=&limit=&approval=&search=&... */
export const fetchPaymentList = async (
  page: number, limit: number, filters?: PaymentListFilters
): Promise<{ success: boolean; rows: PaymentListRow[]; total: number }> => {
  const params: Record<string, string | number> = { page, limit };
  if (filters?.approval) params.approval = filters.approval;
  if (filters?.search?.trim()) params.search = filters.search.trim();
  if (filters?.building_id) params.building_id = filters.building_id;
  if (filters?.building_ids) params.building_ids = filters.building_ids;
  if (filters?.payment_category) params.payment_category = filters.payment_category;
  if (filters?.wing_id) params.wing_id = filters.wing_id;
  if (filters?.flat_id) params.flat_id = filters.flat_id;
  if (filters?.mode_of_payment) params.mode_of_payment = filters.mode_of_payment;
  if (filters?.company) params.company = filters.company;
  if (filters?.received_by) params.received_by = filters.received_by;
  if (filters?.bank_id) params.bank_id = filters.bank_id;
  if (filters?.date_from) params.date_from = filters.date_from;
  if (filters?.date_to) params.date_to = filters.date_to;
  if (filters?.sort) params.sort = filters.sort;
  const res = await axiosInstance.get('/payments', { params });
  return { success: res.data.success, rows: res.data.rows ?? [], total: res.data.total ?? 0 };
};

// ── Payment Approvals top stat boxes (V_21.0) — Awaiting Approval, Total
// Approved This Month, Total Approved Today. "Today"/"This month" measure
// approved_at (when the approval action happened), not the payment's own
// received date. ─────────────────────────────────────────────────────────
export interface PaymentApprovalStats {
  awaiting: number;
  approved_today: number;
  approved_this_month: number;
}
/** GET /api/payments/approval-stats */
export const fetchApprovalStats = async (): Promise<PaymentApprovalStats> => {
  const res = await axiosInstance.get('/payments/approval-stats');
  return res.data.data;
};

// ── Payment Received top stat boxes (V_21.0) — Total Flat Sold (the total
// sale value of every sold/active flat, not a count), Total Amount
// Received (every approved payment), Total Pending Amount (the
// difference — total contract value still outstanding). ─────────────────
export interface PaymentReceivedSummary {
  total_flat_sold: number;
  total_amount_received: number;
  total_pending_amount: number;
}
/** GET /api/payments/received-summary */
export const fetchPaymentReceivedSummary = async (): Promise<PaymentReceivedSummary> => {
  const res = await axiosInstance.get('/payments/received-summary');
  return res.data.data;
};

// ── Payment Received's 8 category stat boxes (V_23.0) — EMI Before/After,
// Booking, Remaining Booking, Possession, Booster Before/After, and a grand
// Total. Takes the SAME PaymentListFilters shape fetchPaymentList does (no
// page/limit — this is an aggregate, not a page of rows) so a caller can
// pass through its current table filters unchanged and get back sums that
// always match what the table itself is showing.
export interface PaymentCategorySummary {
  emi_before: number;
  emi_after: number;
  /** V_25.0 — Extra Pay, kept out of the EMI totals (older API: absent). */
  extra_pay?: number;
  booking: number;
  pay_after_booking: number;
  possession: number;
  booster_before: number;
  booster_after: number;
  total: number;
}
/** GET /api/payments/category-summary?approval=&search=&... */
export const fetchPaymentCategorySummary = async (filters?: PaymentListFilters): Promise<PaymentCategorySummary> => {
  const params: Record<string, string | number> = {};
  if (filters?.approval) params.approval = filters.approval;
  if (filters?.search?.trim()) params.search = filters.search.trim();
  if (filters?.building_id) params.building_id = filters.building_id;
  if (filters?.building_ids) params.building_ids = filters.building_ids;
  if (filters?.payment_category) params.payment_category = filters.payment_category;
  if (filters?.wing_id) params.wing_id = filters.wing_id;
  if (filters?.flat_id) params.flat_id = filters.flat_id;
  if (filters?.mode_of_payment) params.mode_of_payment = filters.mode_of_payment;
  if (filters?.company) params.company = filters.company;
  if (filters?.received_by) params.received_by = filters.received_by;
  if (filters?.bank_id) params.bank_id = filters.bank_id;
  if (filters?.date_from) params.date_from = filters.date_from;
  if (filters?.date_to) params.date_to = filters.date_to;
  const res = await axiosInstance.get('/payments/category-summary', { params });
  return res.data.data;
};
/** PUT /api/payments/:id/approve */
export const approvePayment = async (id: string | number): Promise<{ success: boolean; message: string }> => {
  const res = await axiosInstance.put(`/payments/${id}/approve`);
  return res.data;
};

/** PUT /api/payments/bulk-approve */
export const bulkApprovePayments = async (ids: (string | number)[]): Promise<{ success: boolean; approved: number; skipped_delete_requested?: number; message: string }> => {
  const res = await axiosInstance.put('/payments/bulk-approve', { ids: ids.map(Number) });
  return res.data;
};

// ── Delete + EMI recalculation ripple (admin-only) ───────────────────────
/** DELETE /api/payments/:id */
export const deletePayment = async (id: string | number): Promise<{ success: boolean; message: string }> => {
  const res = await axiosInstance.delete(`/payments/${id}`);
  return res.data;
};

// ── Smart "Record Payment" suggester — default amount + next due date +
// maintenance eligibility, phase-aware, per payment type. ────────────────
/** GET /api/payments/customer/:customerId/default-amount?payment_for= */
export const fetchDefaultAmount = async (customerId: string | number, paymentFor: PaymentFor): Promise<DefaultAmountData> => {
  const res = await axiosInstance.get<DefaultAmountResponse>(`/payments/customer/${customerId}/default-amount`, { params: { payment_for: paymentFor } });
  return res.data.data;
};

// V_31.0 (client review) — what a new EMI payment of `amount` would pay:
// this month's EMI first, then older unpaid EMIs oldest first, then later
// months (the server's own rule). `emis` = how many EMIs that is (2.5).
export interface EmiPreviewMonth { date: string | null; amount: number; installment: number; completes: boolean }
export interface EmiPreview { after_possession: boolean; installment: number; emis: number; months: EmiPreviewMonth[]; unplaced: number }
export const fetchEmiPreview = async (customerId: string | number, amount: number, received?: string, signal?: AbortSignal): Promise<EmiPreview> => {
  const res = await axiosInstance.get<{ success: boolean; data: EmiPreview }>(`/payments/customer/${customerId}/emi-preview`, {
    params: { amount, ...(received ? { received } : {}) }, signal,
  });
  return res.data.data;
};

// V_31.0 (client review) — monthly collection statement (reconciliation with
// Tally): the sheet's rows, and the DGCRM payments it is compared with.
export const fetchCollectionStatement = async (month: string, buildingIds: (string | number)[]) => {
  const res = await axiosInstance.get<{ success: boolean; data: { month: string; buildings: import('../pages/Admin/CRM/PaymentReceived/statementSheet').StatementBuilding[] } }>(
    '/payments/statement', { params: { month, building_ids: buildingIds.join(',') } });
  return res.data.data;
};
export const fetchStatementReceived = async (month: string, buildingIds: (string | number)[]) => {
  const res = await axiosInstance.get<{ success: boolean; data: { month: string; payments: import('../pages/Admin/CRM/PaymentReceived/statementSheet').ReceivedPayment[] } }>(
    '/payments/statement/received', { params: { month, building_ids: buildingIds.join(',') } });
  return res.data.data;
};

// Grouped export — same convenience pattern as buildingService / departmentService / customerDetailsService
export const paymentService = {
  collect          : collectPayment,
  dueReport        : fetchDueReport,
  dueList          : fetchDueList,
  dueListDetailed  : fetchDueListDetailed,
  upcomingAmount   : fetchUpcomingAmount,
  customerDue      : fetchCustomerDue,
  customerRemaining: fetchCustomerRemaining,
  receipt          : fetchPaymentReceipt,
  monthlyReceipt   : fetchMonthlyReceipt,
  customerDueGrid  : fetchCustomerDueGrid,
  list             : fetchPaymentList,
  approve          : approvePayment,
  bulkApprove      : bulkApprovePayments,
  remove           : deletePayment,
  defaultAmount    : fetchDefaultAmount,
};
