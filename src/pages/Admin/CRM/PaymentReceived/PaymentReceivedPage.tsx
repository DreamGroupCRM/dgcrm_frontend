// ==========================================
// DREAM GROUP CRM - PAYMENT RECEIVED PAGE
// ==========================================
// V_24.0 — Payment Approval is merged into this page (its separate page
// and tab are gone). The table shows ALL payments by default; the centered
// All / Approved / UnApproved buttons on the toolbar row narrow it (each
// shows its live count for the current filters/search). UnApproved = rows
// submitted from Payment Dues that no admin has approved yet. An admin
// approves one row from its three-dot menu, or ticks several and clicks
// "Approve Selected" — approved rows then move to Approved. The search box
// matches anything shown in the table (see findPaymentList's search). Nothing
// about is_approved's effect on due/EMI/remaining-balance math changed.
//
// Full redesign per the attached legacy-style reference screenshot:
// admin-only top stat boxes (Total Flat Sold/Amount Received/Pending
// Amount — GET /payments/received-summary), per-category totals in the
// table's footer row, a
// filter/reset panel mirroring Payment Approvals' own (same fields minus
// Payment For, in 2 rows not 3), and a table whose shape matches Payment
// Approvals' (checkbox + Actions first) with View Receipt/Download
// Receipt/Delete instead of View/Approve/Delete.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { emiCoverageTooltip, emiDateText } from '../../../../utils/emiMonths';
import { HoverTip } from '../../../../components/common/HoverTip';
import { MultiSelectChips } from '../../../../components/common/MultiSelectChips';
import { AccordionSection } from '../../../../components/common/Accordion';
import { toast } from '@/utils/toast';
import {
  MdPayments, MdRefresh, MdSearch, MdDownload, MdClose, MdKeyboardArrowDown,
  MdFilterAlt, MdVisibility, MdDelete,
  MdCheck, MdCheckCircle, MdMoreVert, MdHourglassEmpty, MdEventBusy,
  MdHomeWork, MdPendingActions, MdHistory, MdInsights, MdCompareArrows } from 'react-icons/md';

import { useAppDispatch, useAppSelector } from '../../../../hooks';
import { useDebouncedValue } from '../../../../hooks/useDebouncedValue';
import { setPageTitle } from '../../../../redux/slices/uiSlice';
import { AppTheme } from '../../../../styles/theme';
import CustomerPaymentHistoryModal from '../../../../components/common/CustomerPaymentHistoryModal';
import { DeleteRequestedTag } from '../../../../components/common/PaymentHistoryTable';
import { useAppearanceTokens } from '../../../../styles/appearanceTokens';
import { useInfiniteScroll } from '../../../../hooks/useInfiniteScroll';
import { RowActionMenu, useRowActionMenu } from '../../../../components/common/RowActionMenu';
import { PaymentReceiptViewModal } from '../../../../components/common/PaymentReceiptViewModal';
import {
  fetchPaymentList, PaymentListRow,
  fetchPaymentCategorySummary, PaymentCategorySummary, fetchPaymentReceipt, deletePayment,
  fetchPaymentReceivedSummary, PaymentReceivedSummary,
  approvePayment, bulkApprovePayments,
} from '../../../../services/paymentService';
import { FetchBuildingList, ViewBuilding } from '../../../../services/buildingService';
import { FetchEmployeeDetails } from '../../../../services/employeeDetailsService';
import { fetchEmployeeIdsWithArea } from '../../../../services/accessService';
import { companyService } from '../../../../services/companyService';
import { FetchBankAccount } from '../../../../services/bankAccountService';
import { exportPaymentReceiptPdf } from '../Customer-Details/paymentPdfExport.lazy';
import JointOwnerBadge from '../../../../components/common/JointOwnerBadge';
import CustomerCodeBadge from '../../../../components/common/CustomerCodeBadge';
import ReconcileModal from './ReconcileModal';
import { Building, PaymentReceipt } from '../../../../types/index';
import { showAlert, wingLabel, unitShort } from '../../../../utils';
import './PaymentReceived.css';
import { useRoleBasePath } from '../../../../hooks/useRoleBasePath';
import { serverToday, toYmd, employeeReceivedMinYmd } from '../../../../utils/serverTime';
import { BackdatedDot } from '../../../../components/common/BackdatedDot';
import { ReceiptEmailSwitch } from '../../../../components/common/ReceiptEmailSwitch';
import { ReceiptsStartControl } from '../../../../components/common/ReceiptsStartControl';
import { DataScope, setDataScope } from '../../../../utils/dataScope';
import DateInput from '../../../../components/common/DateInput';
import { useAccessProfile } from '../../../../hooks/useAccessProfile';
import { usePendingRequests, RequestReviewModal, PendingRequestsList } from '../../../../components/approvals/RequestReview';
import { ChangeRequestRow } from '../../../../services/changeRequestsService';

type Theme = AppTheme;

const rupee = (n: number): string => `₹ ${(n || 0).toLocaleString('en-IN')}`;

const formatDMY = (iso: string | null | undefined): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};


// V_24.0 — full Payment Type labels, matching Payment Due's own
// PAYMENT_FOR_KEY_META exactly (kept as a local duplicate rather than a
// shared import — same per-page convention as FilterSelect above). EMI is
// split into "EMI Before"/"EMI After" using is_after_possession_emi
// (V_24.0 — now returned by GET /payments), the same flag Payment Due's
// virtual due-item rows use for their own identical split.
const PAYMENT_TYPE_LABEL: Record<string, string> = {
  BookingAmount: 'Booking Amount', PayAfterbooking: 'Remaining Booking Amount',
  PossessionAmount: 'Possession Amount', AnnualAmount: 'Booster Before', AnnualAmount1: 'Booster After',
};
const paymentTypeLabel = (r: { payment_type: string; is_after_possession_emi: boolean }): string => {
  if (r.payment_type === 'EMIAmount') return r.is_after_possession_emi ? 'EMI After' : 'EMI Before';
  return PAYMENT_TYPE_LABEL[r.payment_type] || r.payment_type;
};

// V_31.0 — a Multiple Payment row: every Payment Type paid in that one
// entry. A single payment has no parts.
type GroupPart = { payment_type: string; payment_tag: string | null; is_after_possession_emi: boolean; amount: number; emi_months?: { date: string | null; applied: number; installment: number; completes: boolean }[] };
const partLabel = (p: GroupPart): string => (p.payment_tag === 'Extra Pay' ? 'Extra Pay' : paymentTypeLabel(p));
const partsOf = (r: { group_items?: GroupPart[] }): GroupPart[] => ((r.group_items?.length ?? 0) > 1 ? r.group_items! : []);
const rowTypeText = (r: { payment_type: string; is_after_possession_emi: boolean; payment_tag: string | null; group_items?: GroupPart[] }): string =>
  partsOf(r).length ? partsOf(r).map((p) => `${partLabel(p)} ${p.amount}`).join(' + ') : (r.payment_tag === 'Extra Pay' ? 'Extra Pay' : paymentTypeLabel(r));
const rowEmiMonths = <T extends { emi_months?: GroupPart['emi_months']; group_items?: GroupPart[] }>(r: T) =>
  (partsOf(r).length ? partsOf(r).flatMap((p) => p.emi_months ?? []) : r.emi_months ?? []);

// Totals footer row background — a fixed dark shade (not the lighter
// header gradient) so the bold white totals read clearly in every theme.
const TOTALS_ROW_BG = '#0b3b3c';
// Client review (#11) — compact rows (one line each) and the status dots.
const CELL_PAD = '5px 8px';
const STATUS_DOT = { approved: '#16a34a', pending: '#dc2626' } as const;
/** Status column width: the header's select-all box + "Status" fit centred. */
const STATUS_COL_W = 70;
/** An UnApproved payment ticked for "Approve Selected": the same green tick (owner's choice — only green and red). */
const STATUS_SELECTED = STATUS_DOT.approved;

/** Client review — "+3" after the first Payment Date, as a small round badge. */
const MoreBadge: React.FC<{ n: number }> = ({ n }) => (
  <span aria-label={`${n} more`} style={{
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 20, height: 20, padding: '0 5px',
    marginLeft: 5, borderRadius: 999, background: '#dbeafe', color: '#1d4ed8', fontSize: 10.5, fontWeight: 800, verticalAlign: 'middle',
  }}>+{n}</span>
);

/** Client review — Status as an icon: green tick = Approved, red X = UnApproved. */
const StatusMark: React.FC<{ approved: boolean; size?: number }> = ({ approved, size = 20 }) => (approved
  ? <MdCheck size={size} color={STATUS_DOT.approved} style={{ display: 'block' }} aria-hidden="true" />
  : <MdClose size={size} color={STATUS_DOT.pending} style={{ display: 'block' }} aria-hidden="true" />);

// Rows fetched per lazy-load batch (initial view and each scroll step).
const PAYMENT_BATCH_SIZE = 100;

const MODE_OF_PAYMENT_OPTIONS = ['Cash', 'Cheque', 'Online', 'Other'];

const DATE_RANGE_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: '--Select Range--' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'this_month', label: 'This Month' },
  { value: 'last_week', label: 'Last Week' },
  { value: 'last_15_days', label: 'Last 15 Days' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'last_financial_year', label: 'Last Financial Year' },
];


// Keeps the previous filters object when nothing in it really changed.
const sameFilters = <T extends object>(prev: T, next: T): T => {
  const clean = (o: object) => JSON.stringify(Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '').sort()));
  return clean(prev) === clean(next) ? prev : next;
};

// The element that scrolls this page (the app's main area, else the window).
const scrollParentOf = (el: HTMLElement | null): HTMLElement | null => {
  for (let n = el?.parentElement ?? null; n; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) return n;
  }
  return (document.scrollingElement as HTMLElement | null);
};

