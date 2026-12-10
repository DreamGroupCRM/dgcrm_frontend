// ==========================================
// DREAM GROUP CRM - PAYMENT UPCOMING PAGE
// ==========================================
// Dedicated page (V_22.0) split out of Payment Dues' old "Show Upcoming
// Payment" checkbox+result-box UI. Pick a date range and press OK (GET
// /payments/upcoming-amount for the grand total, GET /payments/upcoming-
// list-detailed for the per-installment rows) — nothing loads until then.
// Right at the top of the page (above the date-range card itself): one
// stat box per Payment For category (Monthly Installment / Booking / Pay
// After Booking / Possession / Booster Before / Booster After Possession
// — the same options the Add Payment Details "Payment For" dropdown
// offers), each summed from the unfiltered detailed list for the applied
// range so a glance at the top tells you exactly what's coming and how
// much. The date-range card itself keeps a single combined "Upcoming
// Amount" total box next to OK/Refresh, same as the original design
// before the per-category boxes existed — the category breakdown lives
// only in the top row now, not duplicated here. The table's own Payment
// For column shows the same category label (color-coded) plus the exact
// schedule line (e.g. "12th EMI") underneath, so each row's type is
// unambiguous at a glance. Below that: 3 client-side search fields over
// the fetched list — Customer ID/Name/Email/Mobile, Employee Name/Code,
// Building Name.
import React, { useEffect, useMemo, useState } from 'react';
import { useListPageState, useOnChange } from '../../../../hooks/useListPageState';
import { toast } from '@/utils/toast';
import { IconType } from 'react-icons';
import {
  MdUpcoming, MdRefresh, MdSearch, MdEvent, MdAccountBalanceWallet, MdClose,
  MdReceiptLong, MdSchedule, MdVpnKey, MdPayments, MdStars, MdWorkspacePremium, MdArrowBack, MdDownload,
} from 'react-icons/md';
import { useRoleBasePath } from '../../../../hooks/useRoleBasePath';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '../../../../constants';

import { useAppDispatch } from '../../../../hooks';
import { setPageTitle } from '../../../../redux/slices/uiSlice';
import { AppTheme } from '../../../../styles/theme';
import { useAppearanceTokens } from '../../../../styles/appearanceTokens';
import PaginationFooter from '../../../../components/common/PaginationFooter';
import StatCard from '../../../../components/masters/StatCard';
import { fetchUpcomingAmount, fetchUpcomingListDetailed } from '../../../../services/paymentUpcomingService';
import { PaymentForKey, UpcomingAmountData, UpcomingListDetailRow } from '../../../../types/paymentUpcoming';
import './PaymentUpcoming.css';
import { serverTodayYmd } from '../../../../utils/serverTime';
import { formatDate, wingLabel } from '../../../../utils';
import DateInput from '../../../../components/common/DateInput';

type Theme = AppTheme;

const rupee = (n: number): string => `₹${n.toLocaleString('en-IN')}`;

const todayYmd = (): string => serverTodayYmd();

// Opens the native calendar on a click/focus anywhere in the field, not
// just on the small calendar icon — same fix already applied to the date
// fields on Customer List/CRUD and Customize Scheme.
const openPicker = (e: React.SyntheticEvent<HTMLInputElement>) => {
  try { e.currentTarget.showPicker?.(); } catch { /* already open / no gesture — ignore */ }
};

interface StatBoxSpec { label: string; value: number; color: string; icon: IconType; }

// Friendly label + color per payment_for_key, reused by both the top
// category boxes and the table's own Payment For column badge.
const PAYMENT_FOR_KEY_META: Record<PaymentForKey, { label: string; color: string; icon: IconType }> = {
  EMIAmount: { label: 'Monthly Installment', color: 'var(--brand-ink)', icon: MdPayments },
  BookingAmount: { label: 'Booking Amount', color: '#dc2626', icon: MdReceiptLong },
  PayAfterbooking: { label: 'Remaining Booking Amount', color: '#ea580c', icon: MdSchedule },
  PossessionAmount: { label: 'Possession Amount', color: '#7c3aed', icon: MdVpnKey },
  AnnualAmount: { label: 'Booster Before Possession', color: '#16a34a', icon: MdStars },
  AnnualAmount1: { label: 'Booster After Possession', color: '#0d9488', icon: MdWorkspacePremium },
};

const PaymentUpcomingPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  // V_31.0 — Export CSV is Admin-only, same as Payment Due's (V_25.0).
  const { isAdmin } = useRoleBasePath();
  const { isDark, t, cssVars } = useAppearanceTokens();

  useEffect(() => { dispatch(setPageTitle('Payment Upcoming')); }, [dispatch]);

  // ── Date range + OK — identical shape/behaviour to the removed Payment
  // Dues checkbox: nothing loads until OK is pressed. ─────────────────────
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState(todayYmd());
  const [applied, setApplied] = useState(false);
  const [loadingAmount, setLoadingAmount] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [amountResult, setAmountResult] = useState<UpcomingAmountData | null>(null);
  const [listRows, setListRows] = useState<UpcomingListDetailRow[]>([]);

  const rangeValid = !!fromDate && !!toDate && fromDate <= toDate;
  const rangeDays = rangeValid
    ? Math.round((new Date(toDate).getTime() - new Date(fromDate).getTime()) / 86400000) + 1
    : 0;

  const handleApply = async () => {
    if (!rangeValid) {
      toast.error('Please select a valid From/To date range.');
      return;
    }
    setLoadingAmount(true);
    setLoadingList(true);
    try {
      const [amount, list] = await Promise.all([
        fetchUpcomingAmount(fromDate, toDate),
        fetchUpcomingListDetailed(fromDate, toDate),
      ]);
      setAmountResult(amount);
      setListRows(list.rows);
      setApplied(true);
    } catch {
      toast.error('Failed to load upcoming payments.');
    } finally {
      setLoadingAmount(false);
      setLoadingList(false);
    }
  };

  const handleRefresh = () => { if (applied) handleApply(); };

  // V_31.0 — who still has to pay, how much and when: every upcoming row
  // in the applied date range (with the search fields applied), one line
  // per installment, plus a per-customer total and the grand total.
  const handleExportCsv = () => {
    if (filteredRows.length === 0) { toast.error('No upcoming payments to export.'); return; }
    const dmy = (ymd: string) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '');
    const perCustomer = new Map<number, number>();
    for (const r of filteredRows) perCustomer.set(r.customer_id, (perCustomer.get(r.customer_id) ?? 0) + r.amount);
    const header = ['Customer ID', 'Customer Name', 'Mobile No', 'Email', 'Assigned Employee', 'Employee Code', 'Company', 'Project', 'Building', 'Wing', 'Flat No',
      'Payment For', 'Installment', 'Due Date', 'Amount', 'Customer Total (range)'];
    const lines = filteredRows.map((r) => [
      r.customer_code, r.customer_name, r.mobile_number || '', r.email || '', r.assigned_employee_name || '', r.assigned_employee_code || '',
      r.company_name || '', r.project_name || '', r.building_name || '', r.wing_name || '', r.flat_no || '',
      PAYMENT_FOR_KEY_META[r.payment_for_key].label, r.payment_for, dmy(r.due_date), r.amount, perCustomer.get(r.customer_id) ?? r.amount,
    ]);
    const total = filteredRows.reduce((n, r) => n + r.amount, 0);
    lines.push(['', `Total — ${perCustomer.size} customer${perCustomer.size === 1 ? '' : 's'}, ${dmy(fromDate)} to ${dmy(toDate)}`, '', '', '', '', '', '', '', '', '', '', '', '', total, '']);
    const csv = [header, ...lines].map((row) => row.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `upcoming_payments_${fromDate}_to_${toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ── Per-category stat boxes — every "Payment For" option the Add
  // Payment Details dropdown offers, summed across the whole (unfiltered)
  // detailed list for the applied range, exactly like DueReportPage's own
  // boxSums does for Payment Dues. Extra Pay is not a schedule-generated
  // payment type (it's a manual advance-collection option on the Add
  // Payment form) so it can never appear here and has no box. The grand
  // Total is deliberately NOT one of these — it stays its own single box
  // next to the date range's OK/Refresh, unchanged from the original
  // design. ─────────────────────────────────────────────────────────────
  const PAYMENT_FOR_KEY_ORDER: PaymentForKey[] = ['EMIAmount', 'BookingAmount', 'PayAfterbooking', 'PossessionAmount', 'AnnualAmount', 'AnnualAmount1'];
  const boxSums = useMemo(() => {
    const sums: Record<PaymentForKey, number> = { EMIAmount: 0, BookingAmount: 0, PayAfterbooking: 0, PossessionAmount: 0, AnnualAmount: 0, AnnualAmount1: 0 };
    for (const r of listRows) sums[r.payment_for_key] += r.amount;
    return sums;
  }, [listRows]);

  const statBoxSpecs: (StatBoxSpec & { key: PaymentForKey })[] = PAYMENT_FOR_KEY_ORDER.map((key) => ({
    key,
    label: PAYMENT_FOR_KEY_META[key].label,
    value: boxSums[key],
    color: PAYMENT_FOR_KEY_META[key].color,
    icon: PAYMENT_FOR_KEY_META[key].icon,
  }));

  // ── Click-to-filter on the category boxes — same "clickable StatCard
  // doubles as a filter, active box gets a highlight ring" convention as
  // CustomerDetailsListPage's own All/Assigned/Un Assigned boxes. Clicking
  // the already-active box clears the filter (there's no separate "All"
  // box here to click back to, unlike Customer List). ANDed together with
  // the 3 search fields below, not a replacement for them. ────────────────
  const [categoryFilter, setCategoryFilter] = useState<PaymentForKey | null>(null);
  const toggleCategoryFilter = (key: PaymentForKey) => setCategoryFilter((prev) => (prev === key ? null : key));

  // ── 3 search fields — client-side, same convention as DueReportPage's
  // own Payment For / Building / Employee filters over one fetched list.
  // Customer search additionally matches email/mobile (4 fields total). ──
  const [searchCustomer, setSearchCustomer] = useState('');
  const [searchEmployee, setSearchEmployee] = useState('');
  const [searchBuilding, setSearchBuilding] = useState('');

  // Item 8 (V_23.0) — this search card had no Clear Filters control.
  const anyFilterApplied = !!categoryFilter || !!searchCustomer || !!searchEmployee || !!searchBuilding;
  const clearAllFilters = () => {
    setCategoryFilter(null); setSearchCustomer(''); setSearchEmployee(''); setSearchBuilding('');
  };

  const filteredRows = useMemo(() => {
    const c = searchCustomer.trim().toLowerCase();
    const e = searchEmployee.trim().toLowerCase();
    const b = searchBuilding.trim().toLowerCase();
    return listRows.filter((r) => {
      if (categoryFilter && r.payment_for_key !== categoryFilter) return false;
      if (c && !(
        r.customer_name.toLowerCase().includes(c)
        || r.customer_code.toLowerCase().includes(c)
        || (r.email || '').toLowerCase().includes(c)
        || (r.mobile_number || '').toLowerCase().includes(c)
      )) return false;
      if (e && !(
        (r.assigned_employee_name || '').toLowerCase().includes(e)
        || (r.assigned_employee_code || '').toLowerCase().includes(e)
      )) return false;
      if (b && !(r.building_name || '').toLowerCase().includes(b)) return false;
      return true;
    });
  }, [listRows, categoryFilter, searchCustomer, searchEmployee, searchBuilding]);

  // ── Client-side pagination over the filtered list. ───────────────────────
  const [page, setPage] = useListPageState('page', 1);
  const [limit, setLimit] = useListPageState('limit', 50);
  // Back to page 1 when a filter changes (not when the rows reload).
  useOnChange(() => setPage(1), [categoryFilter, searchCustomer, searchEmployee, searchBuilding]);
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / limit));
  const safePage = Math.min(page, totalPages);
  const from = filteredRows.length === 0 ? 0 : (safePage - 1) * limit + 1;
  const to = Math.min(safePage * limit, filteredRows.length);
  const pagedRows = useMemo(() => filteredRows.slice((safePage - 1) * limit, safePage * limit), [filteredRows, safePage, limit]);
  const pageBtns = () => {
    const start = Math.max(1, Math.min(safePage - 2, totalPages - 4));
    const end = Math.min(totalPages, start + 4);
    const arr: number[] = [];
    for (let i = start; i <= end; i++) arr.push(i);
    return arr;
  };

  const fieldLabelStyle: React.CSSProperties = { display: 'block', fontSize: 10.5, fontWeight: 700, color: t.textSecondary, marginBottom: 5, textTransform: 'uppercase', letterSpacing: 0.3 };
  const fieldInputStyle: React.CSSProperties = {
    width: '100%', background: t.inputBg, border: `1px solid ${t.inputBorder}`, color: t.inputText,
    borderRadius: 10, padding: '9px 10px', fontSize: 12, outline: 'none',
  };

  return (
    <div className="payment-upcoming-page" style={{ fontFamily: t.fontFamily, ...cssVars }}>
      <div className="payment-upcoming-header flex items-center gap-3 mb-5">
        <div className="flex items-center justify-center rounded-xl flex-shrink-0" style={{ width: 44, height: 44, background: isDark ? 'rgba(99,102,241,0.15)' : '#eef2ff' }}>
          <MdUpcoming size={22} style={{ color: '#4f46e5' }} />
        </div>
        <div>
          <h1 style={{ fontSize: 19.5, fontWeight: 800, color: t.textPrimary, margin: 0 }}>Payment Upcoming</h1>
          </div>
        {/* Back to Payment Received — this page is opened from its
            "Payment Upcoming" toolbar button and has no sidebar entry. */}
        <button type="button" onClick={() => navigate(ROUTES.ADMIN.PAYMENT_DUES)} title="Back to Payment Dues"
          aria-label="Back to Payment Received"
          className="flex items-center justify-center rounded-xl flex-shrink-0 ml-auto"
          style={{ width: 40, height: 40, background: 'var(--brand-gradient)', border: 'none', color: '#fff', cursor: 'pointer' }}>
          <MdArrowBack size={20} />
        </button>
      </div>

      {/* ── Per-category stat boxes — every Payment For option, moved to
          the very top of the page so a glance tells you exactly what's
          coming and how much, before even looking at the table. Doubles
          as a click-to-filter, same convention as CustomerDetailsListPage's
          own clickable summary boxes: click applies that category to the
          table below and highlights the box; click it again to clear.
          Only meaningful once a range has been applied. ─────────────────── */}
      {applied && (
        <div className="payment-upcoming-stat-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 mb-5">
          {statBoxSpecs.map((spec) => (
            <StatCard key={spec.key} label={spec.label} value={rupee(spec.value)} icon={spec.icon} color={spec.color}
              bg={isDark ? 'rgba(79,70,229,0.12)' : '#eef2ff'} loading={loadingAmount || loadingList} compact
              active={categoryFilter === spec.key} onClick={() => toggleCategoryFilter(spec.key)}
              surfaceBg={t.surfaceBg} surfaceBorder={t.surfaceBorder} textPrimary={t.textPrimary} textSecondary={t.textSecondary} />
          ))}
        </div>
      )}

      {/* ── Date range + OK + single combined Total box — same look/
          behaviour as the original "Show Upcoming Payment" checkbox
          (before the per-category boxes existed). ──────────────────────── */}
      <div className="payment-upcoming-range-card rounded-2xl mb-5 p-4" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
        <div className="payment-upcoming-range-row flex items-end gap-3 flex-wrap">
          <div className="payment-upcoming-range-field">
            <label style={fieldLabelStyle}>From Date</label>
            <DateInput t={t} value={fromDate} onChange={(v) => setFromDate(v)} style={{ ...fieldInputStyle, width: 160 }} />
          </div>
          <div className="payment-upcoming-range-field">
            <label style={fieldLabelStyle}>To Date</label>
            <DateInput t={t} value={toDate} onChange={(v) => setToDate(v)} style={{ ...fieldInputStyle, width: 160 }} />
          </div>
          <button type="button" onClick={handleApply} disabled={!rangeValid || loadingAmount || loadingList}
            className="payment-upcoming-ok-btn px-6 py-2.5 rounded-xl text-sm font-semibold text-white"
            style={{ background: (!rangeValid || loadingAmount || loadingList) ? '#6b7280' : 'var(--brand-gradient)', border: 'none', cursor: (!rangeValid || loadingAmount || loadingList) ? 'not-allowed' : 'pointer' }}>
            {(loadingAmount || loadingList) ? 'Loading...' : 'OK'}
          </button>
          {applied && (
            <button type="button" onClick={handleRefresh} title="Refresh"
              className="payment-upcoming-refresh-btn flex items-center justify-center rounded-xl"
              style={{ width: 40, height: 40, background: 'var(--brand-gradient)', border: 'none', color: '#fff', cursor: 'pointer', flexShrink: 0 }}>
              <MdRefresh size={18} />
            </button>
          )}
          {applied && isAdmin && (
            <button type="button" onClick={handleExportCsv} disabled={loadingList || filteredRows.length === 0}
              className="payment-upcoming-export-btn flex items-center gap-1.5 px-3 rounded-xl text-sm font-bold"
              style={{ height: 40, background: 'var(--brand-gradient)', border: 'none', color: '#fff', whiteSpace: 'nowrap', flexShrink: 0,
                cursor: loadingList || filteredRows.length === 0 ? 'not-allowed' : 'pointer', opacity: loadingList || filteredRows.length === 0 ? 0.6 : 1 }}>
              <MdDownload size={16} /> Export CSV
            </button>
          )}
          {applied && amountResult && (
            <div className="payment-upcoming-result-box" style={{ marginLeft: 'auto' }}>
              <StatCard
                label={`Upcoming Amount — ${rangeDays} Day${rangeDays === 1 ? '' : 's'}`}
                value={rupee(amountResult.total_amount)}
                icon={MdAccountBalanceWallet} color="#4f46e5"
                bg={isDark ? 'rgba(79,70,229,0.12)' : '#eef2ff'} loading={loadingAmount} compact
                surfaceBg={t.surfaceBg} surfaceBorder={t.surfaceBorder} textPrimary={t.textPrimary} textSecondary={t.textSecondary}
              />
            </div>
          )}
        </div>
      </div>

      {/* ── 3 search fields — Customer ID/Name/Email/Mobile, Employee
          Name/Code, Building Name. Only meaningful once a range has been
          applied. ────────────────────────────────────────────────────── */}
      <div className="payment-upcoming-search-card rounded-2xl mb-5 p-4" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
        <div className="payment-upcoming-search-row grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div className="payment-upcoming-search-field relative">
            <MdSearch size={15} style={{ position: 'absolute', left: 10, top: 11, color: t.textSecondary, pointerEvents: 'none' }} />
            <input type="text" placeholder="ID, name or mobile" value={searchCustomer} onChange={(e) => setSearchCustomer(e.target.value)}
              style={{ ...fieldInputStyle, paddingLeft: 30 }} disabled={!applied} />
          </div>
          <div className="payment-upcoming-search-field relative">
            <MdSearch size={15} style={{ position: 'absolute', left: 10, top: 11, color: t.textSecondary, pointerEvents: 'none' }} />
            <input type="text" placeholder="Employee or code" value={searchEmployee} onChange={(e) => setSearchEmployee(e.target.value)}
              style={{ ...fieldInputStyle, paddingLeft: 30 }} disabled={!applied} />
          </div>
          <div className="payment-upcoming-search-field relative">
            <MdSearch size={15} style={{ position: 'absolute', left: 10, top: 11, color: t.textSecondary, pointerEvents: 'none' }} />
            <input type="text" placeholder="Building name" value={searchBuilding} onChange={(e) => setSearchBuilding(e.target.value)}
              style={{ ...fieldInputStyle, paddingLeft: 30 }} disabled={!applied} />
          </div>
          {anyFilterApplied && (
            <div className="flex items-center">
              <button
                type="button" onClick={clearAllFilters} title="Reset Filters" aria-label="Reset Filters"
                className="flex items-center justify-center rounded-full"
                style={{ width: 36, height: 36, background: 'var(--brand-gradient)', border: 'none', color: '#fff', cursor: 'pointer', flexShrink: 0 }}
              >
                <MdClose size={17} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ── Upcoming payments table — empty by default, populated only
          after the date filter (OK) has been applied. ──────────────────── */}
      <div className="payment-upcoming-table-card rounded-2xl" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
        <div className="payment-upcoming-table-scroll" style={{ overflowX: 'auto' }}>
          <table className="payment-upcoming-table master-table" style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1250 }}>
            <thead>
              <tr className="master-table-header-gradient" style={{ background: t.tableHeaderBg }}>
                {['Customer Name', 'Assigned Employee', 'Company / Project / Location', 'Building Details', 'Contact Details', 'Payment For', 'Due Date', 'Amount', 'Status'].map((h) => (
                  <th key={h} style={{ padding: '10px 12px', textAlign: 'left', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!applied ? (
                <tr><td colSpan={9} style={{ padding: 28, textAlign: 'center', color: t.textSecondary }}>
                  Select a date range above and press OK to view upcoming payments.
                </td></tr>
              ) : loadingList ? (
                <tr><td colSpan={9} style={{ padding: 28, textAlign: 'center', color: t.textSecondary }}>Loading upcoming payments...</td></tr>
              ) : filteredRows.length === 0 ? (
                <tr><td colSpan={9} style={{ padding: 28, textAlign: 'center', color: t.textSecondary }}>
                  {listRows.length === 0 ? 'No upcoming payments in the selected date range.' : 'No upcoming payments match the selected filters.'}
                </td></tr>
              ) : (
                pagedRows.map((r, i) => (
                  <tr key={`${r.customer_id}-${r.due_date}-${r.payment_for}-${i}`} className="master-table-row-hover" style={{ borderTop: `1px solid ${t.divider}` }}>
                    <td style={{ padding: '10px 12px', fontSize: 12.5, color: t.textPrimary, whiteSpace: 'nowrap' }}>
                      <div style={{ fontWeight: 600 }}>{r.customer_name}</div>
                      <div style={{ fontSize: 10.5, color: t.textSecondary, marginTop: 1 }}>{r.customer_code}</div>
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: 11.5, color: t.textPrimary, whiteSpace: 'nowrap' }}>
                      <div style={{ fontWeight: 600 }}>{r.assigned_employee_name || '—'}</div>
                      {r.assigned_employee_code && (
                        <div style={{ fontSize: 10.5, color: t.textSecondary, marginTop: 1 }}>{r.assigned_employee_code}</div>
                      )}
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: 11.5, color: t.textPrimary, whiteSpace: 'nowrap' }}>
                      <div style={{ fontWeight: 600 }}>{r.company_name || '—'}</div>
                      {(r.project_name || r.location) && (
                        <div style={{ fontSize: 10.5, color: t.textSecondary, marginTop: 1 }}>
                          {r.project_name || ''}{r.project_name && r.location ? ' • ' : ''}{r.location || ''}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: 11.5, color: t.textPrimary, whiteSpace: 'nowrap' }}>
                      <div style={{ fontWeight: 600 }}>{r.building_name || '—'}</div>
                      {(r.wing_name || r.flat_no) && (
                        <div style={{ fontSize: 10.5, color: t.textSecondary, marginTop: 1 }}>
                          {r.wing_name ? `${wingLabel(r.wing_name)}` : ''}{r.wing_name && r.flat_no ? ' - ' : ''}{r.flat_no ? `Flat ${r.flat_no}` : ''}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: 11.5, color: t.textPrimary }}>
                      <div>{r.email || '—'}</div>
                      <div style={{ fontSize: 10.5, color: t.textSecondary, marginTop: 1 }}>{r.mobile_number || '—'}</div>
                    </td>
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                      <span style={{
                        display: 'inline-block', padding: '3px 9px', borderRadius: 999,
                        fontSize: 10.5, fontWeight: 700, color: '#fff', background: PAYMENT_FOR_KEY_META[r.payment_for_key].color,
                      }}>
                        {PAYMENT_FOR_KEY_META[r.payment_for_key].label}
                      </span>
                      {/* The exact schedule line (e.g. "12th EMI") only adds
                          information for EMI rows — every one-time type
                          (Booking/Remaining Booking/Possession/Booster) has
                          r.payment_for set to the SAME text as the badge
                          above, which just repeated it a second time. */}
                      {r.payment_for !== PAYMENT_FOR_KEY_META[r.payment_for_key].label && (
                        <div style={{ fontSize: 10.5, color: t.textSecondary, marginTop: 3 }}>{r.payment_for}</div>
                      )}
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: 11.5, color: t.textPrimary, whiteSpace: 'nowrap' }}>
                      <div className="flex items-center gap-1.5">
                        <MdEvent size={13} style={{ color: t.textSecondary }} />
                        {formatDate(r.due_date)}
                      </div>
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: 12.5, fontWeight: 700, color: t.textPrimary, whiteSpace: 'nowrap' }}>{rupee(r.amount)}</td>
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                      <span style={{
                        display: 'inline-block', padding: '3px 10px', borderRadius: 999,
                        fontSize: 10.5, fontWeight: 700, color: '#fff', background: '#4f46e5',
                      }}>
                        Upcoming
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {applied && filteredRows.length > 0 && (
          <PaginationFooter t={t} limit={limit} setLimit={setLimit} setPage={setPage} safePage={safePage} totalPages={totalPages} from={from} to={to} total={filteredRows.length} pageBtns={pageBtns} />
        )}
      </div>
    </div>
  );
};

export default PaymentUpcomingPage;