// Returns the [from, to] Received Date range for a Date Range preset.
// last_month = the full previous calendar month (e.g. on 24 Sep: 1 Aug–31 Aug).
// last_financial_year = the previous Apr–Mar Indian FY (e.g. on 24 Sep 2026:
// 1 Apr 2025–31 Mar 2026; on 10 Feb 2026: 1 Apr 2024–31 Mar 2025).
const dateRangeForPreset = (preset: string, today: Date = serverToday()): [string, string] => {
  const y = today.getFullYear();
  const m = today.getMonth();
  const d = today.getDate();
  switch (preset) {
    case 'today': return [toYmd(today), toYmd(today)];
    case 'yesterday': { const t = new Date(y, m, d - 1); return [toYmd(t), toYmd(t)]; }
    case 'last_week': return [toYmd(new Date(y, m, d - 7)), toYmd(today)];
    // Client review — 1st of the current month to today.
    case 'this_month': return [toYmd(new Date(y, m, 1)), toYmd(today)];
    case 'last_15_days': return [toYmd(new Date(y, m, d - 15)), toYmd(today)];
    case 'last_month': return [toYmd(new Date(y, m - 1, 1)), toYmd(new Date(y, m, 0))];
    case 'last_financial_year': {
      const currentFyStartYear = m >= 3 ? y : y - 1;
      return [toYmd(new Date(currentFyStartYear - 1, 3, 1)), toYmd(new Date(currentFyStartYear, 2, 31))];
    }
    default: return ['', ''];
  }
};

// ── Plain <select>-backed dropdown — used for every filter here (all of
// them are short, known lists; no need for the type-to-filter
// SearchableSelect pattern other pages use for long customer/company
// lists). Same component Payment Approvals uses. ─────────────────────────
const FilterSelect: React.FC<{
  t: Theme; label: string; value: string; onChange: (v: string) => void;
  options: { value: string; label: string }[]; placeholder?: string; disabled?: boolean;
}> = ({ t, label, value, onChange, options, placeholder, disabled }) => (
  <div>
    <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, color: t.textSecondary, marginBottom: 5, textTransform: 'uppercase', letterSpacing: 0.3 }}>{label}</label>
    <div className="relative">
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}
        style={{
          width: '100%', appearance: 'none', background: disabled ? t.insetBg : t.inputBg, border: `1px solid ${t.inputBorder}`,
          color: t.inputText, borderRadius: 10, padding: '9px 30px 9px 10px', fontSize: 12, outline: 'none',
          cursor: disabled ? 'not-allowed' : 'pointer',
        }}>
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <MdKeyboardArrowDown size={16} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', color: t.textSecondary, pointerEvents: 'none' }} />
    </div>
  </div>
);

// V_24.0 — which rows the table shows: every payment, only approved, or
// only unapproved (is_approved = false). Maps onto GET /payments' own
// `approval` param ('all' just omits it).
type ApprovalView = 'all' | 'approved' | 'pending';
const APPROVAL_VIEWS: { key: ApprovalView; label: string; color: string }[] = [
  { key: 'all', label: 'All', color: '#2563eb' },
  { key: 'approved', label: 'Approved', color: '#15803d' },
  { key: 'pending', label: 'UnApproved', color: '#b45309' },
];
// V_31.0 — Payment Type filter; same split as the totals footer row.
const PAYMENT_CATEGORY_OPTIONS = [
  { value: 'emi_before', label: 'EMI Before' }, { value: 'emi_after', label: 'EMI After' }, { value: 'extra_pay', label: 'Extra Pay' },
  { value: 'booking', label: 'Booking Amount' }, { value: 'pay_after_booking', label: 'Remaining Booking' }, { value: 'possession', label: 'Possession' },
  { value: 'booster_before', label: 'Booster Before' }, { value: 'booster_after', label: 'Booster After' },
];
const approvalParam = (v: ApprovalView): 'approved' | 'pending' | undefined => (v === 'all' ? undefined : v);

// ── Totals bar (EMI Before … Total) ─────────────────────────────────────
// Always ONE line with every entry visible and no horizontal scrollbar.
// Each entry is only as wide as its label + amount; spare width is spread
// between them. If the entries don't fit at 13px (a narrow screen or very
// large amounts), the font steps down until they do (min 8px); it's
// re-checked whenever the bar resizes or the amounts change.
const TotalsBar: React.FC<{ items: { key: string; label: string; value: string; grand?: boolean }[] }> = ({ items }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [fontPx, setFontPx] = useState(13);
  const signature = items.map((i) => i.value).join('|');
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      let size = 13;
      el.style.fontSize = `${size}px`;
      while (el.scrollWidth > el.clientWidth + 1 && size > 8) {
        size -= 0.5;
        el.style.fontSize = `${size}px`;
      }
      setFontPx(size);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [signature]);
  return (
    <div ref={ref} className="pr-totals-row" style={{ background: TOTALS_ROW_BG, color: '#fff', fontSize: fontPx }}>
      {items.map((i) => (
        <div key={i.key} className={i.grand ? 'pr-totals-item pr-totals-grand' : 'pr-totals-item'}>
          <span className="pr-totals-label">{i.label}:</span>
          <span>{i.value}</span>
        </div>
      ))}
    </div>
  );
};

const PaymentReceivedPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const [historyFor, setHistoryFor] = useState<{ id: number | string; name: string; code?: string | null; unit?: string } | null>(null);
  const { isDark, t, cssVars } = useAppearanceTokens();
  // Client review (#16) — CSV/Excel reconciliation popup.
  const [showReconcile, setShowReconcile] = useState(false);
  // Client review (#11) — Multiple Payment rows opened with their +N.
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const toggleExpanded = (id: string) => setExpandedIds((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const paths = useRoleBasePath();
  // V_25.0 — a Head (set-up department) may request deleting a team payment.
  const { profile: access } = useAccessProfile();
  // V_26.0 — Admin decides a Head's payment delete requests on this page.
  const deleteRequests = usePendingRequests('payment', paths.isAdmin, (r) => r.action === 'delete');
  const [showRequests, setShowRequests] = useState(false);
  const [reviewRow, setReviewRow] = useState<ChangeRequestRow | null>(null);
  // V_26.0 — a non-Admin's Payment Received reaches back to the same date
  // two months ago (enforced server-side); the date filter stops there too.
  const receivedMinYmd = paths.isAdmin ? undefined : employeeReceivedMinYmd();
  const canRequestDelete = !paths.isAdmin && Boolean(access && !access.legacy && access.head_of.length > 0);
  const [approvalView, setApprovalView] = useState<ApprovalView>('all');
  const [approvalCounts, setApprovalCounts] = useState<{ approved: number; pending: number } | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [bulkApproving, setBulkApproving] = useState(false);

  const [rows, setRows] = useState<PaymentListRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [exportingCsv, setExportingCsv] = useState(false);

  // ── Row actions three-dot menu — see components/common/RowActionMenu. ──
  const rowMenu = useRowActionMenu<string>();

  // ── Per-category totals (EMI Before/After, Booking, Remaining Booking,
  // Possession, Booster Before/After, grand Total) — shown in the table's
  // footer row, not as top boxes. fetchCategorySummary is defined further
  // down since it depends on appliedFilters. ──────────────────────────────
  const [categorySummary, setCategorySummary] = useState<PaymentCategorySummary | null>(null);
  const [categorySummaryError, setCategorySummaryError] = useState(false);

  // ── Admin-only top boxes: Total Flat Sold / Total Amount Received / Total
  // Pending Amount. Company-wide figures, not affected by the filters; the
  // backend route is requireAdmin too, so an employee never fetches them. ──
  const [receivedSummary, setReceivedSummary] = useState<PaymentReceivedSummary | null>(null);
  const [receivedSummaryError, setReceivedSummaryError] = useState(false);
  // V_26.0 — the top boxes are Admin only (company-wide).
  const fetchReceivedSummary = useCallback(async () => {
    if (!paths.isAdmin) return;
    setReceivedSummaryError(false);
    try {
      setReceivedSummary(await fetchPaymentReceivedSummary());
    } catch {
      setReceivedSummaryError(true);
    }
  }, [paths.isAdmin]);
  useEffect(() => { fetchReceivedSummary(); }, [fetchReceivedSummary]);

  // ── Filter panel data sources ────────────────────────────────────────
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [employeeNameOptions, setEmployeeNameOptions] = useState<string[]>([]);
  const [companyNameOptions, setCompanyNameOptions] = useState<string[]>([]);

  useEffect(() => { dispatch(setPageTitle('Payment Received')); }, [dispatch]);

  useEffect(() => {
    (async () => {
      try {
        const res = await FetchBuildingList(1, 1000);
        if (res.success) setBuildings(res.rows ?? []);
      } catch { /* filter just stays empty if this fails */ }
    })();
    // V_26.0 — Received By: Admin picks from every employee; an employee's
    // list is set below from their own name and team.
    if (paths.isAdmin) (async () => {
      try {
        // V_29.0 — only employees who can record payments (Customer Details
        // or Payment Dues, i.e. Recovery); everyone if that list fails.
        const [res, canCollect] = await Promise.all([
          FetchEmployeeDetails(1, 1000, undefined, true),
          Promise.all([fetchEmployeeIdsWithArea('customers'), fetchEmployeeIdsWithArea('payment_dues')])
            .then(([a, b]) => new Set([...a, ...b])).catch(() => null),
        ]);
        if (res.success) setEmployeeNameOptions(Array.from(new Set((res.rows ?? [])
          .filter((e) => !canCollect || canCollect.has(String(e.id)))
          .map((e) => [e.first_name, e.last_name].filter(Boolean).join(' ')))));
      } catch { /* filter just stays empty if this fails */ }
    })();
    (async () => {
      try {
        const res = await companyService.FetchCompanyList(1, 1000);
        if (res.success) setCompanyNameOptions(Array.from(new Set((res.rows ?? []).map((c: { name: string }) => c.name))));
      } catch { /* filter just stays empty if this fails */ }
    })();
    (async () => {
      try {
        const res = await FetchBankAccount(1, 500);
        if (res.success) setBankFilterOptions([
          ...(res.rows ?? []).map((b) => ({
            value: String(b.id),
            label: [b.name, b.account_number ? String(b.account_number).replace(/\s+/g, '').slice(-4) : ''].filter(Boolean).join(' – '), // "Kotak Bank – 2145"
          })),
          { value: 'none', label: 'Not recorded (older payments)' },
        ]);
      } catch { /* filter just stays empty if this fails */ }
    })();
  }, [dispatch, paths.isAdmin]);

  // V_26.0 — an Executive: only their own name; a Head: theirs and their
  // team's (the people whose customers they see).
  const authUser = useAppSelector((st) => st.auth.user);
  useEffect(() => {
    if (paths.isAdmin || !access) return;
    const me = [authUser?.first_name, authUser?.last_name].filter(Boolean).join(' ').trim();
    const team = access.head_of.length > 0 ? access.customer_team.map((m) => m.name.trim()) : [];
    setEmployeeNameOptions(Array.from(new Set([me, ...team].filter(Boolean))));
  }, [paths.isAdmin, access, authUser]);

  // ── Draft filter fields — bound to the panel's own inputs, only take
  // effect when "Filter" is clicked. "Reset" clears both the draft fields
  // and whatever's applied. Same button-driven pattern as Payment
  // Approvals' own filter panel. ───────────────────────────────────────
  const [draftReceivedBy, setDraftReceivedBy] = useState('');
  const [draftProjectName, setDraftProjectName] = useState('');
  // V_31.0 — several buildings at once (ids), selectable without first
  // picking a Company/Project.
  const [draftBuildingIds, setDraftBuildingIds] = useState<string[]>([]);
  // V_31.0 — Summary Totals / Filters accordions, each remembered on its own.
  const [openSections, setOpenSections] = useState<Record<'summary' | 'filters', boolean>>(() => {
    try { return { summary: true, filters: true, ...JSON.parse(localStorage.getItem('pr.sections') || '{}') }; } catch { return { summary: true, filters: true }; }
  });
  const summaryOpen = openSections.summary, filtersOpen = openSections.filters;
  const toggleSection = (k: 'summary' | 'filters') => setOpenSections((prev) => {
    const next = { ...prev, [k]: !prev[k] };
    try { localStorage.setItem('pr.sections', JSON.stringify(next)); } catch { /* ignore */ }
    return next;
  });
  const [draftPaymentCategory, setDraftPaymentCategory] = useState('');
  const [draftWingName, setDraftWingName] = useState('');
  const [draftFlatNo, setDraftFlatNo] = useState('');
  const [draftMode, setDraftMode] = useState('');
  const [draftCompany, setDraftCompany] = useState('');
  // V_29.0 — bank account the payment was received in.
  const [draftBank, setDraftBank] = useState('');
  const [bankFilterOptions, setBankFilterOptions] = useState<{ value: string; label: string }[]>([]);
  const [draftDateRange, setDraftDateRange] = useState('');
  const [draftFromDate, setDraftFromDate] = useState('');
  const [draftToDate, setDraftToDate] = useState('');

  // V_24.0 — Company -> Project -> Building strict cascade. Company here is
  // Building.business_company_name (the real Company Master link — see
  // Building.entity.ts), same source `buildings` already carries for every
  // row. Project stays disabled until a Company is picked and only ever
  // lists projects among THAT company's buildings; Building stays disabled
  // until a Project is picked, same as before, now also scoped to the
  // selected Company so two companies reusing the same free-text project
  // name can never leak buildings across each other.
  const projectNameOptions = useMemo(
    () => Array.from(new Set(
      buildings
        .filter((b) => b.is_active && b.project_name && (!draftCompany || b.business_company_name === draftCompany))
        .map((b) => b.project_name)
    )),
    [buildings, draftCompany]
  );
  // V_31.0 — every building is selectable; Company / Project, when picked,
  // only narrow the list.
  const buildingOptionsForProject = useMemo(
    () => buildings.filter((b) => b.is_active && (!draftProjectName || b.project_name === draftProjectName)
      && (!draftCompany || b.business_company_name === draftCompany)),
    [buildings, draftProjectName, draftCompany]
  );
  // Buildings no longer in the narrowed list drop out of the selection.
  useEffect(() => {
    setDraftBuildingIds((prev) => {
      const allowed = new Set(buildingOptionsForProject.map((b) => String(b.id)));
      const next = prev.filter((id) => allowed.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [buildingOptionsForProject]);
  // Changing Company clears Project/Building/Wing/Flat — a stale Project
  // from a different company would otherwise silently stay selected and
  // keep filtering by it even though it's no longer visible in the (now
  // company-scoped) dropdown.
  const handleCompanyChange = (v: string) => { setDraftCompany(v); setDraftProjectName(''); setDraftWingName(''); setDraftFlatNo(''); };
  // Changing Project clears Building (and everything below it) — a stale
  // Building from a different project would otherwise silently stay
  // selected and keep filtering by it even though it's no longer visible
  // in the (now project-scoped) dropdown.
  const handleProjectChange = (v: string) => { setDraftProjectName(v); setDraftWingName(''); setDraftFlatNo(''); };

  // Wing / Flat narrow ONE building — only offered when exactly one is picked.
  const selectedBuilding = useMemo(
    () => (draftBuildingIds.length === 1 ? buildings.find((b) => String(b.id) === draftBuildingIds[0]) : undefined),
    [buildings, draftBuildingIds],
  );
  const [buildingDetail, setBuildingDetail] = useState<Building | null>(null);
  useEffect(() => {
    if (!selectedBuilding) { setBuildingDetail(null); return; }
    let cancelled = false;
    (async () => {
      try {
        const res = await ViewBuilding(selectedBuilding.id);
        if (!cancelled && res.success) setBuildingDetail(res.data);
      } catch { /* Wing/Flat just stay empty if this fails */ }
    })();
    return () => { cancelled = true; };
  }, [selectedBuilding?.id]);

  const wingOptions = useMemo(() => (buildingDetail ? Array.from(new Set(buildingDetail.wings.map((w) => w.name))) : []), [buildingDetail]);
  const selectedWing = useMemo(() => buildingDetail?.wings.find((w) => w.name === draftWingName), [buildingDetail, draftWingName]);
  const flatsInScope = useMemo(() => selectedWing?.floors.flatMap((f) => f.flats) ?? [], [selectedWing]);

  // Changing Building/Wing clears whatever was picked at the level(s)
  // below it — a stale Wing/Flat from a different building would
  // otherwise silently stay selected.
  const handleBuildingChange = (ids: string[]) => { setDraftBuildingIds(ids); setDraftWingName(''); setDraftFlatNo(''); };
  const handleWingChange = (v: string) => { setDraftWingName(v); setDraftFlatNo(''); };

  // V_23.0 — picking a Date Range preset (Today/Yesterday/Last Week/Last
  // Month, etc.) now applies immediately, instead of only updating the
  // draft From/To fields and waiting for a "Filter" click: it commits
  // straight into appliedFilters, so both the table and its totals footer
  // row update together the moment a preset is chosen. Manual
  // From/To typing is unaffected — that still only takes effect on
  // "Filter", same as every other field in this panel.
  const applyDateRangePreset = (preset: string) => {
    setDraftDateRange(preset);
    const [from, to] = dateRangeForPreset(preset);
    setDraftFromDate(from);
    setDraftToDate(to);
    setAppliedFilters((prev) => ({ ...prev, date_from: from || undefined, date_to: to || undefined }));
  };

  // ── Applied filters — what the table actually queries by. ────────────
  interface AppliedFilters {
    received_by?: string; building_ids?: string; payment_category?: string; wing_id?: string; flat_id?: string;
    mode_of_payment?: string; company?: string; date_from?: string; date_to?: string; search?: string; bank_id?: string;
  }
  const [appliedFilters, setAppliedFilters] = useState<AppliedFilters>({});

  // ── Search across all table data — a standalone, live field on the
  // toolbar row, independent of the Filter/Reset panel above. The backend
  // matches receipt no., customer name/ID, building/wing/flat, payment
  // type/method, amount, dates, company and received by. Debounced so it
  // doesn't fire a request on every keystroke. ────────────────────────────
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 400);
  useEffect(() => {
    // Same object back when the search didn't change (e.g. on first load),
    // so the list isn't fetched twice.
    setAppliedFilters((prev) => {
      const search = debouncedSearch.trim() || undefined;
      return prev.search === search ? prev : { ...prev, search };
    });
  }, [debouncedSearch]);

  // ── Lazy loading, no pagination: the first 100 matching rows load, then
  // each scroll near the bottom fetches the next 100 from the server and
  // appends them (useInfiniteScroll prefetches ~800px early). Only what's
  // been scrolled to is ever fetched. `requestSeq` drops any response that
  // arrives after the filters/view changed, so rows never mix. ──────────
  const requestSeq = useRef(0);
  const tableCardRef = useRef<HTMLDivElement>(null);
  const keepScroll = useRef<{ el: HTMLElement; top: number } | null>(null);
  const rowsRef = useRef<PaymentListRow[]>([]);
  rowsRef.current = rows;
  // Client review — Building Details column sort (A→Z / Z→A / off), on the whole list.
  const [buildingSort, setBuildingSort] = useState<'' | 'building_asc' | 'building_desc' | 'received_asc' | 'received_desc'>('');
  const listFilters = useMemo(() => ({ ...appliedFilters, approval: approvalParam(approvalView), sort: buildingSort || undefined }), [appliedFilters, approvalView, buildingSort]);

  // Loads rows from the top. `count` is rounded up to whole batches so the
  // next scroll batch lines up with the server's page/limit offsets.
  const loadFromTop = useCallback(async (count: number, silent: boolean) => {
    const seq = ++requestSeq.current;
    const batches = Math.max(1, Math.ceil(count / PAYMENT_BATCH_SIZE));
    if (!silent) setLoading(true);
    setLoadingMore(false);
    try {
      const res = await fetchPaymentList(1, batches * PAYMENT_BATCH_SIZE, listFilters);
      if (seq !== requestSeq.current) return;
      if (res.success) { setRows(res.rows); setTotal(res.total); }
      else toast.error('Failed to fetch payments.');
    } catch {
      if (seq === requestSeq.current) toast.error('Failed to fetch payments. Please try again.');
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [listFilters]);

  // Filters/view changed → start again from the first 100, clear selection.
  useEffect(() => {
    setSelectedIds(new Set());
    loadFromTop(PAYMENT_BATCH_SIZE, false);
  }, [loadFromTop]);

  // Refresh after approve/delete/refresh button — reloads as many rows as
  // are already loaded, without blanking the table or losing scroll place.
  const fetchRows = useCallback(() => loadFromTop(Math.max(PAYMENT_BATCH_SIZE, rowsRef.current.length), true), [loadFromTop]);

  const hasMoreRows = rows.length < total;
  const loadMoreRows = useCallback(async () => {
    const loaded = rowsRef.current.length;
    if (loadingMore || loaded === 0 || loaded % PAYMENT_BATCH_SIZE !== 0) return;
    const seq = requestSeq.current;
    setLoadingMore(true);
    try {
      const res = await fetchPaymentList(loaded / PAYMENT_BATCH_SIZE + 1, PAYMENT_BATCH_SIZE, listFilters);
      if (seq !== requestSeq.current || !res.success) return;
      // Client review — the screen must stay where the user is while the
      // next rows are added below (restored after render if anything moved it).
      const scroller = scrollParentOf(tableCardRef.current);
      keepScroll.current = scroller ? { el: scroller, top: scroller.scrollTop } : null;
      setRows((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        return [...prev, ...res.rows.filter((r) => !seen.has(r.id))];
      });
      setTotal(res.total);
    } catch {
      if (seq === requestSeq.current) toast.error('Failed to load more payments.');
    } finally {
      if (seq === requestSeq.current) setLoadingMore(false);
    }
  }, [loadingMore, listFilters]);
  useLayoutEffect(() => {
    const k = keepScroll.current;
    keepScroll.current = null;
    if (k && k.el.scrollTop < k.top) k.el.scrollTop = k.top;
  }, [rows]);
  const lazyLoadSentinelRef = useInfiniteScroll({
    hasMore: hasMoreRows, loading: loading || loadingMore, onLoadMore: loadMoreRows, itemCount: rows.length,
  });
  // Client review (#15) — the rows not loaded yet keep their room below the
  // loaded ones (an empty block about as tall as they will be), so the page
  // is already its full length and the scrollbar no longer jumps up each
  // time the next 100 are added. Loading still starts as that block nears
  // the screen; it shrinks as rows arrive.
  const avgRowHeight = useRef(46);
  useLayoutEffect(() => {
    const body = tableCardRef.current?.querySelector('tbody');
    if (!body || rows.length === 0) return;
    let h = 0; let n = 0;
    body.querySelectorAll<HTMLTableRowElement>('tr[data-row]').forEach((tr) => { h += tr.offsetHeight; n++; });
    if (n > 0 && h > 0) avgRowHeight.current = h / n;
  }, [rows]);
  const pendingRowsHeight = hasMoreRows ? Math.min(3_000_000, Math.round((total - rows.length) * avgRowHeight.current)) : 0;

  // Counts shown inside the Approved/UnApproved buttons (All = their sum).
  // Same filters/search as the table, so the badges always describe what
  // clicking the button would show. limit=1 — only `total` is needed.
  const fetchApprovalCounts = useCallback(async () => {
    try {
      const [ap, pe] = await Promise.all([
        fetchPaymentList(1, 1, { ...appliedFilters, approval: 'approved' }),
        fetchPaymentList(1, 1, { ...appliedFilters, approval: 'pending' }),
      ]);
      setApprovalCounts({ approved: ap.total ?? 0, pending: pe.total ?? 0 });
    } catch {
      setApprovalCounts(null);
    }
  }, [appliedFilters]);
  useEffect(() => { fetchApprovalCounts(); }, [fetchApprovalCounts]);

  // Same appliedFilters object fetchRows queries by (minus page/limit,
  // which an aggregate has no use for) — this is what guarantees the 8 stat
  // boxes and the table below always match: whatever date range/building/
  // etc. is currently applied, both this and fetchRows query it identically.
  const fetchCategorySummary = useCallback(async () => {
    setCategorySummaryError(false);
    try {
      setCategorySummary(await fetchPaymentCategorySummary({ ...appliedFilters, approval: approvalParam(approvalView) }));
    } catch {
      setCategorySummaryError(true);
    }
  }, [appliedFilters, approvalView]);

  useEffect(() => { fetchCategorySummary(); }, [fetchCategorySummary]);
  // Drop selected ids that are no longer in the list (deleted/filtered out).
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const ids = new Set(rows.map((r) => r.id));
      const next = new Set(Array.from(prev).filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [rows]);

  // Client review — no Filter button: any change in the panel applies at
  // once (Reset still clears it). Same object back when nothing changed, so
  // the list isn't fetched again for nothing.
  const handleFilter = () => {
    const flat = flatsInScope.find((f) => f.flat_no === draftFlatNo);
    setAppliedFilters((prev) => sameFilters(prev, {
      received_by: draftReceivedBy || undefined,
      building_ids: draftBuildingIds.length ? draftBuildingIds.join(',') : undefined,
      payment_category: draftPaymentCategory || undefined,
      wing_id: selectedWing?.id,
      flat_id: flat?.id,
      mode_of_payment: draftMode || undefined,
      company: draftCompany || undefined,
      bank_id: draftBank || undefined,
      date_from: draftFromDate || undefined,
      date_to: draftToDate || undefined,
      search: prev.search,
    }));
  };
  useEffect(() => { handleFilter(); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draftReceivedBy, draftBuildingIds, draftPaymentCategory, selectedWing?.id, draftFlatNo, flatsInScope, draftMode, draftCompany, draftBank, draftFromDate, draftToDate]);

  // Client review — how many panel filters are in force (shown on the Filters title).
  const activeFilterCount = Object.entries(appliedFilters).filter(([k, v]) => k !== 'search' && v != null && v !== '' && !(k === 'date_to' && appliedFilters.date_from)).length;

  const handleResetFilters = () => {
    setDraftReceivedBy(''); setDraftProjectName(''); setDraftBuildingIds([]); setDraftPaymentCategory(''); setDraftWingName(''); setDraftFlatNo('');
    setDraftMode(''); setDraftCompany(''); setDraftBank(''); setDraftDateRange(''); setDraftFromDate(''); setDraftToDate('');
    setAppliedFilters((prev) => ({ search: prev.search }));
  };

  const pendingRows = rows.filter((r) => !r.is_approved);
  const allSelected = pendingRows.length > 0 && pendingRows.every((r) => selectedIds.has(r.id));
  const toggleSelectAll = () => setSelectedIds(allSelected ? new Set() : new Set(pendingRows.map((r) => r.id)));
  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  // Only unapproved rows can be approved — approved ones in the selection
  // are simply skipped.
  const selectedPendingIds = useMemo(
    () => rows.filter((r) => selectedIds.has(r.id) && !r.is_approved).map((r) => r.id),
    [rows, selectedIds]
  );

  const refreshAll = () => { fetchRows(); fetchCategorySummary(); fetchReceivedSummary(); fetchApprovalCounts(); };

  // V_26.0 — a Head's My Data / Team Data on this page too (same switch as
  // Payment Due): every request carries the choice (X-Data-Scope); the
  // server narrows rows, totals, search and filters. Leaving the page puts
  // it back to Team.
  const viewerIsHead = !paths.isAdmin && Boolean(access && access.head_of.length > 0);
  const [dataScope, setScopeState] = useState<DataScope>('team');
  useEffect(() => () => setDataScope('team'), []);
  const switchDataScope = (next: DataScope) => {
    if (next === dataScope) return;
    setDataScope(next);
    setScopeState(next);
    refreshAll();
  };

  // Approve actions — admin only (PUT /payments/:id/approve and
  // /bulk-approve are requireAdmin server-side too).
  const handleApprove = async (row: PaymentListRow) => {
    setApprovingId(row.id);
    try {
      await approvePayment(row.id);
      toast.success(`Payment for ${row.customer_name || 'customer'} approved.`);
      refreshAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to approve payment.');
    } finally {
      setApprovingId(null);
    }
  };

  const handleBulkApprove = async () => {
    if (selectedPendingIds.length === 0) return;
    setBulkApproving(true);
    try {
      const res = await bulkApprovePayments(selectedPendingIds);
      toast.success(res.message || `${res.approved} payment(s) approved.`);
      setSelectedIds(new Set());
      refreshAll();
    } catch {
      toast.error('Failed to approve selected payments.');
    } finally {
      setBulkApproving(false);
    }
  };

  // Exports every payment matching the current view + filters — not just
  // the current page — "fetch a large batch, then download".
  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const res = await fetchPaymentList(1, 5000, { ...appliedFilters, approval: approvalParam(approvalView) });
      const exportRows = res.rows ?? [];
      if (exportRows.length === 0) {
        toast.error('No payments to export.');
        return;
      }
      const header = ['Status', 'Receipt #', 'Customer', 'Building', 'Wing', 'Flat No', 'Payment Type', 'Payment Method', 'Amount', 'Payment Date', 'Received Date', 'Company', 'Bank Account', 'Received By'];
      const csvRows = exportRows.map((r) => [
        r.is_approved ? 'Approved' : 'UnApproved', r.receipt_number || '', r.customer_name || '', r.building_name || '', r.wing_name || '', r.flat_no || '',
        rowTypeText(r), r.mode_of_payment || '', r.amount,
        formatDMY(r.inst_date), formatDMY(r.payment_date || r.created_at), r.company || '', r.bank_name || 'Not recorded', r.received_by || '',
      ]);
      const csv = [header, ...csvRows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `payments_${approvalView === 'pending' ? 'unapproved' : approvalView}_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Failed to export payments. Please try again.');
    } finally {
      setExportingCsv(false);
    }
  };

  // ── Row actions — View Receipt (popup), Download Receipt (PDF), Delete
  // (confirm then remove). ─────────────────────────────────────────────
  const [receiptPreview, setReceiptPreview] = useState<PaymentReceipt | null>(null);

  const handleViewReceipt = async (row: PaymentListRow) => {
    try {
      const res = await fetchPaymentReceipt(row.id);
      setReceiptPreview(res.data);
    } catch {
      toast.error('Failed to load receipt.');
    }
  };

  const handleDownloadReceipt = async (row: PaymentListRow) => {
    setDownloadingId(row.id);
    try {
      const res = await fetchPaymentReceipt(row.id);
      await exportPaymentReceiptPdf(res.data);
    } catch {
      toast.error('Failed to download receipt.');
    } finally {
      setDownloadingId(null);
    }
  };

  // Admin deletes; a Head's delete is a request Admin approves (V_25.0).
  const handleDelete = async (row: PaymentListRow) => {
    const parts = (row.group_items?.length ?? 0) > 1 ? ` — all ${row.group_items!.length} Payment Types in it` : '';
    const what = `the ₹${row.amount.toLocaleString('en-IN')} payment${row.receipt_number ? ` (Receipt ${row.receipt_number})` : ''}${parts} for ${row.customer_name}`;
    const result = await showAlert.confirm(
      paths.isAdmin ? `This will permanently delete ${what}.` : `This sends a request to Admin to delete ${what}. It is deleted only after Admin approves.`,
      paths.isAdmin ? 'Delete Payment?' : 'Request Payment Delete?'
    );
    if (!result.isConfirmed) return;
    setDeletingId(row.id);
    try {
      const res = await deletePayment(row.id) as { pending?: boolean };
      if (res?.pending) showAlert.pendingApproval('The payment delete request was submitted successfully.');
      else toast.success('Payment deleted.');
      refreshAll();
    } catch (e) {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(msg || 'Failed to delete payment.');
    } finally {
      setDeletingId(null);
    }
  };


  const inputStyle: React.CSSProperties = { width: '100%', background: t.inputBg, border: `1px solid ${t.inputBorder}`, color: t.inputText, borderRadius: 10, padding: '9px 10px', fontSize: 12, outline: 'none' };
  const labelStyle: React.CSSProperties = { display: 'block', fontSize: 10.5, fontWeight: 700, color: t.textSecondary, marginBottom: 5, textTransform: 'uppercase', letterSpacing: 0.3 };

  // ── Filter/Reset (+ Generate Receipt) button trio — deliberately
  // compact (not stretched to fill their grid column) and in fresh light
  // tints instead of the earlier solid orange/gray, per explicit request. ──
  const actionBtnBase: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 14px', height: 38, borderRadius: 10, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' };

  // ── Totals footer row — one entry per Payment For category plus the
  // grand Total, all in ONE full-width cell (not tied to table columns) so
  // each entry takes only its own text's width. See .pr-totals-row in
  // PaymentReceived.css for how it always stays on one line. ────────────
  const totalsFooterCells: { key: keyof PaymentCategorySummary; label: string }[] = [
    { key: 'emi_before', label: 'EMI Before' },
    { key: 'emi_after', label: 'EMI After' },
    // V_25.0 — Extra Pay is its own payment type, not an EMI.
    { key: 'extra_pay', label: 'Extra Pay' },
    { key: 'booking', label: 'Booking Amount' },
    { key: 'pay_after_booking', label: 'Remaining Booking' },
    { key: 'possession', label: 'Possession' },
    { key: 'booster_before', label: 'Booster Before' },
    { key: 'booster_after', label: 'Booster After' },
    { key: 'total', label: 'Total' },
  ];

  return (
    <div className="pr-page" style={{ fontFamily: t.fontFamily, ...cssVars }}>
      <div className="pr-header flex items-center gap-2 mb-3">
        <div className="flex items-center justify-center rounded-xl flex-shrink-0" style={{ width: 30, height: 30, background: isDark ? 'rgba(99,102,241,0.15)' : '#eef2ff' }}>
          <MdPayments size={17} style={{ color: '#4f46e5' }} />
        </div>
        <div>
          <h1 style={{ fontSize: 16, fontWeight: 800, lineHeight: 1.2, color: t.textPrimary, margin: 0 }}>Payment Received</h1>
          </div>
      </div>

      {/* ── Top stat boxes — Admin only (V_26.0), company-wide. They do not
          follow the filter panel (the per-category totals for the filtered
          rows live in the table's footer row instead). ─────────────────── */}
      {/* V_31.0 — the three totals and the filter panel are two separate
          accordions, each opening/closing on its own. */}
      {paths.isAdmin && (
        <AccordionSection theme={t} icon={<MdInsights size={17} color="#fff" />} title="Summary Totals" gradient="var(--brand-gradient)"
          open={summaryOpen} onToggle={() => toggleSection('summary')}>
          {/* Client review — slimmer tiles so the table starts higher. */}
          <div className="pr-stat-grid grid grid-cols-1 sm:grid-cols-3 gap-3">
            {([
              ['Total Flat Sold', receivedSummary?.total_flat_sold, MdHomeWork],
              ['Total Amount Received', receivedSummary?.total_amount_received, MdPayments],
              ['Total Pending Amount', receivedSummary?.total_pending_amount, MdPendingActions],
            ] as const).map(([label, value, Icon]) => (
              <div key={label} className="flex items-center gap-3 rounded-xl" style={{ background: 'var(--brand-gradient)', color: '#fff', padding: '10px 14px' }}>
                <span className="flex items-center justify-center rounded-lg" style={{ width: 34, height: 34, background: 'rgba(255,255,255,0.16)', flexShrink: 0 }}><Icon size={18} /></span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 600, opacity: 0.9 }}>{label}</div>
                  <div style={{ fontSize: 17, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{!receivedSummary && !receivedSummaryError ? '…' : rupee(value ?? 0)}</div>
                </div>
              </div>
            ))}
          </div>
          {receivedSummaryError && (
            <div className="flex items-center gap-2 mt-3" style={{ fontSize: 12, color: '#dc2626' }}>
              <span>Failed to load summary totals.</span>
              <button type="button" onClick={fetchReceivedSummary} style={{ fontWeight: 700, textDecoration: 'underline', cursor: 'pointer', background: 'none', border: 'none', color: '#dc2626', fontSize: 12 }}>
                Retry
              </button>
            </div>
          )}
        </AccordionSection>
      )}

      {/* ── Filter panel — Received By/Company/Project/Building/Wing/Flat in
          row 1, Mode/Date Range/From/To + action buttons in row 2 (exactly
          2 rows of 6 columns on xl, no Payment For field). ─────────────── */}
      <AccordionSection theme={t} icon={<MdFilterAlt size={17} color="#fff" />} title={activeFilterCount > 0 ? `Filters · ${activeFilterCount} applied` : 'Filters'} gradient="var(--brand-gradient)"
        open={filtersOpen} onToggle={() => toggleSection('filters')}>
      <div className="pr-filter-card">
        <div className="pr-filter-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-7 gap-3.5 mb-3.5">
          <FilterSelect t={t} label="Received By" value={draftReceivedBy} onChange={setDraftReceivedBy}
            placeholder="--All--" options={employeeNameOptions.map((n) => ({ value: n, label: n }))} />
          <FilterSelect t={t} label="Company" value={draftCompany} onChange={handleCompanyChange}
            placeholder="--Select--" options={companyNameOptions.map((n) => ({ value: n, label: n }))} />
          <FilterSelect t={t} label="Project" value={draftProjectName} onChange={handleProjectChange}
            placeholder={draftCompany ? '--Select--' : 'Select Company'} disabled={!draftCompany}
            options={projectNameOptions.map((n) => ({ value: n, label: n }))} />
          <div className="xl:col-span-2">
            <MultiSelectChips t={t} label="Building Name" value={draftBuildingIds} onChange={handleBuildingChange}
              placeholder="--All Buildings--"
              options={buildingOptionsForProject.map((b) => ({ value: String(b.id), label: b.building_name }))} />
          </div>
          <FilterSelect t={t} label="Wing" value={draftWingName} onChange={handleWingChange}
            placeholder={draftBuildingIds.length > 1 ? 'One building only' : '--Select--'} options={wingOptions.map((n) => ({ value: n, label: n }))} disabled={!selectedBuilding} />
          <FilterSelect t={t} label="Flat Number" value={draftFlatNo} onChange={setDraftFlatNo}
            placeholder="--Select--" options={flatsInScope.map((f) => ({ value: f.flat_no, label: f.flat_no }))} disabled={!selectedWing} />
        </div>
        <div className="pr-filter-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-7 gap-3.5 items-end">
          <FilterSelect t={t} label="Payment Type" value={draftPaymentCategory} onChange={setDraftPaymentCategory}
            placeholder="--All--" options={PAYMENT_CATEGORY_OPTIONS} />
          <FilterSelect t={t} label="Mode of Payment" value={draftMode} onChange={setDraftMode}
            placeholder="--Select--" options={MODE_OF_PAYMENT_OPTIONS.map((m) => ({ value: m, label: m }))} />
          <FilterSelect t={t} label="Bank Account" value={draftBank} onChange={setDraftBank}
            placeholder="--All--" options={bankFilterOptions} />
          <FilterSelect t={t} label="Date Range" value={draftDateRange} onChange={applyDateRangePreset} options={DATE_RANGE_OPTIONS} />
          <div>
            <label style={labelStyle}>Received Date From</label>
            <DateInput t={t} value={draftFromDate} min={receivedMinYmd} onChange={(v) => { setDraftFromDate(v); setDraftDateRange(''); }} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>Received Date To</label>
            <DateInput t={t} value={draftToDate} min={receivedMinYmd} onChange={(v) => { setDraftToDate(v); setDraftDateRange(''); }} style={inputStyle} />
          </div>
          <div className="pr-filter-actions flex items-center gap-2 flex-wrap">
            <button type="button" onClick={handleResetFilters}
              style={{ ...actionBtnBase, background: 'var(--brand-gradient)', color: '#fff', border: 'none' }}>
              <MdClose size={15} /> Reset
            </button>
          </div>
        </div>
      </div>
      </AccordionSection>

      {/* ── Toolbar — Search (left), All/Approved/UnApproved (center),
          Approve Selected/Payment Upcoming/Export CSV/Refresh (right). ── */}
      {receivedMinYmd && (
        <div role="note" className="mb-3" style={{ fontSize: 12, color: t.textSecondary }}>
          Showing payments from {receivedMinYmd.split('-').reverse().join('/')} (last 2 months).
        </div>
      )}
      <div className="pr-toolbar rounded-2xl mb-5 p-4" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
        <div className="pr-toolbar-row flex items-center justify-between gap-3" style={{ flexWrap: 'nowrap', overflowX: 'auto' }}>
          <div className="pr-toolbar-search flex items-center gap-1.5 px-3 py-2 rounded-xl" style={{ background: t.inputBg, border: `1px solid ${t.inputBorder}`, width: 260, flexShrink: 0 }}>
            <MdSearch size={17} style={{ color: t.textSecondary, flexShrink: 0 }} />
            <input type="text" placeholder="Search by all" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
              style={{ background: 'transparent', border: 'none', outline: 'none', color: t.inputText, fontSize: 12, width: '100%' }} />
            {searchQuery && (
              <button type="button" onClick={() => setSearchQuery('')}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.textSecondary, padding: 0, display: 'flex', flexShrink: 0 }}>
                <MdClose size={15} />
              </button>
            )}
          </div>
          {/* Client review — one-click date ranges (same as the Date Range filter). */}
          <div className="pr-quick-range flex items-center gap-1 rounded-xl" role="group" aria-label="Quick date range" style={{ padding: 3, background: t.insetBg, border: `1px solid ${t.inputBorder}`, flexShrink: 0 }}>
            {[['', 'All'], ['today', 'Today'], ['this_month', 'This Month'], ['last_month', 'Last Month']].map(([key, label]) => {
              const active = draftDateRange === key && (key !== '' || (!appliedFilters.date_from && !appliedFilters.date_to));
              return (
                <button key={key || 'all'} type="button" aria-pressed={active} onClick={() => applyDateRangePreset(key)}
                  style={{ padding: '5px 10px', borderRadius: 9, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', cursor: 'pointer', border: 'none',
                    background: active ? 'var(--brand-gradient)' : 'transparent', color: active ? '#fff' : t.textPrimary }}>
                  {label}
                </button>
              );
            })}
          </div>
          <div className="pr-approval-views flex items-center justify-center gap-2" style={{ flex: 1, minWidth: 'max-content' }}>
            {APPROVAL_VIEWS.map((v) => {
              const active = approvalView === v.key;
              const count = !approvalCounts ? null
                : v.key === 'all' ? approvalCounts.approved + approvalCounts.pending
                : approvalCounts[v.key];
              return (
                <button key={v.key} type="button" onClick={() => setApprovalView(v.key)} aria-pressed={active}
                  className="flex items-center gap-2 rounded-xl"
                  style={{
                    padding: '7px 12px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
                    background: active ? v.color : t.inputBg,
                    color: active ? '#fff' : t.textPrimary,
                    border: `1px solid ${active ? v.color : t.inputBorder}`,
                  }}>
                  {v.label}
                  <span style={{
                    minWidth: 22, padding: '1px 7px', borderRadius: 999, fontSize: 11, fontWeight: 800, textAlign: 'center',
                    background: active ? 'rgba(255,255,255,0.25)' : v.color, color: '#fff',
                  }}>
                    {count ?? '…'}
                  </span>
                </button>
              );
            })}
          </div>
          {paths.isAdmin && (
            <button type="button" onClick={() => setShowRequests((v) => !v)} aria-pressed={showRequests}
              className="pr-delete-req flex items-center gap-2 rounded-xl" title="Payment delete requests waiting for your approval"
              style={{ padding: '7px 12px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
                background: showRequests ? '#b91c1c' : t.inputBg, color: showRequests ? '#fff' : t.textPrimary, border: `1px solid ${showRequests ? '#b91c1c' : '#fca5a5'}` }}>
              Delete requests
              <span style={{ minWidth: 22, padding: '1px 7px', borderRadius: 999, fontSize: 11, fontWeight: 800, textAlign: 'center', background: showRequests ? 'rgba(255,255,255,0.25)' : '#b91c1c', color: '#fff' }}>
                {deleteRequests.rows.length}
              </span>
            </button>
          )}
          <div className="pr-toolbar-actions flex items-center gap-2.5" style={{ flexShrink: 0 }}>
            {paths.isAdmin && selectedPendingIds.length > 0 && (
              <button type="button" onClick={handleBulkApprove} disabled={bulkApproving}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold"
                style={{ background: '#15803d', border: 'none', color: '#fff', cursor: bulkApproving ? 'not-allowed' : 'pointer', opacity: bulkApproving ? 0.6 : 1, whiteSpace: 'nowrap' }}>
                <MdCheckCircle size={16} /> {bulkApproving ? 'Approving…' : `Approve Selected (${selectedPendingIds.length})`}
              </button>
            )}
            {viewerIsHead && (
              <div role="radiogroup" aria-label="Show data" className="flex items-center gap-2" style={{ flexShrink: 0 }}>
                {([['mine', 'My Data', '#2563eb'], ['team', 'Team Data', '#15803d']] as const).map(([key, label, color]) => {
                  const active = dataScope === key;
                  return (
                    <button key={key} type="button" role="radio" aria-checked={active} onClick={() => switchDataScope(key)}
                      className="flex items-center gap-2 rounded-xl"
                      style={{
                        padding: '7px 12px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
                        background: active ? color : t.inputBg, color: active ? '#fff' : t.textPrimary,
                        border: `1px solid ${active ? color : t.inputBorder}`,
                      }}>
                      {label}
                    </button>
                  );
                })}
              </div>
            )}
            {paths.isAdmin && <ReceiptsStartControl t={t} />}
            {paths.isAdmin && <ReceiptEmailSwitch t={t} />}
            {/* Client review (#16) — Admin-only, like Export CSV. */}
            {paths.isAdmin && (
            <button type="button" onClick={() => setShowReconcile(true)} title="Compare a CSV/Excel list with DGCRM"
              className="pr-export-btn flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold"
              style={{ background: t.surfaceBg, border: `1px solid ${t.inputBorder}`, color: t.textPrimary, cursor: 'pointer', whiteSpace: 'nowrap' }}>
              <MdCompareArrows size={16} /> <span className="pr-export-btn-text">Reconcile</span>
            </button>
            )}
            {/* V_25.0 — Export CSV is Admin-only. */}
            {paths.isAdmin && (
            <button type="button" onClick={handleExportCsv} disabled={exportingCsv}
              className="pr-export-btn flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold"
              style={{ background: 'var(--brand-gradient)', border: 'none', color: '#fff', cursor: exportingCsv ? 'not-allowed' : 'pointer', opacity: exportingCsv ? 0.6 : 1, whiteSpace: 'nowrap' }}>
              <MdDownload size={16} /> <span className="pr-export-btn-text">{exportingCsv ? 'Exporting…' : 'Export CSV'}</span>
            </button>
            )}
            <button type="button" onClick={refreshAll} title="Refresh"
              className="pr-refresh-btn flex items-center justify-center rounded-xl"
              style={{ width: 40, height: 40, background: 'var(--brand-gradient)', border: 'none', color: '#fff', cursor: 'pointer', flexShrink: 0 }}>
              <MdRefresh size={18} />
            </button>
          </div>
        </div>
      </div>

      {showRequests && paths.isAdmin && (
        <PendingRequestsList t={t} isDark={isDark} rows={deleteRequests.rows} loading={deleteRequests.loading} noun="payments"
          onReview={setReviewRow} onShowAll={() => setShowRequests(false)} />
      )}
      {reviewRow && (
        <RequestReviewModal t={t} isDark={isDark} row={reviewRow} onClose={() => setReviewRow(null)}
          onDecided={() => { deleteRequests.reload(); refreshAll(); }} />
      )}
      <div ref={tableCardRef} className="pr-table-card rounded-2xl" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, display: showRequests && paths.isAdmin ? 'none' : undefined }}>
        {/* Client review (#11) — what the status dots mean. */}
        <div className="flex items-center gap-4 flex-wrap" style={{ padding: '6px 12px', fontSize: 11, color: t.textSecondary }}>
          <span className="inline-flex items-center gap-1"><StatusMark approved size={16} />Approved</span>
          <span className="inline-flex items-center gap-1"><StatusMark approved={false} size={16} />UnApproved</span>
          {paths.isAdmin && <span style={{ color: t.textSecondary }}>Tap ✕ to select for Approve Selected</span>}
          <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" style={{ padding: '0 6px', borderRadius: 999, background: '#e0f2f1', color: '#0f6b6b', fontSize: 10, fontWeight: 800, border: '1px solid #99d5cf' }}>+2</span>more Payment Types in one entry (click to open)</span>
        </div>
        <div className="master-table-scroll">
          <table className="pr-table pr-compact master-table fit-table" style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1100 }}>
            <thead>
              <tr className="master-table-header-gradient" style={{ background: t.tableHeaderBg }}>
                {['Action', 'Status', 'Receipt No.', 'Customer Name', 'Building Details', 'Payment Type', 'Payment Method', 'Amount', 'Payment Date', 'Received Date', 'Company', 'Bank Account', 'Received By'].map((h) => (
                  <th key={h}
                    style={h === 'Action'
                      ? { padding: '8px 4px', textAlign: 'center', fontSize: 10.5, fontWeight: 700, whiteSpace: 'nowrap', width: 44, minWidth: 44, maxWidth: 44 }
                      : h === 'Status'
                      ? { padding: '8px 4px', textAlign: 'center', fontSize: 10.5, fontWeight: 700, whiteSpace: 'nowrap', width: STATUS_COL_W, minWidth: STATUS_COL_W, maxWidth: STATUS_COL_W }
                      : { padding: '8px 8px', textAlign: 'left', fontSize: 10.5, fontWeight: 700, whiteSpace: 'nowrap' }}>
                    {h === 'Building Details' || h === 'Received Date' ? (() => {
                      // Client review — sorts the whole list (server-side): ascending, descending, then back to newest first.
                      const k = h === 'Building Details' ? 'building' : 'received';
                      const asc = `${k}_asc` as const, desc = `${k}_desc` as const;
                      return (
                        <button type="button" onClick={() => setBuildingSort((s) => (s === asc ? desc : s === desc ? '' : asc))}
                          title={buildingSort === asc ? 'Sorted ascending (click for descending)' : buildingSort === desc ? 'Sorted descending (click to clear)' : `Sort by ${h}`}
                          aria-label={`Sort by ${h}`}
                          className="inline-flex items-center gap-1" style={{ background: 'none', border: 'none', padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                          {h}
                          <span style={{ display: 'inline-flex', flexDirection: 'column', lineHeight: 0.6, fontSize: 9 }} aria-hidden="true">
                            <span style={{ opacity: buildingSort === asc ? 1 : 0.4 }}>▲</span>
                            <span style={{ opacity: buildingSort === desc ? 1 : 0.4 }}>▼</span>
                          </span>
                        </button>
                      );
                    })() : h === 'Status' && paths.isAdmin ? (
                      // Client review — select every UnApproved payment on the page for "Approve Selected".
                      <label className="inline-flex items-center justify-center gap-1" style={{ cursor: pendingRows.length === 0 ? 'not-allowed' : 'pointer', width: '100%' }}
                        title="Select every payment waiting for approval on this page">
                        <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} disabled={pendingRows.length === 0}
                          aria-label="Select all UnApproved payments" style={{ cursor: 'inherit', margin: 0 }} />
                        {h}
                      </label>
                    ) : h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={13} style={{ padding: 28, textAlign: 'center', color: t.textSecondary }}>Loading payments...</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={13} style={{ padding: 28, textAlign: 'center', color: t.textSecondary }}>No payments found.</td></tr>
              ) : (
                rows.map((r) => (
                  <React.Fragment key={r.id}>
                  <tr data-row className="master-table-row-hover" style={{ borderTop: `1px solid ${t.divider}`, height: 36, background: expandedIds.has(r.id) ? (isDark ? 'rgba(15,107,107,0.22)' : '#e6f5f3') : undefined }}>
                    <td style={{ padding: '4px 4px', width: 44, minWidth: 44, maxWidth: 44, textAlign: 'center' }}>
                      {/* V_23.0 — the old inline View/Download/Delete icon
                          row is now one three-dot trigger; the menu itself
                          is a document.body portal (see RowActionMenu) so
                          it always draws above the table, never clipped by
                          .master-table-scroll's overflow:auto. */}
                      <button type="button" title="Actions"
                        ref={rowMenu.openId === r.id ? rowMenu.buttonRef : undefined}
                        onClick={rowMenu.toggle(r.id, (r.is_approved ? 2 : 1) + (paths.isAdmin ? (r.is_approved ? 1 : 2) : canRequestDelete && !r.is_approved ? 1 : 0))}
                        className="flex items-center justify-center rounded-lg"
                        style={{ width: 28, height: 28, margin: '0 auto', background: 'transparent', border: 'none', color: t.textSecondary, cursor: 'pointer' }}>
                        <MdMoreVert size={18} />
                      </button>
                      {rowMenu.openId === r.id && rowMenu.pos && (
                        <RowActionMenu t={t} pos={rowMenu.pos} actions={[
                          // V_29.0 — an old payment approved without a receipt has none to view or download.
                          ...(r.is_approved && !r.receipt_number ? [] : [{ key: 'view', label: r.is_approved ? 'View Receipt' : 'View', icon: <MdVisibility size={14} color="var(--brand-ink)" />, onClick: () => { rowMenu.close(); handleViewReceipt(r); } }]),
                          // V_25.0 — this booking's full payment history (same table as Customer Details).
                          { key: 'history', label: 'Payment History', icon: <MdHistory size={14} color="var(--brand-ink)" />, onClick: () => { rowMenu.close(); setHistoryFor({ id: r.customer_id, name: r.customer_name || 'Customer', code: r.customer_code, unit: [r.building_name, r.wing_name && `${wingLabel(r.wing_name)}`, r.flat_no && `Flat ${r.flat_no}`].filter(Boolean).join(' - ') }); } },
                          // No receipt exists until approval, so Download is
                          // only offered on approved rows; Approve only on
                          // unapproved ones (admin).
                          ...(r.is_approved
                            ? !r.receipt_number ? [] : [{ key: 'download', label: 'Download Receipt', icon: <MdDownload size={14} color="#16a34a" />, disabled: downloadingId === r.id, onClick: () => { rowMenu.close(); handleDownloadReceipt(r); } }]
                            : paths.isAdmin
                              ? [{ key: 'approve', label: 'Approve', icon: <MdCheckCircle size={14} color="#16a34a" />, disabled: approvingId === r.id, onClick: () => { rowMenu.close(); handleApprove(r); } }]
                              : []),
                          // V_23.0 item 7 — delete is admin-only; the backend
                          // route (DELETE /payments/:id) already enforces
                          // this via requireAdmin, so this is UI-side only —
                          // an employee must not even see the option.
                          // V_25.0 — a Head may REQUEST a delete (Admin approves);
                          // Executives still never see it. V_26.0 — only for an
                          // unapproved payment (approved: Admin only).
                          ...(paths.isAdmin || (canRequestDelete && !r.is_approved) ? [{ key: 'delete', label: paths.isAdmin ? 'Delete' : 'Request Delete', icon: <MdDelete size={14} />, danger: true, disabled: deletingId === r.id, onClick: () => { rowMenu.close(); handleDelete(r); } }] : []),
                        ]} />
                      )}
                    </td>
                    {/* Client review — a payment ticked for "Approve Selected" keeps its cell highlighted. */}
                    <td style={{
                      padding: '4px 4px', textAlign: 'center', width: STATUS_COL_W, minWidth: STATUS_COL_W, maxWidth: STATUS_COL_W,
                      ...(selectedIds.has(r.id) && !r.is_approved ? { background: isDark ? 'rgba(22,163,74,0.22)' : '#dcfce7', boxShadow: 'inset 0 0 0 2px #16a34a' } : {}),
                    }}>
                      {/* Client review — an icon instead of the word: green tick = Approved, red X = UnApproved (legend above the table). */}
                      <span className="inline-flex items-center justify-center gap-1" style={{ width: '100%' }}>
                        {/* Admin: tap the red X to select the payment for "Approve Selected" (green tick); tap again to unselect. */}
                        {!r.is_approved && paths.isAdmin ? (
                          <button type="button" onClick={() => toggleSelectRow(r.id)} aria-pressed={selectedIds.has(r.id)}
                            aria-label={selectedIds.has(r.id) ? 'Selected for approval — tap to unselect' : 'UnApproved — tap to select for approval'}
                            title={selectedIds.has(r.id) ? 'Selected for approval — tap to unselect' : 'UnApproved — tap to select for approval'}
                            style={{ display: 'inline-flex', background: 'transparent', border: 'none', borderRadius: 6, padding: 1, cursor: 'pointer' }}>
                            {selectedIds.has(r.id) ? <MdCheck size={20} color={STATUS_SELECTED} style={{ display: 'block' }} aria-hidden="true" /> : <StatusMark approved={false} />}
                          </button>
                        ) : (
                          <span role="img" aria-label={r.is_approved ? 'Approved' : 'UnApproved'}
                            title={r.is_approved ? `Approved${r.approved_by_name ? ` by ${r.approved_by_name}` : ''}${r.approved_at ? ` on ${formatDMY(r.approved_at)}` : ''}` : 'UnApproved'}
                            style={{ display: 'inline-flex' }}><StatusMark approved={!!r.is_approved} /></span>
                        )}
                        {r.delete_requested && <span
                          role={paths.isAdmin ? 'button' : undefined}
                          style={{ cursor: paths.isAdmin ? 'pointer' : undefined }} title={paths.isAdmin ? 'Review the delete request' : undefined}
                          onClick={() => { const cr = deleteRequests.rows.find((x) => String(x.entity_id) === String(r.id)); if (paths.isAdmin && cr) setReviewRow(cr); }}><DeleteRequestedTag /></span>}
                      </span>
                    </td>
                    <td style={{ padding: CELL_PAD, fontSize: 11.5, fontWeight: 600, color: t.textPrimary, whiteSpace: 'nowrap' }}>{r.receipt_number || '—'}</td>
                    <td style={{ padding: CELL_PAD, fontSize: 12, color: t.textPrimary, whiteSpace: 'nowrap' }}>
                      <div className="flex items-center gap-1.5" style={{ fontWeight: 600 }}>
                        {/* The name may end with …; the customer code always shows in full. */}
                        <span className="pr-ellip" style={{ maxWidth: 128 }} title={`${r.customer_name || '—'} · ${r.customer_code || '—'}`}>{r.customer_name || '—'}</span>
                        {r.customer_code ? <CustomerCodeBadge code={r.customer_code} /> : <span style={{ fontWeight: 400, color: t.textSecondary }}>—</span>}
                        <JointOwnerBadge name={(r as { joint_owner_name?: string | null }).joint_owner_name} />
                        {/* Cancelled customer — not counted in the header totals. */}
                        {r.customer_cancelled && (
                          <span title="Booking cancelled — not counted in the totals above" aria-label="Booking cancelled"
                            className="inline-flex items-center gap-0.5"
                            style={{ fontSize: 9.5, fontWeight: 800, color: '#fff', background: '#b91c1c', borderRadius: 999, padding: '1px 6px' }}>
                            <MdEventBusy size={11} /> Cancelled
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{ padding: CELL_PAD, fontSize: 11.5, color: t.textPrimary, whiteSpace: 'nowrap' }}>
                      {(() => {
                        // Client review — "Aster - B/104". A long building name may end
                        // with …; the wing/flat always shows in full.
                        const unit = unitShort(r.building_name, r.wing_name, r.flat_no);
                        const wf = unitShort('', r.wing_name, r.flat_no).replace(/^—$/, '');
                        return (
                          <span className="inline-flex items-center" title={unit} style={{ whiteSpace: 'nowrap' }}>
                            <span className="pr-ellip" style={{ maxWidth: 110 }}>{r.building_name || '—'}</span>
                            {wf && <span style={{ fontWeight: 600 }}>&nbsp;- {wf}</span>}
                          </span>
                        );
                      })()}
                    </td>
                    <td style={{ padding: CELL_PAD }}>
                      {partsOf(r).length > 0 ? (
                        // Client review (#11) — Multiple Payment stays one line:
                        // the first Payment Type and "+N"; +N opens one line per
                        // type below, lined up with Amount and Payment Date.
                        <span className="inline-flex items-center gap-1" style={{ whiteSpace: 'nowrap' }} title={`Multiple Payment — one receipt: ${rowTypeText(r)}`}>
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md font-semibold" style={{ background: '#2563eb', color: '#fff', fontSize: 10.5, whiteSpace: 'nowrap' }}>
                            {partLabel(partsOf(r)[0])}
                          </span>
                          <button type="button" onClick={() => toggleExpanded(r.id)} aria-expanded={expandedIds.has(r.id)}
                            aria-label={`${expandedIds.has(r.id) ? 'Hide' : 'Show'} all ${partsOf(r).length} payment types`}
                            style={{ padding: '0 6px', borderRadius: 999, background: '#e0f2f1', color: '#0f6b6b', fontSize: 10.5, fontWeight: 800, border: '1px solid #99d5cf', cursor: 'pointer', lineHeight: '16px' }}>
                            +{partsOf(r).length - 1}
                          </button>
                        </span>
                      ) : (
                      <div className="flex items-center gap-1">
                        {r.payment_tag === 'Extra Pay' ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md font-semibold" style={{ background: '#2563eb', color: '#fff', fontSize: 10.5, whiteSpace: 'nowrap' }}>
                            Extra Pay
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md font-semibold" style={{ background: '#2563eb', color: '#fff', fontSize: 10.5, whiteSpace: 'nowrap', cursor: (r.emi_months?.length ?? 0) > 0 ? 'help' : undefined }}
                            title={emiCoverageTooltip(r.emi_months) || undefined}>
                            {paymentTypeLabel(r)}
                          </span>
                        )}
                        {/* V_31.0 — how many EMI months this one payment cleared (hover for the dates). */}
                        {(r.emi_months?.filter((m) => m.completes).length ?? 0) > 1 && (
                          <HoverTip text={emiCoverageTooltip(r.emi_months)}>
                            <span tabIndex={0} className="inline-flex items-center px-1.5 py-0.5 rounded-md font-bold" title={emiCoverageTooltip(r.emi_months)}
                              style={{ background: '#dbeafe', color: '#1d4ed8', fontSize: 10, whiteSpace: 'nowrap', cursor: 'help' }}>
                              {r.emi_months!.filter((m) => m.completes).length} months
                            </span>
                          </HoverTip>
                        )}
                      </div>
                      )}
                    </td>
                    <td style={{ padding: CELL_PAD }}>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md font-semibold" style={{ background: isDark ? 'rgba(0, 0, 255,0.18)' : '#efebe9', color: 'var(--brand-ink)', fontSize: 10.5, whiteSpace: 'nowrap' }}>
                        {r.mode_of_payment || '—'}
                      </span>
                    </td>
                    <td style={{ padding: CELL_PAD, fontSize: 12.5, fontWeight: 700, color: t.textPrimary, whiteSpace: 'nowrap' }}>{rupee(r.amount)}</td>
                    <td style={{ padding: CELL_PAD, fontSize: 11.5, color: t.textSecondary, whiteSpace: 'nowrap' }}>
                      {partsOf(r).length > 0 ? (
                        // Client review (#11) — first date + how many more; the
                        // open rows below show each type's own dates.
                        <span title={rowEmiMonths(r).map((m) => `${emiDateText(m.date)} · ${rupee(m.applied)}`).join('\n') || undefined}>
                          {rowEmiMonths(r).length ? emiDateText(rowEmiMonths(r)[0].date) : formatDMY(r.inst_date)}
                          {partsOf(r).length > 1 && <MoreBadge n={partsOf(r).length - 1} />}
                        </span>
                      ) : r.payment_tag === 'Extra Pay' ? '—'
                        : approvalView === 'pending' && (r.emi_months?.length ?? 0) > 0 ? (
                          // V_31.0 — Approval: each EMI month this payment
                          // clears on its own line, with its EMI date (as on
                          // Payment Due). Still one payment, one approval.
                          <div className="flex flex-col gap-0.5">
                            {r.emi_months!.map((m, i) => (
                              <span key={`${m.date}-${i}`} style={{ color: t.textPrimary }}>
                                {emiDateText(m.date)}
                                <span style={{ color: m.completes ? '#16a34a' : '#b45309', fontWeight: 600 }}>
                                  {' · '}{rupee(m.applied)}{m.completes && m.applied === m.installment ? '' : m.completes ? ' (balance)' : ' (part)'}
                                </span>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span title={emiCoverageTooltip(r.emi_months) || undefined}>
                            {(r.emi_months?.length ?? 0) > 0 ? emiDateText(r.emi_months![0].date) : formatDMY(r.inst_date)}
                            {(r.emi_months?.length ?? 0) > 1 && <MoreBadge n={r.emi_months!.length - 1} />}
                          </span>
                        )}
                    </td>
                    <td style={{ padding: CELL_PAD, fontSize: 11.5, color: t.textSecondary, whiteSpace: 'nowrap' }}>
                      <div className="flex items-center gap-1.5">
                        {formatDMY(r.payment_date || r.created_at)}
                        <BackdatedDot paymentDate={r.payment_date} createdAt={r.created_at} />
                      </div>
                    </td>
                    <td style={{ padding: CELL_PAD, fontSize: 11.5, color: t.textSecondary, whiteSpace: 'nowrap' }}><span className="pr-ellip" style={{ maxWidth: 64 }} title={r.company || undefined}>{r.company || '—'}</span></td>
                    <td style={{ padding: CELL_PAD, fontSize: 11.5, color: t.textSecondary, fontStyle: r.bank_name ? 'normal' : 'italic', whiteSpace: 'nowrap' }}
                      title={r.bank_name ? r.bank_name : 'Saved before the bank account was recorded'}><span className="pr-ellip" style={{ maxWidth: 78 }}>{r.bank_name || 'Not recorded'}</span></td>
                    <td style={{ padding: CELL_PAD, fontSize: 11.5, color: t.textSecondary, whiteSpace: 'nowrap' }}><span className="pr-ellip" style={{ maxWidth: 74 }} title={r.received_by || undefined}>{r.received_by || '—'}</span></td>
                  </tr>
                  {/* Client review (#11) — the open Multiple Payment: one line
                      per Payment Type, its amount under Amount and its date(s)
                      under Payment Date. */}
                  {expandedIds.has(r.id) && partsOf(r).map((p, i) => {
                    const months = p.emi_months ?? [];
                    const cleared = months.filter((m) => m.completes).length;
                    const note = months.length ? `${cleared || months.length} EMI${(cleared || months.length) > 1 ? 's' : ''}${months.some((m) => !m.completes) ? ' (part)' : ''}` : p.payment_type === 'AnnualAmount' || p.payment_type === 'AnnualAmount1' ? 'Booster' : 'One-time';
                    return (
                      <tr key={`${r.id}-p${i}`} style={{ height: 28, background: isDark ? 'rgba(15,107,107,0.12)' : '#f0faf9', whiteSpace: 'nowrap' }}>
                        <td colSpan={5} style={{ padding: '2px 8px', textAlign: 'right', fontSize: 10.5, fontWeight: 700, color: 'var(--brand-ink)' }}>
                          {i === 0 ? `${partsOf(r).length} types in this entry` : ''}
                        </td>
                        <td style={{ padding: '2px 8px', borderLeft: '2px solid #99d5cf' }}>
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md font-semibold" style={{ background: '#2563eb', color: '#fff', fontSize: 10.5 }} title={emiCoverageTooltip(p.emi_months as never) || undefined}>{partLabel(p)}</span>
                        </td>
                        <td style={{ padding: '2px 8px', fontSize: 11, color: t.textSecondary }}>{note}</td>
                        <td style={{ padding: '2px 8px', fontSize: 12, fontWeight: 700, color: t.textPrimary, fontVariantNumeric: 'tabular-nums' }}>{rupee(p.amount)}</td>
                        <td style={{ padding: '2px 8px', fontSize: 11.5, color: t.textPrimary }} title={months.map((m) => `${emiDateText(m.date)} · ${rupee(m.applied)}`).join('\n') || undefined}>
                          {months.length ? <>{emiDateText(months[0].date)}{months.length > 1 && <MoreBadge n={months.length - 1} />}</> : '—'}
                        </td>
                        <td colSpan={4} />
                      </tr>
                    );
                  })}
                  </React.Fragment>
                ))
              )}
              {/* Invisible sentinel row — scrolling near it loads the next 100. */}
              {!loading && hasMoreRows && (
                <tr ref={lazyLoadSentinelRef} aria-hidden="true"><td colSpan={13} style={{ padding: 0, border: 'none', height: pendingRowsHeight, verticalAlign: 'top' }} /></tr>
              )}
            </tbody>
          </table>
        </div>

        {/* ── Totals bar — per-category sums for every row matching the
            current filters (all rows, not just the loaded ones), same query
            as the table. Outside the table's horizontal scroll area, full
            card width, always one line (see TotalsBar). ── */}
        {/* V_31.0 — the totals stay in view at the bottom of the screen
            while the list scrolls (sticky), not only after the last row. */}
        {!loading && rows.length > 0 && (
          <div className="pr-totals-sticky">
          {categorySummaryError ? (
            <div style={{ padding: '10px 12px', background: TOTALS_ROW_BG, color: '#fff', fontSize: 13, fontWeight: 800 }}>
              Failed to load totals.{' '}
              <button type="button" onClick={fetchCategorySummary} style={{ fontWeight: 700, textDecoration: 'underline', cursor: 'pointer', background: 'none', border: 'none', color: '#fff', fontSize: 12, padding: 0 }}>
                Retry
              </button>
            </div>
          ) : (
            <TotalsBar items={totalsFooterCells.map((c) => ({ key: c.key, label: c.label, value: categorySummary ? rupee(categorySummary[c.key] ?? 0) : '…', grand: c.key === 'total' }))} />
          )}
          </div>
        )}

        {total > 0 && (
          <div className="flex items-center justify-center px-4 py-3" style={{ borderTop: `1px solid ${t.divider}`, fontSize: 12, color: t.textSecondary }}>
            {loadingMore ? 'Loading more…' : `Showing ${rows.length} of ${total}${hasMoreRows ? ' — scroll down to load more' : ''}`}
          </div>
        )}
      </div>

      {showReconcile && <ReconcileModal t={t} onClose={() => setShowReconcile(false)} />}

      {/* ── View Receipt popup ────────────────────────────────────────── */}
      {receiptPreview && (
        <PaymentReceiptViewModal
          data={receiptPreview}
          onClose={() => setReceiptPreview(null)}
          onDownload={() => {
            if (!receiptPreview.transaction.is_approved) { toast.error('Receipt is available after admin approval.'); return; }
            exportPaymentReceiptPdf(receiptPreview);
          }}
        />
      )}
      {historyFor && (
        <CustomerPaymentHistoryModal t={t} isDark={isDark} customerId={historyFor.id} customerName={historyFor.name}
          customerCode={historyFor.code} unit={historyFor.unit} vars={cssVars} onClose={() => setHistoryFor(null)} />
      )}
    </div>
  );
};

export default PaymentReceivedPage;
