// ==========================================
// DREAM GROUP CRM - PAYMENT DUES PAGE
// ==========================================
// A flat, per-due-item list across every customer — GET /payments/due-list-
// detailed (payment.service.ts's getDueListDetailed), one row per overdue
// installment/one-time amount rather than one row per customer. "Add
// Payment Details" posts through the EXISTING, already-battle-tested
// POST /api/payments (collectPayment) — none of that carry-forward math is
// touched here. A newly collected payment already starts unapproved
// (is_approved defaults false) regardless of who collects it, so submitting
// here already moves it into Payment Approvals — no extra wiring needed for
// that hand-off; it's how collectPayment already behaves everywhere else.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from '@/utils/toast';
import { IconType } from 'react-icons';
import {
  MdPayments, MdRefresh, MdDownload, MdClose, MdKeyboardArrowDown,
  MdReceiptLong, MdSchedule, MdVpnKey, MdAccountBalanceWallet, MdNoteAdd,
  MdSearch, MdStars, MdWorkspacePremium, MdForum, MdEvent, MdPerson, MdAccessTime,
  MdEventAvailable, MdUpcoming, MdExpandMore, MdChevronRight, MdHistory, MdErrorOutline, MdToday, MdNotificationsActive, MdCalendarMonth, MdCreditCard, MdGridView } from 'react-icons/md';

import { useAppDispatch } from '../../../../hooks';
import { setPageTitle } from '../../../../redux/slices/uiSlice';
import { AppTheme } from '../../../../styles/theme';
import CustomerPaymentHistoryModal from '../../../../components/common/CustomerPaymentHistoryModal';
import { useAppearanceTokens } from '../../../../styles/appearanceTokens';
import { useInfiniteScroll } from '../../../../hooks/useInfiniteScroll';
import { useAccessProfile } from '../../../../hooks/useAccessProfile';
import { ValidationErrorSummary } from '../../../../components/common/ValidationErrorSummary';
import StatCard from '../../../../components/masters/StatCard';
import {
  fetchDueListDetailed, collectPayment, fetchDefaultAmount, fetchEmiPreview, EmiPreview, DueListDetailRow, AssigneeRef,
  fetchCustomerDueGrid, collectMultiPayment, MultiPaymentType,
} from '../../../../services/paymentService';
import { fetchAllCustomerDetails } from '../../../../services/customerDetailsService';
import { FetchBuildingList } from '../../../../services/buildingService';
import { tasksService, Task } from '../../../../services/tasksService';
import { fetchCustomerRemindersSent, ReminderLogRow } from '../../../../services/remindersService';
import { Customer, PaymentFor, CollectPaymentPayload, Building } from '../../../../types/index';
import { useRoleBasePath } from '../../../../hooks/useRoleBasePath';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '../../../../constants';
import { toLocalYmd, formatDate, resolveThumbUrl, unitShort } from '../../../../utils';
import CustomerEmiScheduleModal from '../../../../components/common/CustomerEmiScheduleModal';
import JointOwnerBadge from '../../../../components/common/JointOwnerBadge';
import CustomerCodeBadge from '../../../../components/common/CustomerCodeBadge';
import SortHeaderButton, { nextSortDir, type SortDir } from '../../../../components/common/SortHeaderButton';
import { DataScope, setDataScope } from '../../../../utils/dataScope';
import { employeeBackdateMinYmd, serverTodayYmd, serverYmdPlusDays } from '../../../../utils/serverTime';
import { cssRect } from '../../../../utils/appZoom';
import './DueReport.css';
import DueCircles from './DueCircles';
import { DUE_STATUS, DueStatus } from './dueColors';
import DateInput from '../../../../components/common/DateInput';

type Theme = AppTheme;

// ── Small local searchable dropdown — same "type to filter, click to
// pick" shape used across this app's other pickers. Its options panel used
// to render `position:absolute` inside the toolbar's own `overflowX:'auto'`
// wrapper — setting only overflow-x (leaving overflow-y at its default)
// makes the browser clip BOTH axes per the CSS spec, so the panel was
// getting clipped/hidden behind the table below it. Portaling to
// document.body (position:fixed, computed from the field's own bounding
// rect on open) escapes that clipped container entirely — same fix already
// applied to CustomerDetailsListPage's/CustomerDetailsCrudPage's own
// SearchableSelect. ───────────────────────────────────────────────────────
const SearchableSelect: React.FC<{
  t: Theme; placeholder: string; options: string[]; value: string; onChange: (v: string) => void; disabled?: boolean;
}> = ({ t, placeholder, options, value, onChange, disabled }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => { setQuery(value); }, [value]);

  const openDropdown = () => {
    if (disabled) return;
    const r = cssRect(ref.current);
    if (r) setMenuPos({ top: r.bottom + 4, left: r.left, width: r.width });
    setOpen(true);
  };

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ref.current && !ref.current.contains(target) && !(target as HTMLElement).closest?.('[data-due-report-select-menu]')) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    if (!open) return;
    const reposition = () => {
      const r = cssRect(ref.current);
      if (r) setMenuPos({ top: r.bottom + 4, left: r.left, width: r.width });
    };
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open]);

  const filtered = options.filter((o) => o?.toLowerCase().includes(query.toLowerCase()));

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl" style={{ background: disabled ? t.insetBg : t.inputBg, border: `1px solid ${t.inputBorder}`, cursor: disabled ? 'not-allowed' : 'text' }}
        onClick={openDropdown}>
        <input type="text" placeholder={placeholder} value={query} disabled={disabled}
          onFocus={openDropdown}
          onChange={(e) => { setQuery(e.target.value); onChange(e.target.value); openDropdown(); }}
          style={{ background: 'transparent', border: 'none', outline: 'none', color: t.inputText, fontSize: 12, width: '100%' }} />
        {value && !disabled && (
          <button type="button" onClick={(e) => { e.stopPropagation(); onChange(''); setQuery(''); }}
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.textSecondary, padding: 0, display: 'flex', flexShrink: 0 }}>
            <MdClose size={15} />
          </button>
        )}
        <MdKeyboardArrowDown size={16} style={{ color: t.textSecondary, flexShrink: 0 }} />
      </div>
      {open && !disabled && menuPos && filtered.length > 0 && createPortal(
        <div data-due-report-select-menu
          style={{ position: 'fixed', top: menuPos.top, left: menuPos.left, width: menuPos.width, zIndex: 200, maxHeight: 240, overflowY: 'auto', background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.12)', padding: '4px 0' }}>
          {filtered.slice(0, 50).map((opt) => (
            <button key={opt} type="button" onClick={() => { onChange(opt); setQuery(opt); setOpen(false); }}
              className="w-full text-left px-3.5 py-2 text-sm" style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.textPrimary, fontFamily: t.fontFamily }}>
              {opt}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
};

// ── Status filter dropdown — custom (not a native <select>) because native
// <option> elements can't take a rounded, colored background in any
// browser. Each status option renders as a pill in its fixed STATUS_COLORS
// color (Overdue dark red, Due Today green, Upcoming yellow); "All Status" stays
// neutral. Portaled for the same toolbar-clipping reason as SearchableSelect.
const STATUS_FILTER_OPTIONS: { value: DueStatusFilter; label: string }[] = [
  { value: 'all', label: 'All Status' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'due_today', label: 'Due Today' },
  { value: 'upcoming', label: 'Upcoming' },
];

const StatusPillSelect: React.FC<{
  t: Theme; value: DueStatusFilter; onChange: (v: DueStatusFilter) => void;
}> = ({ t, value, onChange }) => {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const ref = useRef<HTMLButtonElement>(null);

  const place = () => {
    const r = cssRect(ref.current);
    if (r) setMenuPos({ top: r.bottom + 4, left: r.left, width: Math.max(r.width, 140) });
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (ref.current?.contains(target) || target.closest?.('[data-due-status-menu]')) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  const current = STATUS_FILTER_OPTIONS.find((o) => o.value === value) ?? STATUS_FILTER_OPTIONS[0];
  const pillStyle = (v: DueStatusFilter): React.CSSProperties => v === 'all'
    ? { background: 'transparent', color: t.inputText }
    : { background: STATUS_COLORS[v], color: STATUS_TEXT_COLORS[v], fontWeight: 700 };

  return (
    <>
      <button ref={ref} type="button" aria-haspopup="listbox" aria-expanded={open}
        onClick={() => { if (open) { setOpen(false); } else { place(); setOpen(true); } }}
        className="flex items-center justify-between gap-1"
        style={{ width: '100%', background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 10, padding: '5px 8px', fontSize: 12, cursor: 'pointer', outline: 'none', minHeight: 36 }}>
        <span style={{ ...pillStyle(current.value), borderRadius: 999, padding: '3px 10px', whiteSpace: 'nowrap' }}>{current.label}</span>
        <MdKeyboardArrowDown size={16} style={{ color: t.textSecondary, flexShrink: 0 }} />
      </button>
      {open && menuPos && createPortal(
        <div data-due-status-menu role="listbox"
          style={{ position: 'fixed', top: menuPos.top, left: menuPos.left, width: menuPos.width, zIndex: 200, background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.12)', padding: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {STATUS_FILTER_OPTIONS.map((o) => (
            <button key={o.value} type="button" role="option" aria-selected={o.value === value}
              onClick={() => { onChange(o.value); setOpen(false); }}
              className="w-full text-left"
              style={{
                ...pillStyle(o.value), border: 'none', borderRadius: 8, padding: '7px 12px', fontSize: 12, cursor: 'pointer', fontFamily: t.fontFamily,
                outline: o.value === value ? `2px solid ${o.value === 'all' ? t.inputBorder : STATUS_COLORS[o.value]}` : 'none', outlineOffset: 1,
              }}>
              {o.label}
            </button>
          ))}
        </div>,
        document.body
      )}
    </>
  );
};

const rupee = (n: number): string => `₹${n.toLocaleString('en-IN')}`;
// V_31.0 (client review) — the EMI preview under the Amount: "2.5 EMIs",
// "Dec 26, Nov 26, Oct 26 (part)", and the full split in its tooltip.
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthShort = (ymd: string | null): string => {
  const m = ymd ? /^(\d{4})-(\d{2})/.exec(ymd) : null;
  return m ? `${MONTHS_SHORT[Number(m[2]) - 1]} ${m[1].slice(2)}` : '—';
};
const emiCountText = (n: number): string => `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, '')} EMI${n === 1 ? '' : 's'}`;
// The months, short: "Dec 26" or "Dec 26 → Oct 26" (first → last paid).
const emiMonthsText = (p: EmiPreview): string => {
  const first = monthShort(p.months[0]?.date ?? null);
  const last = monthShort(p.months[p.months.length - 1]?.date ?? null);
  return p.months.length > 1 ? `${first} → ${last}` : first;
};
const emiPreviewTitle = (p: EmiPreview): string => [
  `This amount covers ${emiCountText(p.emis)} — this month's EMI first, then older dues (newest first):`,
  ...p.months.map((m) => `${monthShort(m.date)}: ${rupee(m.amount)} of ${rupee(m.installment)}${m.completes ? '' : ' (part)'}`),
].join('\n');

const formatAmountDisplay = (v: string): string => {
  if (!v) return '';
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : v;
};

// ── Stat box spec — feeds the shared gradient StatCard component (same
// saturated-gradient look used site-wide, e.g. Building Master's summary
// row) instead of a bespoke flat card. ──────────────────────────────────
interface StatBoxSpec { label: string; value: number; color: string; icon: IconType; }
const STATUS_BOX_ICON: Record<DueStatus, IconType> = { overdue: MdErrorOutline, due_today: MdToday, upcoming: MdUpcoming };

// ── "Payment For" options shown on the Add Payment Details form — richer,
// friendlier labels than PAYMENT_FOR_OPTIONS (used elsewhere for the raw
// enum), with "Extra Pay" mapped to EMIAmount + is_advance_pay: true. Since
// V_25.0 the server keeps Extra Pay as its own payment, separate from EMIs
// (it no longer settles or reduces any EMI). ───────────────────────────────────────────────────────────────
interface PaymentForUiOption { key: string; label: string; value: PaymentFor; isAdvance?: boolean; }
// V_23.0 — "Monthly Installment" split into "EMI Before"/"EMI After" to
// mirror the Booster Before/After pair. Both cosmetic options submit the
// SAME underlying value (EMIAmount) to collectPayment: the backend's
// due-list already computes/labels installments as "EMI Before"/"EMI
// After" depending on where they fall in the customer's schedule
// (payment.service.ts's getDueListDetailed), but collectPayment itself
// has no before/after concept — it just settles whichever EMI
// installment is next due regardless of which label was picked here.
// V_26.0 — in the order the dues fall: Booking, Remaining Booking, EMI
// Before, Booster Before, Possession, EMI After, Booster After.
const PAYMENT_FOR_UI_OPTIONS: PaymentForUiOption[] = [
  { key: 'booking', label: 'Booking Amount', value: 'BookingAmount' },
  { key: 'pay_after_booking', label: 'Remaining Booking Amount', value: 'PayAfterbooking' },
  { key: 'emi_before', label: 'EMI Before', value: 'EMIAmount' },
  { key: 'booster_before', label: 'Booster Before', value: 'AnnualAmount' },
  { key: 'possession', label: 'Possession Amount', value: 'PossessionAmount' },
  { key: 'emi_after', label: 'EMI After', value: 'EMIAmount' },
  { key: 'booster_after', label: 'Booster After', value: 'AnnualAmount1' },
  { key: 'extra_pay', label: 'Extra Pay', value: 'EMIAmount', isAdvance: true },
];
const MODE_OF_PAYMENT_OPTIONS = ['Cash', 'Cheque', 'Online', 'Other'];

// Friendly label + color per payment_for_key, reused by both the top
// category boxes (click-to-filter) and the table's own Payment For column
// badge — same convention PaymentUpcomingPage uses. EMIAmount's own label
// here is only a fallback; EMI rows are actually labeled "EMI Before"/
// "EMI After" via getPaymentForDisplay() below, using the SAME color for
// both phases so they read as one grouped category (per explicit request),
// distinguished only by their text label.
//
// EMIAmount's color is a fixed hex, deliberately NOT var(--brand-ink) —
// that reads the active Appearance theme's accent, so switching themes
// changed the EMI Before/After badge's color while every other category
// here stayed fixed. Every category badge on this page is a plain fixed
// color now, matching the other four.
const PAYMENT_FOR_KEY_META: Record<PaymentFor, { label: string; color: string; icon: IconType }> = {
  EMIAmount: { label: 'EMI Before', color: '#2563eb', icon: MdPayments },
  BookingAmount: { label: 'Booking Amount', color: '#dc2626', icon: MdReceiptLong },
  PayAfterbooking: { label: 'Remaining Booking Amount', color: '#ea580c', icon: MdSchedule },
  PossessionAmount: { label: 'Possession Amount', color: '#7c3aed', icon: MdVpnKey },
  AnnualAmount: { label: 'Booster Before', color: '#16a34a', icon: MdStars },
  AnnualAmount1: { label: 'Booster After', color: '#0d9488', icon: MdWorkspacePremium },
};

// V_26.0 — the order dues are shown in (cards, top boxes).
const DUE_ORDER = ['BookingAmount', 'PayAfterbooking', 'EMI Before', 'AnnualAmount', 'PossessionAmount', 'EMI After', 'AnnualAmount1'];
const dueRank = (r: { payment_for_key: PaymentFor; payment_for: string }): number =>
  DUE_ORDER.indexOf(r.payment_for_key === 'EMIAmount' ? (r.payment_for === 'EMI After' ? 'EMI After' : 'EMI Before') : r.payment_for_key);

// A row's displayed Payment-For label/color — EMI rows show "EMI Before"/
// "EMI After" (from the backend's own payment_for label) instead of the
// generic EMIAmount fallback, while keeping the SAME color for both so the
// pair reads as one grouped/background treatment.

const getPaymentForDisplay = (r: { payment_for_key: PaymentFor; payment_for: string }): { label: string; color: string } => {
  if (r.payment_for_key === 'EMIAmount') {
    return { label: r.payment_for === 'EMI After' ? 'EMI After' : 'EMI Before', color: PAYMENT_FOR_KEY_META.EMIAmount.color };
  }
  return { label: PAYMENT_FOR_KEY_META[r.payment_for_key].label, color: PAYMENT_FOR_KEY_META[r.payment_for_key].color };
};

// Category filter (top stat boxes' click-to-filter) needs to distinguish
// EMI's two phases even though they share one payment_for_key.
type CategoryFilterKey = Exclude<PaymentFor, 'EMIAmount'> | 'EMI Before' | 'EMI After';
const matchesCategoryFilter = (r: { payment_for_key: PaymentFor; payment_for: string }, key: CategoryFilterKey): boolean =>
  key === 'EMI Before' || key === 'EMI After' ? (r.payment_for_key === 'EMIAmount' && getPaymentForDisplay(r).label === key) : r.payment_for_key === key;

type DueStatusFilter = 'all' | 'overdue' | 'due_today' | 'upcoming';

// Single source of truth for the 3 status colors used everywhere on this
// page — the Payment Details column's badges (both the payment-type pill
// AND the status pill, which must always match/be driven by status, not
// payment-type) and the "All Status" filter dropdown's option pills. Plain
// hex literals, not derived from the theme/appearance object `t`, so they
// never change on theme/appearance switches (by design, per requirement).
const STATUS_COLORS: Record<DueStatus, string> = {
  overdue: DUE_STATUS.overdue.bg, due_today: DUE_STATUS.due_today.bg, upcoming: DUE_STATUS.upcoming.bg,
};
// Text drawn on each status colour (dark on yellow, white on the others).
const STATUS_TEXT_COLORS: Record<DueStatus, string> = {
  overdue: DUE_STATUS.overdue.fg, due_today: DUE_STATUS.due_today.fg, upcoming: DUE_STATUS.upcoming.fg,
};

// Follow-up History: entries grouped under the day they were logged
// (dd/mm/yyyy), oldest day first and oldest entry first within a day —
// read top to bottom like a chat log.
// Reminder log's payment_for key → the words shown in follow-up history.
const paymentForText = (k: string): string => ({
  EMIAmount: 'EMI', BookingAmount: 'Booking Amount', PayAfterbooking: 'Remaining Booking Amount', PossessionAmount: 'Possession Amount',
  AnnualAmount: 'Booster Before', AnnualAmount1: 'Booster After',
} as Record<string, string>)[k] ?? k;

const groupByDay = (tasks: Task[]): [string, Task[]][] => {
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    const day = formatDate(task.created_at);
    const list = groups.get(day);
    if (list) list.push(task); else groups.set(day, [task]);
  }
  return Array.from(groups.entries());
};
const formatTime = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
};

// Duration column: the period a due has been outstanding, month-wise.
// From = the first unpaid due date. To = From + the number of months
// pending, so a due always spans at least one month (From and To are never
// the same day):
//  - EMI rows use their own "N Months" count (the badge shown above it);
//  - one-time dues (Booking, Remaining Booking, Possession, Boosters) count
//    the full months since the due date on the server's calendar, minimum 1.
// e.g. due 10/07/26, unpaid for 2 months → (From - 10/07/26, To - 10/09/26);
// a 1-month EMI due 10/09/26 → (From - 10/09/26, To - 10/10/26).
// Month steps keep the same day, clamped to shorter months (31st → 30th).
// Shown as DD/MM/YYYY.
const parseDmy = (dmy: string): [number, number, number] | null => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dmy);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};
const shortDmy = (d: number, m: number, y: number) => `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
const addMonthsDmy = ([d, m, y]: [number, number, number], k: number): [number, number, number] => {
  const y2 = y + Math.floor((m - 1 + k) / 12);
  const m2 = ((m - 1 + k) % 12) + 1;
  return [Math.min(d, new Date(y2, m2, 0).getDate()), m2, y2];
};
const durationText = (from: string, monthsPending: number | null, to?: string | null, isEmi = true): string => {
  const f = parseDmy(from);
  if (!f) return `(From - ${from})`;
  // Consolidated booster rows (several installments that are not a month
  // apart): From = the first one, To = a month after the last one — for an
  // EMI group that is the same date as From + months.
  const last = !isEmi && monthsPending && monthsPending > 1 && to ? parseDmy(to) : null;
  if (last) {
    const t = addMonthsDmy(last, 1);
    return `(From - ${shortDmy(f[0], f[1], f[2])}, To - ${shortDmy(t[0], t[1], t[2])})`;
  }
  let months = monthsPending && monthsPending > 0 ? monthsPending : 0;
  if (!months) {
    // Full months elapsed since the due date, on the server's calendar.
    const [ty, tm, td] = serverTodayYmd().split('-').map(Number);
    let elapsed = (ty - f[2]) * 12 + (tm - f[1]);
    if (td < addMonthsDmy(f, elapsed)[0] && elapsed > 0) elapsed--;
    months = Math.max(1, elapsed);
  }
  const t = addMonthsDmy(f, months);
  return `(From - ${shortDmy(f[0], f[1], f[2])}, To - ${shortDmy(t[0], t[1], t[2])})`;
};

// Follow-up History date colors, cycled per date group: solid for the date
// badge and entry stripe, soft for lines/borders, tint for the entry cards
// (translucent so it works on both light and dark themes).
const HISTORY_DAY_TONES = [
  { solid: '#2563eb', soft: 'rgba(37,99,235,0.28)', tint: 'rgba(37,99,235,0.07)' },
  { solid: '#9333ea', soft: 'rgba(147,51,234,0.28)', tint: 'rgba(147,51,234,0.07)' },
  { solid: '#ea580c', soft: 'rgba(234,88,12,0.28)', tint: 'rgba(234,88,12,0.07)' },
  { solid: '#0d9488', soft: 'rgba(13,148,136,0.28)', tint: 'rgba(13,148,136,0.07)' },
  { solid: '#db2777', soft: 'rgba(219,39,119,0.28)', tint: 'rgba(219,39,119,0.07)' },
];

// Rows rendered per lazy-load batch (initial view and each scroll step).
const DUE_BATCH_SIZE = 100;

// ── Row shape the table renders, built from a DueListDetailRow (overdue,
// due today, or upcoming within its early-visibility window). ────────────
interface DisplayRow {
  key: string;
  /** EMI groups: covered by an earlier over-payment / part payment (see payment.service.ts). */
  carried_forward_amount?: number;
  part_paid_amount?: number;
  customer_id: number; customer_code: string; customer_name: string;
  email: string | null; mobile_number: string | null;
  assigned_employee_name: string | null; assigned_employee_code: string | null;
  assigned_head: AssigneeRef | null; assigned_sub: AssigneeRef | null;
  company_name: string | null; project_name: string | null; location: string | null;
  building_name: string | null; wing_name: string | null; flat_no: string | null;
  payment_for: string; payment_for_key: PaymentFor;
  amount: number;
  months_pending: number | null;
  per_month_amount: number | null;
  statusLabel: string; statusColor: string; statusTextColor: string;
  detailText: string;
  dueRow?: DueListDetailRow;
}

// Payment Due is grouped by customer: one grid row per customer, with that
// customer's dues (each with Payment Details / Duration / Total Amount)
// shown when the row is expanded.
interface CustomerGroup {
  customer_id: number; customer_code: string; customer_name: string;
  mobile_number: string | null;
  customer_image: string | null;
  assigned_employee_name: string | null; assigned_employee_code: string | null;
  assigned_head: AssigneeRef | null; assigned_sub: AssigneeRef | null;
  company_name: string | null; project_name: string | null; location: string | null;
  building_name: string | null; wing_name: string | null; flat_no: string | null;
  items: DisplayRow[];
  total: number;
  statusColor: string; statusTextColor: string;
  extraBalance: number;
  reminders: NonNullable<DueListDetailRow['reminders']>;
}
const STATUS_RANK: Record<string, number> = { overdue: 3, due_today: 2, upcoming: 1 };
// Is this due assigned to `name` — as the Head (Admin's assignment), the
// sub-assigned Executive, or the latest assignee.
// "Wing 1" stays "Wing 1"; a bare "A" becomes "A Wing" (no "Wing 1 Wing").
const wingLabel = (w: string | null | undefined): string | null => (w ? (/wing/i.test(w) ? w : `${w} Wing`) : null);

const assignedTo = (r: { assigned_employee_name?: string | null; assigned_head?: AssigneeRef | null; assigned_sub?: AssigneeRef | null }, name: string): boolean =>
  r.assigned_employee_name === name || r.assigned_head?.name === name || r.assigned_sub?.name === name;

// Every due but the EMI shows only its due date(s), no From/To range
// (V_26.0: Remaining Booking and Possession too — they fall due once).
const showsDueDateOnly = (k: PaymentFor) => k !== 'EMIAmount';
const dueDateText = (r: DisplayRow): string => {
  const from = r.dueRow?.due_date_from || '';
  const to = r.dueRow?.due_date_to || '';
  if (r.months_pending && r.months_pending > 1 && to && to !== from) return `Due Dates: ${from} – ${to} (${r.months_pending} installments)`;
  return `Due Date: ${from || '—'}`;
};

// ── V_26.0 — one due on the expanded row, written so it reads at once:
// "₹3,60,000 to collect · 8 EMIs overdue", then at most a few lines —
// a part-paid EMI on its own line ("5th EMI · ₹50,000 − ₹40,000 paid →
// ₹10,000 left"), and the untouched EMIs grouped ("6th – 12th EMI ·
// 7 × ₹50,000 → ₹3,50,000 left"). "Show EMI-wise" lists every EMI.
// The figures are the due list's own (emi_lines); nothing is recalculated.
const ordinal = (n: number): string => {
  const v = n % 100;
  return `${n}${v >= 11 && v <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
};
type EmiLine = { n: number; date: string; amount: number; left: number };
type CardLine = { key: string; title: string; sub: string; left: number; paid?: number; awaiting?: number };

function emiCardLines(lines: EmiLine[], awaiting: number, emiWise: boolean, unit = 'EMI'): CardLine[] {
  const out: CardLine[] = [];
  let run: EmiLine[] = [];
  const flush = () => {
    if (run.length === 0) return;
    const first = run[0]; const last = run[run.length - 1];
    out.push(run.length === 1
      ? { key: `e${first.n}`, title: `${ordinal(first.n)} ${unit} · due ${first.date}`, sub: 'nothing paid yet', left: first.left }
      : { key: `e${first.n}-${last.n}`, title: `${ordinal(first.n)} – ${ordinal(last.n)} ${unit} · ${run.length} × ${rupee(first.amount)}`,
          sub: `due ${first.date} to ${last.date} · nothing paid yet`, left: run.reduce((s, l) => s + l.left, 0) });
    run = [];
  };
  for (const l of lines) {
    const paid = l.amount - l.left;
    // Grouping only joins untouched EMIs of the same amount.
    if (paid <= 0 && !emiWise && (run.length === 0 || run[0].amount === l.amount)) { run.push(l); continue; }
    flush();
    if (paid > 0) {
      out.push({ key: `e${l.n}`, title: `${ordinal(l.n)} ${unit} · due ${l.date}`, sub: '', left: l.left, paid, awaiting: Math.min(paid, awaiting) });
    } else {
      out.push({ key: `e${l.n}`, title: `${ordinal(l.n)} ${unit} · due ${l.date}`, sub: 'nothing paid yet', left: l.left });
    }
  }
  flush();
  return out;
}

const DueCard: React.FC<{ t: AppTheme; r: DisplayRow; textColor: string; emiWise: boolean; onToggleEmiWise: () => void }> = ({ t, r, textColor, emiWise, onToggleEmiWise }) => {
  const meta = PAYMENT_FOR_KEY_META[r.payment_for_key];
  const Icon = meta.icon;
  const category = r.dueRow?.due_category;
  const lines = r.dueRow?.emi_lines ?? [];
  const isBooster = r.payment_for_key === 'AnnualAmount' || r.payment_for_key === 'AnnualAmount1';
  // V_26.0 — several pending boosters are listed like EMIs (with "Show all").
  const isEmi = (r.payment_for_key === 'EMIAmount' || isBooster) && lines.length > 0;
  const count = r.months_pending ?? 0;
  const unit = isBooster ? 'booster' : 'EMI';
  const cardLines = isEmi ? emiCardLines(lines, r.dueRow?.part_paid_awaiting_amount ?? 0, emiWise, isBooster ? 'Booster' : 'EMI') : [];
  const groupedAway = isEmi && !emiWise && cardLines.length < lines.length;
  const verb = category === 'upcoming' ? 'upcoming' : category === 'due_today' ? 'due today' : 'overdue';
  const lineStyle: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: 8, padding: '4px 0', borderTop: `1px dashed ${t.surfaceBorder}`, fontSize: 11.5 };
  const muted: React.CSSProperties = { color: t.textSecondary, fontSize: 10.5, fontWeight: 500 };
  return (
    <div className="due-card" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderLeft: `3px solid ${r.statusColor}` }}>
      <div className="flex items-center gap-1.5" style={{ color: textColor, fontWeight: 800, fontSize: 12, flexWrap: 'wrap' }}>
        <Icon size={13} style={{ color: getPaymentForDisplay(r).color }} />
        <span>{getPaymentForDisplay(r).label}</span>
        <span style={{ padding: '0 6px', borderRadius: 999, fontSize: 9.5, fontWeight: 800, lineHeight: 1.5, border: `1px solid ${textColor}` }}>{r.statusLabel}</span>
      </div>
      <div style={{ margin: '3px 0 2px', color: textColor, fontWeight: 800, fontSize: 14 }}>
        {rupee(r.amount)} {category === 'upcoming' ? '' : 'to collect'}
        {count > 1 && (
          <span style={{ ...muted, fontSize: 11, fontWeight: 600 }}> · {count} {unit}s {verb}{r.per_month_amount ? ` · ${rupee(r.per_month_amount)} each` : ''}</span>
        )}
      </div>
      {isEmi ? (
        <>
          {cardLines.map((l) => (
            <div key={l.key} style={lineStyle}>
              <div style={{ minWidth: 0, color: t.textPrimary }}>
                {l.title}
                <div style={muted}>
                  {l.paid ? (
                    (() => {
                      // The credit on this EMI: carried forward from an earlier
                      // over-payment and / or part payments towards it.
                      const carried = Math.min(l.paid, r.dueRow?.carried_forward_amount ?? 0);
                      const part = l.paid - carried;
                      const green = { color: '#16a34a', fontWeight: 700 } as const;
                      return (
                        <>
                          {rupee(l.paid + l.left)}
                          {carried > 0 && <> − <span style={green}>{rupee(carried)} already paid</span></>}
                          {part > 0 && <> − <span style={green}>{rupee(part)} paid</span></>}
                          {(l.awaiting ?? 0) > 0 && <div style={{ color: '#b45309', fontWeight: 600 }}>{rupee(l.awaiting!)} awaiting approval</div>}
                        </>
                      );
                    })()
                  ) : l.sub}
                </div>
              </div>
              <div style={{ color: textColor, fontWeight: 800, whiteSpace: 'nowrap' }}>{rupee(l.left)} left</div>
            </div>
          ))}
          {(groupedAway || emiWise) && lines.length > 1 && (
            <button type="button" onClick={onToggleEmiWise}
              style={{ background: 'none', border: 'none', padding: '3px 0 0', cursor: 'pointer', fontSize: 11, fontWeight: 700, color: 'var(--brand-ink)' }}>
              {emiWise ? '▾ Show grouped' : isBooster ? `▸ Show all (${lines.length})` : `▸ Show EMI-wise (${lines.length})`}
            </button>
          )}
        </>
      ) : (
        <div style={lineStyle}>
          <div style={{ ...muted, fontSize: 11 }}>{showsDueDateOnly(r.payment_for_key) || category === 'upcoming' ? dueDateText(r) : r.detailText}</div>
        </div>
      )}
    </div>
  );
};

const DueReportPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const [historyFor, setHistoryFor] = useState<{ id: number | string; name: string; code?: string | null; unit?: string } | null>(null);
  const { isDark, t, cssVars } = useAppearanceTokens();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const buildingNames = useMemo(() => Array.from(new Set(buildings.filter((b) => b.is_active).map((b) => b.building_name))), [buildings]);

  // Declared up here (rather than down with the rest of the Add Payment
  // Details state below) because V_23.0 item 6 makes this ALSO drive a
  // table filter (see filteredDueRows/anyFilterApplied/clearAllFilters,
  // all of which are declared before the Add Payment block) — selecting a
  // customer in the Add Payment form narrows the table to that customer.
  const [apCustomerSearch, setApCustomerSearch] = useState('');
  const [apCustomerId, setApCustomerId] = useState<string | null>(null);

  const [dueRows, setDueRows] = useState<DueListDetailRow[]>([]);
  const [loadingDueList, setLoadingDueList] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  // ── Follow-up — ONE open follow-up per customer (note + date + assignee,
  // backed by the Task entity's customer_id). It applies to every due row of
  // that customer: scheduling it from the "EMI Before" row also shows it on
  // the same customer's "Booking Amount" row. Opening the popup for a
  // customer who already has one edits (reschedules) that follow-up instead
  // of adding a second one — previously a reschedule created a new task
  // while the row kept showing the older, sooner one, so the date looked
  // like it never changed.
  interface FollowUpTarget { customer_id: number | string; customer_name: string; customer_code: string }
  const [followUpRow, setFollowUpRow] = useState<FollowUpTarget | null>(null);
  const [followUpEditing, setFollowUpEditing] = useState<Task | null>(null);
  const [followUpNote, setFollowUpNote] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [followUpSubmitting, setFollowUpSubmitting] = useState(false);
  const [followUpListOpen, setFollowUpListOpen] = useState(false);


  const [pendingFollowUps, setPendingFollowUps] = useState<Task[]>([]);

  const fetchFollowUpCounts = useCallback(async () => {
    try {
      setPendingFollowUps(await tasksService.fetchTasks({ status: 'pending', kind: 'follow_up' }));
    } catch { /* list/badge just keep their last known state if this fails */ }
  }, []);

  // Soonest still-open follow-up per customer — what each row displays.
  const followUpByCustomer = useMemo(() => {
    const map = new Map<string, Task>();
    for (const task of pendingFollowUps) {
      if (task.customer_id == null) continue;
      const key = String(task.customer_id);
      const existing = map.get(key);
      // No due date sorts last: a dated follow-up is the more useful one
      // to surface when a customer has several open.
      if (!existing || (task.due_date ?? '9999') < (existing.due_date ?? '9999')) map.set(key, task);
    }
    return map;
  }, [pendingFollowUps]);

  // "Take Follow Ups" list — every customer's open follow-up, soonest first,
  // whatever date it's on (not just today/tomorrow).
  const followUpListTasks = useMemo(
    () => Array.from(followUpByCustomer.values()).sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999')),
    [followUpByCustomer]
  );

  useEffect(() => { fetchFollowUpCounts(); }, [fetchFollowUpCounts]);

  const openFollowUp = (target: FollowUpTarget) => {
    const existing = followUpByCustomer.get(String(target.customer_id)) ?? null;
    setFollowUpRow(target);
    setFollowUpEditing(existing);
    // Each save is a new conversation entry in the history, so the note
    // starts empty; the previous note is shown above the field instead.
    setFollowUpNote('');
    setFollowUpDate(existing?.due_date ? toLocalYmd(existing.due_date) : serverYmdPlusDays(1));
  };
  const closeFollowUp = () => { setFollowUpRow(null); setFollowUpEditing(null); };

  const handleSubmitFollowUp = async () => {
    if (!followUpRow) return;
    if (!followUpNote.trim()) { toast.error('Please enter the follow-up remarks.'); return; }
    if (!followUpDate) { toast.error('Please select a follow-up date.'); return; }
    setFollowUpSubmitting(true);
    try {
      const title = `Follow-up: ${followUpRow.customer_name}`;
      const description = followUpNote.trim() || null;
      let keptId: string | number;
      // Always a NEW entry (never an in-place edit), so every conversation
      // stays in the Follow-up History with its own date and note. V_25.0 —
      // nobody picks an assignee: the server gives it to the customer's
      // assigned employee (assigning is done from Customer Details only).
      const created = await tasksService.createTask({ title, description, due_date: followUpDate, customer_id: followUpRow.customer_id });
      keptId = created.id;
      // The customer's previous open follow-up(s) are marked Replaced so
      // only the date just set shows as open; they stay in the history.
      const stale = pendingFollowUps.filter((tk) => String(tk.customer_id) === String(followUpRow.customer_id) && String(tk.id) !== String(keptId));
      // The new follow-up is already saved at this point — a problem marking
      // an older one as Replaced must not report the save as failed (that
      // made people click again and create the same follow-up repeatedly).
      const replaced = await Promise.allSettled(stale.map((tk) => tasksService.updateTask(tk.id, {
        title: tk.title, description: tk.description, due_date: tk.due_date, status: 'superseded',
      })));
      if (replaced.some((r) => r.status === 'rejected')) console.warn('Follow-up saved; an older open follow-up could not be marked Replaced.');
      toast.success(followUpEditing ? 'Follow-up updated.' : 'Follow-up scheduled.');
      closeFollowUp();
      fetchFollowUpCounts();
    } catch (err) {
      // Show the server's reason (e.g. a past date, or a customer outside
      // your team) instead of a bare "failed".
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(msg ? `Failed to save the follow-up: ${msg}` : 'Failed to save the follow-up.');
    } finally {
      setFollowUpSubmitting(false);
    }
  };

  // ── Follow-up history — every follow-up ever logged for one customer
  // (open, done and replaced), grouped date-wise, oldest first, as a
  // conversation-style log.
  const [historyTarget, setHistoryTarget] = useState<FollowUpTarget | null>(null);
  const [historyTasks, setHistoryTasks] = useState<Task[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const openFollowUpHistory = async (target: FollowUpTarget) => {
    setHistoryTarget(target);
    setHistoryTasks([]);
    setHistoryLoading(true);
    try {
      // Client review — payment reminder emails sent to this customer show in
      // the same history, on the day they went out (one entry per send).
      const [tasks, reminders] = await Promise.all([
        tasksService.fetchTasks({ customer_id: target.customer_id }),
        fetchCustomerRemindersSent(target.customer_id).catch(() => [] as ReminderLogRow[]),
      ]);
      const sends = new Map<string, ReminderLogRow[]>();
      for (const r of reminders.filter((x) => x.channel === 'email')) {
        const k = `${r.sent_at}|${r.recipient ?? ''}`;
        sends.set(k, [...(sends.get(k) ?? []), r]);
      }
      const reminderEntries = [...sends.values()].map((rs) => ({
        id: `reminder-${rs[0].id}`,
        description: `Payment reminder email sent${rs[0].recipient ? ` to ${rs[0].recipient}` : ''}:\n${rs.map((r) => `• ${paymentForText(r.payment_for)} ₹${Math.round(r.amount).toLocaleString('en-IN')} — ${r.kind === 'before' ? 'due on' : r.kind === 'due' ? 'due today' : 'overdue since'} ${formatDate(r.due_date)}`).join('\n')}`,
        created_at: rs[0].sent_at, status: 'reminder', due_date: null, assigned_by_name: 'Payment Reminder',
      }) as unknown as Task);
      setHistoryTasks([...tasks, ...reminderEntries].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))));
    } catch {
      toast.error('Failed to load follow-up history.');
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => { dispatch(setPageTitle('Payment Dues')); }, [dispatch]);

  const fetchDueRows = useCallback(async () => {
    setLoadingDueList(true);
    try {
      const res = await fetchDueListDetailed();
      setDueRows(res.rows ?? []);
    } catch {
      toast.error('Failed to load payment dues.');
    } finally {
      setLoadingDueList(false);
    }
  }, []);

  useEffect(() => { fetchDueRows(); }, [fetchDueRows]);
  // V_25.0 — a Head's My Data / Team Data (this page only): every request
  // made here carries the choice; leaving the page puts it back to Team.
  useEffect(() => () => setDataScope('team'), []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetchAllCustomerDetails(1, 1000);
        if (res.success) setCustomers(res.rows ?? []);
      } catch { /* picker just stays empty if this fails */ }
    })();
    (async () => {
      try {
        const res = await FetchBuildingList(1, 1000);
        // Kept as full rows (not just names) — the Add Payment section
        // looks up the selected customer's building here to auto-derive
        // its Company display (business_company_name), replacing the old
        // free-typed Company field.
        if (res.success) setBuildings(res.rows ?? []);
      } catch { /* building filter/company lookup just stays empty if this fails */ }
    })();
  }, []);

  const customerOptions = useMemo(
    () => customers.map((c) => `${c.customer_name}${c.customer_code ? ` (${c.customer_code})` : ''}`),
    [customers]
  );
  // V_25.0 — Employee filter: Admin can pick anyone on the list; a Head
  // only the Executives reporting to them (Team Data only); an Executive
  // gets no filter at all.
  const { profile: accessProfile } = useAccessProfile();
  const viewerIsAdmin = useRoleBasePath().isAdmin;
  const viewerIsHead = !viewerIsAdmin && Boolean(accessProfile && accessProfile.head_of.length > 0);
  const [dataScope, setScopeState] = useState<DataScope>('team');
  const employeeNameOptions = useMemo(() => {
    if (viewerIsHead) return (accessProfile?.customer_team ?? []).map((m) => m.name);
    if (!viewerIsAdmin) return [];
    return Array.from(new Set(dueRows.flatMap((r) => [r.assigned_employee_name, r.assigned_head?.name, r.assigned_sub?.name])
      .filter((n): n is string => !!n)));
  }, [dueRows, viewerIsAdmin, viewerIsHead, accessProfile]);
  const showEmployeeFilter = viewerIsAdmin || (viewerIsHead && dataScope === 'team');

  // ── Toolbar filters — Building + Employee, all narrowing the same flat
  // due-item list, in that left-to-right order. The separate "Select
  // Payment For" dropdown that used to sit here was removed (V_23.0):
  // Payment For is already filterable via the stat-box click-to-filter
  // above, and this dropdown duplicated that with a different UI. ────────
  const [filterBuilding, setFilterBuilding] = useState('');
  const [filterEmployee, setFilterEmployee] = useState('');
  // ── New (V_22.0): global search across every field, and a Status filter
  // (All / Overdue / Due Today / Upcoming). Category-box click-to-filter
  // (below) is a separate, ANDed narrowing on top of all of these. ────────
  const [globalSearch, setGlobalSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<DueStatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilterKey | null>(null);
  const toggleCategoryFilter = (key: CategoryFilterKey) => setCategoryFilter((prev) => (prev === key ? null : key));

  // Item 8 (V_23.0) — this toolbar had no Clear/Reset Filters control at
  // all; every filter here is plain client-side state narrowing the same
  // already-fetched list (see filteredDueRows below), so resetting them is
  // just resetting this state, same pattern as CustomerDetailsListPage's
  // clearAllFilters/anyFilterApplied.
  //
  // Deliberately does NOT include apCustomerId/apCustomerSearch (the Add
  // Payment form's own customer picker) — an earlier version folded that
  // in here, which meant the lower toolbar's X button and the upper form's
  // own Reset button each cleared BOTH halves of the page, so picking a
  // customer to log a payment for could silently reset an unrelated table
  // filter the admin had set, or vice versa. The two are independent state
  // now: this X only ever touches the four visible toolbar filters (Search
  // Across All Data / Employee / Building / Status) plus the stat-box
  // category filter (not a form field, not one of "those four", but not
  // part of the Add Payment form either); handleResetAddPaymentForm below
  // only ever touches the form.
  const anyFilterApplied =
    !!filterBuilding || !!filterEmployee || !!globalSearch || statusFilter !== 'all' || !!categoryFilter;
  const clearAllFilters = () => {
    setFilterBuilding(''); setFilterEmployee('');
    setGlobalSearch(''); setStatusFilter('all'); setCategoryFilter(null);
  };

  // ── One display shape for every row. The backend decides what shows and
  // its status: overdue, due today, or 'upcoming' — not due yet but inside
  // its early window (EMI 3 days before; Remaining Booking, Possession and
  // Boosters 1 month before; Booking Amount from the day it was added). ──
  const STATUS_LABEL: Record<DueListDetailRow['due_category'], string> = {
    overdue: 'Overdue', due_today: 'Due Today', upcoming: 'Upcoming',
  };
  const dueDisplayRows: DisplayRow[] = useMemo(() => dueRows.map((r, i) => ({
    key: `due-${r.customer_id}-${r.payment_for}-${r.due_category}-${i}`,
    customer_id: r.customer_id, customer_code: r.customer_code, customer_name: r.customer_name,
    email: r.email, mobile_number: r.mobile_number,
    assigned_employee_name: r.assigned_employee_name, assigned_employee_code: r.assigned_employee_code,
    assigned_head: r.assigned_head ?? null, assigned_sub: r.assigned_sub ?? null,
    company_name: r.company_name, project_name: r.project_name, location: r.location,
    building_name: r.building_name, wing_name: r.wing_name, flat_no: r.flat_no,
    payment_for: r.payment_for, payment_for_key: r.payment_for_key,
    amount: r.amount,
    months_pending: r.months_pending,
    per_month_amount: r.per_month_amount,
    carried_forward_amount: r.carried_forward_amount ?? 0,
    part_paid_amount: r.part_paid_amount ?? 0,
    statusLabel: STATUS_LABEL[r.due_category],
    statusColor: STATUS_COLORS[r.due_category],
    statusTextColor: STATUS_TEXT_COLORS[r.due_category],
    // due_date_from/to come pre-formatted (DD/MM/YYYY) from the backend.
    detailText: durationText(r.due_date_from, r.months_pending, r.due_date_to, r.payment_for_key === 'EMIAmount'),
    dueRow: r,
  })), [dueRows]);

  const baseDisplayRows: DisplayRow[] = useMemo(
    () => (statusFilter === 'all' ? dueDisplayRows : dueDisplayRows.filter((r) => r.dueRow?.due_category === statusFilter)),
    [statusFilter, dueDisplayRows]
  );

  const filteredDueRows = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return baseDisplayRows.filter((r) => {
      // V_23.0 item 6 — selecting a customer in the Add Payment form below
      // also narrows this table to that customer's own dues.
      if (apCustomerId && String(r.customer_id) !== apCustomerId) return false;
      if (filterBuilding && r.building_name !== filterBuilding) return false;
      if (filterEmployee && !assignedTo(r, filterEmployee)) return false;
      if (categoryFilter && !matchesCategoryFilter(r, categoryFilter)) return false;
      if (q && ![
        r.customer_code, r.customer_name, r.email, r.mobile_number,
        r.assigned_employee_name, r.assigned_employee_code,
        r.company_name, r.project_name, r.location,
        r.building_name, r.wing_name, r.flat_no, r.payment_for,
      ].some((v) => (v || '').toLowerCase().includes(q))) return false;
      return true;
    });
  }, [baseDisplayRows, apCustomerId, filterBuilding, filterEmployee, categoryFilter, globalSearch]);

  // One row per customer — the filtered dues grouped by customer, in the
  // order the customers first appear. The row's colour is its most urgent
  // due's status (Overdue, then Due Today, then Upcoming).
  // Client review — Building Details column sort (building, wing, flat; numbers in number order).
  const [buildingSort, setBuildingSort] = useState<SortDir>('');
  const groupedRows: CustomerGroup[] = useMemo(() => {
    const map = new Map<number, CustomerGroup>();
    for (const r of filteredDueRows) {
      let g = map.get(r.customer_id);
      if (!g) {
        g = {
          customer_id: r.customer_id, customer_code: r.customer_code, customer_name: r.customer_name,
          mobile_number: r.mobile_number,
          customer_image: r.dueRow?.customer_image ?? null,
          assigned_employee_name: r.assigned_employee_name, assigned_employee_code: r.assigned_employee_code,
          assigned_head: r.assigned_head, assigned_sub: r.assigned_sub,
          company_name: r.company_name, project_name: r.project_name, location: r.location,
          building_name: r.building_name, wing_name: r.wing_name, flat_no: r.flat_no,
          items: [], total: 0, statusColor: r.statusColor, statusTextColor: r.statusTextColor,
          extraBalance: r.dueRow?.extra_payment_balance ?? 0,
          reminders: r.dueRow?.reminders ?? [],
        };
        map.set(r.customer_id, g);
      }
      g.items.push(r);
      g.total += r.amount;
      const cur = g.items.reduce((best, it) => Math.max(best, STATUS_RANK[it.dueRow?.due_category ?? 'upcoming'] ?? 0), 0);
      const top = g.items.find((it) => (STATUS_RANK[it.dueRow?.due_category ?? 'upcoming'] ?? 0) === cur) ?? r;
      g.statusColor = top.statusColor; g.statusTextColor = top.statusTextColor;
    }
    const groups = Array.from(map.values());
    // Stable: same kind keeps the list's own order (overdue before upcoming).
    for (const g of groups) g.items = g.items.map((it, i) => ({ it, i })).sort((a, b) => dueRank(a.it) - dueRank(b.it) || a.i - b.i).map((x) => x.it);
    if (buildingSort) {
      // Same order as the server sort on Payment Received / Customer Details:
      // building, wing, then the flat's leading number (MySQL CAST … AS
      // UNSIGNED: "E2E-1" counts as 0), then the flat text.
      const cmp = (a?: string | null, b?: string | null) => (a || '').localeCompare(b || '', undefined, { sensitivity: 'base' });
      const flatNum = (f?: string | null) => Number(/^\s*(\d+)/.exec(f || '')?.[1] ?? 0);
      const sign = buildingSort === 'asc' ? 1 : -1;
      // Array.prototype.sort is stable: same unit keeps the list's own order.
      groups.sort((a, b) => sign * (cmp(a.building_name, b.building_name) || cmp(a.wing_name, b.wing_name)
        || flatNum(a.flat_no) - flatNum(b.flat_no) || cmp(a.flat_no, b.flat_no)));
    }
    return groups;
  }, [filteredDueRows, buildingSort]);
  const [expandedCustomers, setExpandedCustomers] = useState<Set<number>>(new Set());
  // V_31.0 — EMI Schedule popup from the Follow Up actions.
  const [scheduleFor, setScheduleFor] = useState<{ id: number; name: string; code: string; unit: string } | null>(null);
  // V_26.0 — cards opened to "Show EMI-wise".
  const [emiWiseOpen, setEmiWiseOpen] = useState<Set<string>>(new Set());
  const toggleEmiWise = (key: string) => setEmiWiseOpen((prev) => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const toggleExpanded = (id: number) => setExpandedCustomers((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  // ── Stat boxes — sums across the (unfiltered) full due-item list, one
  // per payment-for category, plus a grand Total. Always reflect current
  // Due/Overdue amounts regardless of the Status filter above — the boxes
  // are the page's own headline numbers, not a view of whatever the table
  // happens to be showing. EMIAmount rows are split into "EMI Before"/"EMI
  // After" sums (V_23.0) rather than one combined EMI sum — any EMI row
  // not literally labeled "EMI After" is counted as "EMI Before", which
  // also safely covers any row using the older unphased label. ───────────
  // 25 Dec (client) — every filter on the page (Building, Employee, search,
  // the customer picked in Add Payment, Status, Payment For) narrows the
  // boxes too, so e.g. Aster + Overdue shows Aster's overdue total. A box
  // row never filters by its own kind (the Status boxes ignore Status, the
  // Payment For boxes ignore Payment For), so all of them keep a number.
  const boxRowMatches = useCallback((r: DueListDetailRow, skip: 'status' | 'category'): boolean => {
    if (skip !== 'status' && statusFilter !== 'all' && r.due_category !== statusFilter) return false;
    if (skip !== 'category' && categoryFilter && !matchesCategoryFilter(r, categoryFilter)) return false;
    if (apCustomerId && String(r.customer_id) !== apCustomerId) return false;
    if (filterBuilding && r.building_name !== filterBuilding) return false;
    if (filterEmployee && !assignedTo(r, filterEmployee)) return false;
    const q = globalSearch.trim().toLowerCase();
    if (q && ![
      r.customer_code, r.customer_name, r.email, r.mobile_number,
      r.assigned_employee_name, r.assigned_employee_code,
      r.company_name, r.project_name, r.location,
      r.building_name, r.wing_name, r.flat_no, r.payment_for,
    ].some((v) => (v || '').toLowerCase().includes(q))) return false;
    return true;
  }, [statusFilter, categoryFilter, apCustomerId, filterBuilding, filterEmployee, globalSearch]);

  const boxSums = useMemo(() => {
    const sums: Record<Exclude<PaymentFor, 'EMIAmount'>, number> = { BookingAmount: 0, PayAfterbooking: 0, PossessionAmount: 0, AnnualAmount: 0, AnnualAmount1: 0 };
    const counts: Record<string, number> = {};
    let emiBefore = 0;
    let emiAfter = 0;
    // With Status = Upcoming / Due Today / Overdue selected, the boxes show
    // only those dues (amount and count); with All Status, every due.
    // The Employee filter narrows the boxes too (that employee's dues).
    const rowsForBoxes = dueRows.filter((r) => boxRowMatches(r, 'category'));
    for (const r of rowsForBoxes) {
      let key: string;
      if (r.payment_for_key === 'EMIAmount') {
        key = r.payment_for === 'EMI After' ? 'EMI After' : 'EMI Before';
        if (key === 'EMI After') emiAfter += r.amount; else emiBefore += r.amount;
      } else {
        key = r.payment_for_key;
        sums[r.payment_for_key] += r.amount;
      }
      counts[key] = (counts[key] ?? 0) + 1;
    }
    counts.total = rowsForBoxes.length;
    const total = emiBefore + emiAfter + Object.values(sums).reduce((s, v) => s + v, 0);
    return { ...sums, emiBefore, emiAfter, total, counts };
  }, [dueRows, boxRowMatches]);

  // V_25.0 — the three status boxes (Overdue / Due Today / Upcoming). They
  // follow the Employee filter but not the Status filter (each box IS a
  // status), so all three always show their own total.
  const statusSums = useMemo(() => {
    const sums: Record<DueStatus, { amount: number; count: number }> = {
      overdue: { amount: 0, count: 0 }, due_today: { amount: 0, count: 0 }, upcoming: { amount: 0, count: 0 },
    };
    for (const r of dueRows) {
      if (!boxRowMatches(r, 'status')) continue;
      const s = sums[r.due_category as DueStatus];
      if (s) { s.amount += r.amount; s.count++; }
    }
    return sums;
  }, [dueRows, boxRowMatches]);

  const handleRefresh = () => fetchDueRows();
  const switchDataScope = (next: DataScope) => {
    if (next === dataScope) return;
    setDataScope(next);
    setScopeState(next);
    setFilterEmployee('');
    fetchDueRows();
    fetchFollowUpCounts();
  };

  const handleExportCsv = () => {
    setExportingCsv(true);
    try {
      if (filteredDueRows.length === 0) {
        toast.error('No dues to export.');
        return;
      }
      const header = ['Customer Code', 'Customer Name', 'Company', 'Assigned Employee', 'Building', 'Wing', 'Flat No', 'Email', 'Mobile No', 'Payment For', 'Months Pending', 'Amount', 'Status', 'Detail'];
      const rows = filteredDueRows.map((r) => [
        r.customer_code, r.customer_name, r.company_name || '', r.assigned_employee_name || '', r.building_name || '', r.wing_name || '',
        r.flat_no || '', r.email || '', r.mobile_number || '', r.payment_for, r.months_pending ?? '',
        r.months_pending && r.months_pending > 1 && r.per_month_amount != null
          ? `${r.per_month_amount} x ${r.months_pending} = ${r.amount}` : r.amount,
        r.statusLabel, r.detailText,
      ]);
      const csv = [header, ...rows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `payment_dues_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExportingCsv(false);
    }
  };

  // ── Lazy rendering over the filtered due-item list — no pagination.
  // The table shows the first 100 rows; scrolling near the bottom renders
  // the next 100 (see useInfiniteScroll), so a long list never renders all
  // at once. Any filter/search change starts again from the top 100. ─────
  // Client review — Joint Owner names by customer, for the badge in the list.
  const jointByCustomer = useMemo(() => new Map(customers.filter((c) => c.joint_owner_name).map((c) => [String(c.id), c.joint_owner_name as string])), [customers]);
  const [visibleCount, setVisibleCount] = useState(DUE_BATCH_SIZE);
  useEffect(() => { setVisibleCount(DUE_BATCH_SIZE); }, [apCustomerId, filterBuilding, filterEmployee, statusFilter, categoryFilter, globalSearch, buildingSort]);
  const pagedGroups = useMemo(() => groupedRows.slice(0, Math.min(visibleCount, groupedRows.length)), [groupedRows, visibleCount]);
  const hasMoreRows = pagedGroups.length < groupedRows.length;
  const loadNextBatch = useCallback(() => {
    setVisibleCount((v) => Math.min(groupedRows.length, v + DUE_BATCH_SIZE));
  }, [groupedRows.length]);
  const lazyLoadSentinelRef = useInfiniteScroll({
    hasMore: hasMoreRows, loading: false, onLoadMore: loadNextBatch, itemCount: pagedGroups.length,
  });

  // ── Add Payment Details ──────────────────────────────────────────────
  // (apCustomerSearch/apCustomerId are declared earlier — see the comment
  // by their declaration above.)
  // Receipt Date (payment_date) is admin-only — item 9.
  const { isAdmin } = useRoleBasePath();
  // V_25.0 — Admin and Heads see who Admin assigned (Head) and who the Head
  // sub-assigned (Executive) as two columns.
  const { profile: access } = useAccessProfile();
  const showSplitAssign = isAdmin || Boolean(access && access.head_of.length > 0);
  const tableCols = showSplitAssign ? 9 : 8;
  const navigate = useNavigate();
  const [apInstDate, setApInstDate] = useState('');
  const [apPaymentDate, setApPaymentDate] = useState('');
  const [apPaymentForKey, setApPaymentForKey] = useState('');
  const [apAmount, setApAmount] = useState('');
  const [apModeOfPayment, setApModeOfPayment] = useState('');
  const [apChequeNumber, setApChequeNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [apSuggestLoading, setApSuggestLoading] = useState(false);
  // V_31.0 — Multiple Payment: one entry against several Payment Types
  // (one receipt). 'single' is the form as before.
  const [apMode, setApMode] = useState<'single' | 'multi'>('single');
  // Ticked Payment Types (key -> amount typed, digits only), in tick order.
  const [multiAmounts, setMultiAmounts] = useState<Record<string, string>>({});

  const apSelectedCustomer = useMemo(() => customers.find((c) => c.id === apCustomerId) ?? null, [customers, apCustomerId]);
  const apSelectedPaymentFor = useMemo(() => PAYMENT_FOR_UI_OPTIONS.find((o) => o.key === apPaymentForKey) ?? null, [apPaymentForKey]);
  // Every field after Customer Name stays disabled until a customer is picked.
  const formLocked = !apCustomerId;

  // Payment Date appears (and is filled) only after Payment For is chosen —
  // see handlePaymentForChange.

  const handleCustomerSearchChange = (v: string) => {
    setApCustomerSearch(v);
    const exact = customers.find((c) => `${c.customer_name}${c.customer_code ? ` (${c.customer_code})` : ''}` === v);
    setApCustomerId(exact ? exact.id : null);
    // Customer cleared/changed to no match: everything below it goes back to
    // empty (and disabled) rather than keeping the previous customer's values.
    if (!exact) {
      setApPaymentForKey(''); setApAmount(''); setApInstDate(''); setApPaymentDate(''); setApModeOfPayment(''); setApChequeNumber('');
    }
  };

  // ── V_31.0 — Payment For only offers the types this customer still owes
  // something on (a fully paid type, or one the scheme does not have at
  // all, is left out). Derived from the customer's own due grid (one call,
  // the same GET /payments/customer/:id/due-grid the Scheme page uses). The
  // grid lists Section A (before possession, ending with the Possession
  // row) then Section B, which is how EMI Before and EMI After — both
  // EMIAmount — are told apart. Extra Pay is never "complete". If the grid
  // can't be loaded, every option stays offered (the server still rejects
  // an over-payment).
  const [apOutstandingKeys, setApOutstandingKeys] = useState<Set<string> | null>(null);
  // V_31.0 (client review) — the most each Payment Type can still take
  // (what is left of it on the scheme), so an over-amount is caught while
  // typing, not only by the server on Submit. extra_pay = everything left.
  const [apMaxByKey, setApMaxByKey] = useState<Record<string, number> | null>(null);
  // V_31.0 (client review) — no "number of EMIs" to type: the employee
  // enters the amount, and the server says which months it pays (this
  // month's EMI first, then older dues oldest first) and how many EMIs that
  // is, e.g. 2.5. Fetched as the amount / Received Date change.
  const [apEmiPreview, setApEmiPreview] = useState<EmiPreview | null>(null);
  useEffect(() => {
    if (!apCustomerId) { setApOutstandingKeys(null); setApMaxByKey(null); return; }
    let cancelled = false;
    (async () => {
      try {
        const grid = await fetchCustomerDueGrid(apCustomerId);
        if (cancelled) return;
        const owing = new Set<string>();
        const maxBy: Record<string, number> = {};
        let afterPossession = false;
        for (const row of grid.rows) {
          const key = row.payment_for === 'EMIAmount' ? (afterPossession ? 'emi_after' : 'emi_before')
            : row.payment_for === 'BookingAmount' ? 'booking'
            : row.payment_for === 'PayAfterbooking' ? 'pay_after_booking'
            : row.payment_for === 'PossessionAmount' ? 'possession'
            : row.payment_for === 'AnnualAmount' ? 'booster_before'
            : row.payment_for === 'AnnualAmount1' ? 'booster_after' : null;
          if (key && row.due_amount > 0) owing.add(key);
          if (key) maxBy[key] = (maxBy[key] ?? 0) + Math.max(0, row.due_amount);
          maxBy.extra_pay = (maxBy.extra_pay ?? 0) + Math.max(0, row.due_amount);
          if (row.payment_for === 'PossessionAmount') afterPossession = true;
        }
        setApOutstandingKeys(owing);
        setApMaxByKey(maxBy);
        // Switching customer can make the selected type complete: clear it.
        setApPaymentForKey((current) => {
          const opt = PAYMENT_FOR_UI_OPTIONS.find((o) => o.key === current);
          if (opt && !opt.isAdvance && !owing.has(opt.key)) { setApAmount(''); return ''; }
          return current;
        });
      } catch {
        if (!cancelled) { setApOutstandingKeys(null); setApMaxByKey(null); }
      }
    })();
    return () => { cancelled = true; };
  }, [apCustomerId]);

  const paymentForOptions = PAYMENT_FOR_UI_OPTIONS.filter((o) => o.isAdvance || !apOutstandingKeys || apOutstandingKeys.has(o.key));

  const handlePaymentForChange = async (key: string) => {
    setApPaymentForKey(key);
    setApAmount('');
    const opt = PAYMENT_FOR_UI_OPTIONS.find((o) => o.key === key);
    // V_23.0 item 8.8 — clear the date for EVERY change of Payment For, not
    // only when switching to Extra Pay (which has no installment date at
    // all; see the field's own comment below). The date belongs to the
    // previously-selected type, and the re-fetch below only overwrites it
    // when the new type actually has a suggested date — so if that lookup
    // returns nothing (or fails), the old type's date was being left in the
    // field and submitted as this payment's inst_date.
    setApInstDate('');
    if (!opt || !apCustomerId) return;
    setApSuggestLoading(true);
    try {
      const suggestion = await fetchDefaultAmount(apCustomerId, opt.value);
      setApAmount(suggestion.amount > 0 ? String(suggestion.amount) : '');
      if (suggestion.date && !opt.isAdvance) setApInstDate(suggestion.date);
    } catch {
      // A convenience prefill only — leave the field blank on failure.
    } finally {
      setApSuggestLoading(false);
    }
  };

  const resetAddPaymentForm = () => {
    setApCustomerSearch('');
    setApCustomerId(null);
    setApInstDate('');
    setApPaymentDate('');
    setApPaymentForKey('');
    setApAmount('');
    setApModeOfPayment('');
    setApChequeNumber('');
    setMultiAmounts({});
    setSubmitAttempted(false);
  };

  // V_23.0 — the form's own Reset button clears ONLY this form's fields
  // (resetAddPaymentForm, also reused after a successful submit) — it no
  // longer also clears the lower toolbar's filters. Selecting a customer
  // here does narrow the table (see filteredDueRows below), and Reset
  // clearing apCustomerId undoes that same narrowing, but nothing else on
  // the toolbar (Search/Employee/Building/Status/category) is touched.
  const handleResetAddPaymentForm = resetAddPaymentForm;
  // The X (clear) icon stays disabled until something is typed or selected.
  const hasFormInput = Boolean(apCustomerSearch.trim() || apCustomerId || apInstDate || apPaymentDate
    || apPaymentForKey || apAmount || apModeOfPayment || apChequeNumber || Object.keys(multiAmounts).length > 0);

  const fieldRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const setFieldRef = (key: string) => (el: HTMLDivElement | null) => { fieldRefs.current[key] = el; };
  const revealInvalidField = (field: string) => {
    const el = fieldRefs.current[field];
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.querySelector<HTMLElement>('input, select, button, textarea')?.focus();
  };

  const multiKeys = Object.keys(multiAmounts);
  const multiTotal = multiKeys.reduce((sum, k) => sum + (Number(multiAmounts[k]) || 0), 0);
  const maxFor = (key: string): number | null => (apMaxByKey && key in apMaxByKey ? apMaxByKey[key] : null);
  const overMax = (key: string, v: string): boolean => { const m = maxFor(key); return m != null && Number(v) > m; };
  // Client review — an amount above the most allowed can't be typed at all.
  const clampToMax = (key: string, digits: string): string => { const m = maxFor(key); return m != null && digits !== '' && Number(digits) > m ? String(Math.floor(m)) : digits; };
  const isEmiKey = apPaymentForKey === 'emi_before' || apPaymentForKey === 'emi_after';
  useEffect(() => {
    const amount = Number(apAmount);
    if (apMode !== 'single' || !isEmiKey || !apCustomerId || !(amount > 0)) { setApEmiPreview(null); return; }
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const preview = await fetchEmiPreview(apCustomerId, amount, apPaymentDate || undefined, ctrl.signal);
        setApEmiPreview(preview);
        // The Payment Date shown is the first month this payment pays —
        // the same date the server saves on it.
        if (preview.months[0]?.date) setApInstDate(preview.months[0].date);
      } catch {
        if (!ctrl.signal.aborted) setApEmiPreview(null);
      }
    }, 300);
    return () => { ctrl.abort(); window.clearTimeout(timer); };
  }, [apMode, isEmiKey, apCustomerId, apAmount, apPaymentDate]);
  const validationChecks = useMemo(() => [
    { field: 'customer', message: 'Please select a customer.', failed: () => !apCustomerId },
    ...(apMode === 'single' ? [
      { field: 'payment_for', message: 'Payment type is required.', failed: () => !apPaymentForKey },
      { field: 'amount', message: 'Please enter a valid amount.', failed: () => !apAmount.trim() || Number(apAmount) <= 0 },
      { field: 'amount', message: `This is more than is left on this Payment Type (${rupee(maxFor(apPaymentForKey) ?? 0)}).`, failed: () => overMax(apPaymentForKey, apAmount) },
    ] : [
      { field: 'multi', message: 'Select at least one Payment Type.', failed: () => Object.keys(multiAmounts).length === 0 },
      { field: 'multi', message: 'Enter an amount for every selected Payment Type.', failed: () => Object.values(multiAmounts).some((v) => !(Number(v) > 0)) },
      { field: 'multi', message: 'An amount is more than is left on its Payment Type (shown in red).', failed: () => Object.entries(multiAmounts).some(([k, v]) => overMax(k, v)) },
    ]),
    { field: 'mode_of_payment', message: 'Payment method is required.', failed: () => !apModeOfPayment.trim() },
    { field: 'cheque_number', message: 'Cheque number is required.', failed: () => apModeOfPayment === 'Cheque' && !apChequeNumber.trim() },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [apCustomerId, apMode, apPaymentForKey, apAmount, multiAmounts, apModeOfPayment, apChequeNumber, apMaxByKey]);

  // V_31.0 — switching Single <-> Multiple keeps customer, date and mode;
  // only the Payment Type / amount part is cleared.
  const switchApMode = (mode: 'single' | 'multi') => {
    if (mode === apMode) return;
    setApMode(mode);
    setApPaymentForKey(''); setApAmount(''); setApInstDate('');
    setMultiAmounts({});
    setSubmitAttempted(false);
  };
  // Ticking a Payment Type pre-fills what is due on it (same suggestion
  // as Single mode); unticking drops it.
  const toggleMultiType = async (key: string) => {
    if (multiAmounts[key] !== undefined) {
      setMultiAmounts((m) => { const next = { ...m }; delete next[key]; return next; });
      return;
    }
    setMultiAmounts((m) => ({ ...m, [key]: '' }));
    const opt = PAYMENT_FOR_UI_OPTIONS.find((o) => o.key === key);
    if (!opt || !apCustomerId || opt.isAdvance) return;
    try {
      const suggestion = await fetchDefaultAmount(apCustomerId, opt.value);
      if (suggestion.amount > 0) setMultiAmounts((m) => (m[key] === '' ? { ...m, [key]: String(suggestion.amount) } : m));
    } catch { /* a convenience prefill only */ }
  };
  // A customer change can make a ticked type no longer applicable.
  useEffect(() => {
    if (!apOutstandingKeys) return;
    setMultiAmounts((m) => {
      const keep = Object.keys(m).filter((k) => k === 'extra_pay' || apOutstandingKeys.has(k));
      return keep.length === Object.keys(m).length ? m : Object.fromEntries(keep.map((k) => [k, m[k]]));
    });
  }, [apOutstandingKeys]);

  const [submitAttempted, setSubmitAttempted] = useState(false);
  const activeErrors = submitAttempted ? validationChecks.filter((c) => c.failed()) : [];
  const errorFor = (field: string): string | undefined =>
    submitAttempted ? validationChecks.find((c) => c.field === field && c.failed())?.message : undefined;

  // Blocks a second submit at once, before React re-renders the button as
  // disabled — a quick double-click could otherwise record the same
  // payment twice.
  const submitLockRef = useRef(false);
  const handleSubmitAddPayment = async () => {
    if (submitLockRef.current) return;
    setSubmitAttempted(true);
    const invalid = validationChecks.find((c) => c.failed());
    if (invalid) { revealInvalidField(invalid.field); return; }
    if (apMode === 'multi') {
      if (!apSelectedCustomer) return;
      submitLockRef.current = true;
      setSubmitting(true);
      try {
        const order = PAYMENT_FOR_UI_OPTIONS.map((o) => o.key);
        const res = await collectMultiPayment({
          customer_id: Number(apSelectedCustomer.id),
          items: multiKeys.sort((a, b) => order.indexOf(a) - order.indexOf(b)).map((k) => ({ type: k as MultiPaymentType, amount: Number(multiAmounts[k]) })),
          payment_date: apPaymentDate || undefined,
          mode_of_payment: apModeOfPayment,
          cheque_number: apModeOfPayment === 'Cheque' ? apChequeNumber.trim() : undefined,
        });
        toast.success(res.message);
        resetAddPaymentForm();
        fetchDueRows();
      } catch (e: any) {
        toast.error(e?.response?.data?.message || 'Failed to record payment.');
      } finally {
        submitLockRef.current = false;
        setSubmitting(false);
      }
      return;
    }
    if (!apSelectedCustomer || !apSelectedPaymentFor) return;

    submitLockRef.current = true;
    setSubmitting(true);
    try {
      const payload: CollectPaymentPayload = {
        customer_id: Number(apSelectedCustomer.id),
        amount: Number(apAmount),
        payment_for: apSelectedPaymentFor.value,
        inst_date: apInstDate || undefined,
        // Non-admins never see the Receipt Date control, so nothing is
        // sent for them; the server stamps "now" either way.
        payment_date: apPaymentDate || undefined,
        mode_of_payment: apModeOfPayment,
        cheque_number: apModeOfPayment === 'Cheque' ? apChequeNumber.trim() : undefined,
        is_advance_pay: apSelectedPaymentFor.isAdvance || undefined,
      };
      const res = await collectPayment(payload);
      toast.success(`${res.message}${res.receiptNumber ? ` — Receipt #${res.receiptNumber}` : ''}`);
      resetAddPaymentForm();
      fetchDueRows();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Failed to record payment.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const fieldLabelStyle: React.CSSProperties = { display: 'block', fontSize: 10.5, fontWeight: 700, color: t.textSecondary, marginBottom: 5, textTransform: 'uppercase', letterSpacing: 0.3 };
  const fieldInputStyle = (hasError?: boolean): React.CSSProperties => ({
    width: '100%', background: t.inputBg, border: `1px solid ${hasError ? '#ef4444' : t.inputBorder}`, color: t.inputText,
    borderRadius: 10, padding: '9px 10px', fontSize: 12, outline: 'none',
  });
  const readOnlyInputStyle: React.CSSProperties = { ...fieldInputStyle(false), background: t.insetBg, cursor: 'not-allowed', color: t.textSecondary };

  // EMI Before/After lead the row, sharing PAYMENT_FOR_KEY_META.EMIAmount's
  // color so the pair reads as one grouped/background treatment (V_23.0).
  // V_26.0 — boxes in the order the dues fall (DUE_ORDER).
  const box = (key: Exclude<PaymentFor, 'EMIAmount'>) => ({
    key, label: PAYMENT_FOR_KEY_META[key].label, value: boxSums[key], color: PAYMENT_FOR_KEY_META[key].color, icon: PAYMENT_FOR_KEY_META[key].icon,
  });
  const statBoxSpecs: (StatBoxSpec & { key: CategoryFilterKey | 'total' })[] = [
    box('BookingAmount'), box('PayAfterbooking'),
    { key: 'EMI Before' as const, label: 'EMI Before', value: boxSums.emiBefore, color: PAYMENT_FOR_KEY_META.EMIAmount.color, icon: MdPayments },
    box('AnnualAmount'), box('PossessionAmount'),
    { key: 'EMI After' as const, label: 'EMI After', value: boxSums.emiAfter, color: PAYMENT_FOR_KEY_META.EMIAmount.color, icon: MdPayments },
    box('AnnualAmount1'),
    { key: 'total' as const, label: 'Total', value: boxSums.total, color: '#0891b2', icon: MdAccountBalanceWallet },
  ];

  return (
    <div className="due-report-page" style={{ fontFamily: t.fontFamily, ...cssVars }}>
      {/* V_32.0 (client review) — the page name is in the strip above (WhoStrip). */}

      {/* ── Stat boxes — every Payment For category plus a grand Total,
          always one row on desktop, same saturated-gradient StatCard used
          site-wide (Building Master etc). Each category box doubles as a
          click-to-filter on the table below (same convention Payment
          Upcoming's own boxes use) — click again, or click Total, to
          clear it. ────────────────────────────────────────────────────── */}
      {/* V_25.0 — status boxes in the page's colour code (dueColors.ts).
          Clicking one sets the Status filter; clicking it again clears it. */}
      <div className="due-report-status-grid grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
        {(['overdue', 'due_today', 'upcoming'] as DueStatus[]).map((k) => (
          <StatCard key={k}
            label={`${DUE_STATUS[k].label} (${statusSums[k].count})`}
            value={rupee(statusSums[k].amount)} icon={STATUS_BOX_ICON[k]} color={DUE_STATUS[k].bg}
            fill={DUE_STATUS[k].bg} ink={DUE_STATUS[k].fg}
            bg={DUE_STATUS[k].bg} loading={loadingDueList} compact
            active={statusFilter === k}
            onClick={() => setStatusFilter(statusFilter === k ? 'all' : k)}
            surfaceBg={t.surfaceBg} surfaceBorder={t.surfaceBorder} textPrimary={t.textPrimary} textSecondary={t.textSecondary} />
        ))}
      </div>
      <div className="due-report-stat-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-3 mb-5">
        {statBoxSpecs.map((spec) => (
          <StatCard key={spec.key}
            // With a Status selected the boxes count/sum only those dues.
            label={statusFilter === 'all' ? spec.label : `${spec.label} (${boxSums.counts[spec.key] ?? 0})`}
            value={rupee(spec.value)} icon={spec.icon} color={spec.color}
            bg={isDark ? 'rgba(37,99,235,0.12)' : '#eff6ff'} loading={loadingDueList} compact
            active={spec.key !== 'total' && categoryFilter === spec.key}
            onClick={() => (spec.key === 'total' ? setCategoryFilter(null) : toggleCategoryFilter(spec.key))}
            surfaceBg={t.surfaceBg} surfaceBorder={t.surfaceBorder} textPrimary={t.textPrimary} textSecondary={t.textSecondary} />
        ))}
      </div>

      {/* ── Payment fields — no section heading, per explicit product
          decision (Customer Name through Mode of Payment, unchanged). ── */}
      <div className="due-report-form-card rounded-2xl mb-5 overflow-hidden" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
        <div className="due-report-form-card-body p-5">
          <ValidationErrorSummary
            t={t}
            errors={activeErrors.map((c) => ({ field: c.field, message: c.message }))}
            onErrorClick={revealInvalidField}
          />
          {/* Field sequence: Customer Name, combined Building/Wing/Flat,
              Payment For, the type's own dynamic amount field, Payment Date,
              Received Date, Mode of Payment. */}
          <div className="due-report-form-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
            {/* V_31.0 — Single / Multiple: one Payment Type, or several in
                one entry (one receipt); see the checklist under this row. */}
            <div className="due-report-mode">
              {/* Client review — a small S / M switch (name in the tooltip),
                  so the other fields get the room and their boxes stay in
                  one line. */}
              <label style={fieldLabelStyle} title="Payment Entry: Single or Multiple">Entry</label>
              <div role="group" aria-label="Payment entry type" className="inline-flex"
                style={{ height: 37, padding: 2, gap: 2, boxSizing: 'border-box', background: t.insetBg, border: `1px solid ${t.inputBorder}`, borderRadius: 10 }}>
                {([['single', 'S', 'Single — one Payment Type', MdCreditCard], ['multi', 'M', 'Multiple — several Payment Types, one receipt', MdGridView]] as const).map(([mode, letter, name, Icon]) => {
                  const on = apMode === mode;
                  return (
                    <button key={mode} type="button" aria-pressed={on} aria-label={name} title={name} onClick={() => switchApMode(mode)}
                      className="flex items-center justify-center"
                      style={{ border: 'none', borderRadius: 7, width: 30, gap: 2, fontSize: 12, fontWeight: 800, cursor: 'pointer',
                        background: on ? t.surfaceBg : 'transparent', color: on ? '#4f46e5' : t.textSecondary, boxShadow: on ? '0 1px 2px rgba(16,32,48,0.18)' : 'none' }}>
                      <Icon size={11} aria-hidden />{letter}
                    </button>
                  );
                })}
              </div>
            </div>
            <div ref={setFieldRef('customer')} className="due-report-customer">
              <label style={fieldLabelStyle} title="Customer Name">Customer Name</label>
              {/* Selecting a customer here also filters the table below to
                  that customer's own dues (see filteredDueRows) — Reset
                  clears both. */}
              <SearchableSelect t={t} placeholder="Customer name or ID" options={customerOptions} value={apCustomerSearch} onChange={handleCustomerSearchChange} />
              {errorFor('customer') && <p style={{ color: '#ef4444', fontSize: 11.5, marginTop: 4 }}>{errorFor('customer')}</p>}
            </div>
            {/* V_23.0 item 6 — Building/Wing/Flat combined into ONE
                auto-populated field (was 3 separate read-only inputs).
                Company (a derived, read-only display field, never actually
                editable) stays removed from this form; it's still visible
                on the customer's own record. */}
            {/* Always ONE line: on wide screens this field takes exactly
                its text's width and the other fields share what's left
                (see .due-report-bwf in DueReport.css); the full text is
                also in the tooltip. */}
            <div className="due-report-bwf">
              <label style={fieldLabelStyle} title="Building / Wing / Flat">Building / Wing / Flat</label>
              {(() => {
                const buildingText = apSelectedCustomer ? [
                  apSelectedCustomer.building_name,
                  apSelectedCustomer.wing_name ? `${wingLabel(apSelectedCustomer.wing_name)}` : '',
                  apSelectedCustomer.flat_no ? `Flat ${apSelectedCustomer.flat_no}` : '',
                ].filter(Boolean).join(' - ') : '';
                return (
                  <div aria-disabled="true" title={buildingText || undefined}
                    style={{ ...readOnlyInputStyle, minHeight: 38, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'flex', alignItems: 'center' }}>
                    {buildingText || '—'}
                  </div>
                );
              })()}
            </div>
            {apMode === 'single' && (<>
            <div ref={setFieldRef('payment_for')}>
              <label style={fieldLabelStyle} title="Payment For">Payment For</label>
              <select value={apPaymentForKey} disabled={formLocked} onChange={(e) => handlePaymentForChange(e.target.value)} style={formLocked ? readOnlyInputStyle : fieldInputStyle(!!errorFor('payment_for'))}>
                <option value="">-- Select --</option>
                {paymentForOptions.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
              {errorFor('payment_for') && <p style={{ color: '#ef4444', fontSize: 11.5, marginTop: 4 }}>{errorFor('payment_for')}</p>}
            </div>
            {/* Client review — the Amount and Payment Date fields are always
                there (empty until a Payment For is picked), so picking one
                no longer pushes the other fields around; the most allowed
                sits in the label line, and nothing above it can be typed. */}
            <div ref={setFieldRef('amount')} className="due-report-amount">
              <label style={{ ...fieldLabelStyle, display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={apSelectedPaymentFor ? `${apSelectedPaymentFor.label} amount` : undefined}>Amount (₹){apSuggestLoading ? ' …' : ''}</span>
                {apPaymentForKey && maxFor(apPaymentForKey) != null && (
                  <span style={{ color: t.textSecondary, fontWeight: 700, textTransform: 'none', whiteSpace: 'nowrap' }}>max {rupee(maxFor(apPaymentForKey) as number)}</span>
                )}
              </label>
              <div className="flex items-center" style={{ gap: 4 }}>
              <input type="text" inputMode="numeric" disabled={formLocked || !apSelectedPaymentFor} value={formatAmountDisplay(apAmount)}
                onChange={(e) => setApAmount(clampToMax(apPaymentForKey, e.target.value.replace(/[^\d]/g, '')))}
                placeholder={apSelectedPaymentFor ? 'Enter amount' : 'Select Payment For'}
                style={{ ...(formLocked || !apSelectedPaymentFor ? readOnlyInputStyle : fieldInputStyle(!!errorFor('amount'))), minWidth: 0, flex: 1 }} />
              </div>
              {isEmiKey && apEmiPreview && apEmiPreview.months.length > 0 && (
                <p title={emiPreviewTitle(apEmiPreview)}
                  style={{ color: t.textSecondary, fontSize: 11, marginTop: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  <b style={{ color: t.textPrimary }}>{emiCountText(apEmiPreview.emis)}</b> · {emiMonthsText(apEmiPreview)}
                </p>
              )}
              {errorFor('amount') && <p style={{ color: '#ef4444', fontSize: 11.5, marginTop: 4 }}>{errorFor('amount')}</p>}
            </div>
            {/* Extra Pay is its own payment (separate from EMIs), not tied to any
                one installment — it has no Payment Date at all (takes
                today's date via Received Date instead), so the field is
                hidden rather than shown blank/disabled. */}
            {!apSelectedPaymentFor?.isAdvance && (
              <div>
                <label style={fieldLabelStyle} title="Payment Date">Payment Date</label>
                {/* Read-only — auto-filled from the suggested default date
                    for the selected Payment For. Not employee-editable. */}
                <DateInput t={t} readOnly value={apInstDate} style={readOnlyInputStyle} />
              </div>
            )}
            </>)}
            {/* V_25.0 — Received Date: an employee may go up to 4 days
                back within the current month (empty = today; the server
                enforces the same rule). Admin gets a real, unrestricted date input —
                no min/max — so a backdated entry (a previous date) is
                selectable, which is the whole point for Admin. A future date
                is never allowed (max = the server's today; the backend
                rejects it too). */}
            <div>
              <label style={fieldLabelStyle} title="Received Date">Received Date</label>
              {isAdmin ? (
                <DateInput t={t} value={apPaymentDate} max={serverTodayYmd()} disabled={formLocked} onChange={(v) => setApPaymentDate(v)} style={formLocked ? readOnlyInputStyle : fieldInputStyle()} />
              ) : (
                <DateInput t={t} value={apPaymentDate || serverTodayYmd()} min={employeeBackdateMinYmd()} max={serverTodayYmd()} disabled={formLocked}
                  onChange={(v) => setApPaymentDate(v)} style={formLocked ? readOnlyInputStyle : fieldInputStyle()}
                  title="Today or up to 4 days back, within the current month." />
              )}
            </div>
            <div ref={setFieldRef('mode_of_payment')} className="due-report-paymode">
              <label style={fieldLabelStyle} title="Mode of Payment">Mode of Payment</label>
              <select value={apModeOfPayment} disabled={formLocked} onChange={(e) => setApModeOfPayment(e.target.value)} style={formLocked ? readOnlyInputStyle : fieldInputStyle(!!errorFor('mode_of_payment'))}>
                <option value="">--Select--</option>
                {MODE_OF_PAYMENT_OPTIONS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              {errorFor('mode_of_payment') && <p style={{ color: '#ef4444', fontSize: 11.5, marginTop: 4 }}>{errorFor('mode_of_payment')}</p>}
            </div>
            {apModeOfPayment === 'Cheque' && (
              <div ref={setFieldRef('cheque_number')}>
                <label style={fieldLabelStyle}>Cheque Number <span style={{ color: '#dc2626' }}>*</span></label>
                <input type="text" value={apChequeNumber} disabled={formLocked} maxLength={30}
                  onChange={(e) => setApChequeNumber(e.target.value)} placeholder="Cheque no."
                  style={fieldInputStyle(!!errorFor('cheque_number'))} />
                {errorFor('cheque_number') && <p style={{ color: '#ef4444', fontSize: 11.5, marginTop: 4 }}>{errorFor('cheque_number')}</p>}
              </div>
            )}
            {/* V_23.0 item 6 — OK renamed to Submit; a new Reset button
                clears every field/dropdown/date in this form AND the
                table's own toolbar filters (including the customer filter
                above), then shows every due again. */}
            <div className="due-report-form-actions flex items-end gap-2">
              <button type="button" onClick={handleSubmitAddPayment} disabled={submitting || formLocked}
                className="flex-1 px-6 py-2.5 rounded-xl text-sm font-semibold text-white"
                style={{ background: (submitting || formLocked) ? '#6b7280' : 'var(--brand-gradient)', border: 'none', cursor: (submitting || formLocked) ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}>
                {submitting ? 'Submitting...' : apMode === 'multi' ? `Pay selected · ${rupee(multiTotal)}` : 'Submit'}
              </button>
              {/* Clear — round X icon (same as Cancelled Booking's clear
                  filters); clears the form and the table filters. */}
              <button type="button" onClick={handleResetAddPaymentForm} disabled={submitting || !hasFormInput}
                title="Clear Filters" aria-label="Clear Filters"
                className="due-report-clear-btn flex items-center justify-center rounded-full"
                style={{ width: 36, height: 36, flex: '0 0 auto', alignSelf: 'center', background: 'var(--brand-gradient)', color: '#fff', border: 'none', cursor: submitting || !hasFormInput ? 'not-allowed' : 'pointer', opacity: submitting || !hasFormInput ? 0.45 : 1 }}>
                <MdClose size={17} />
              </button>
            </div>
          </div>
          {apMode === 'multi' && (
            <div ref={setFieldRef('multi')} className="due-report-multi" style={{ borderTop: `1px dashed ${t.divider}`, marginTop: 12, paddingTop: 10 }}>
              <div className="flex items-center flex-wrap" style={{ gap: 12, marginBottom: 8 }}>
                <span style={{ ...fieldLabelStyle, marginBottom: 0 }}>Payment For (multi-select)</span>
                <span style={{ fontSize: 12, color: t.textSecondary }}>{multiKeys.length} of {paymentForOptions.length} selected</span>
                {multiKeys.length > 0 && (
                  <button type="button" onClick={() => setMultiAmounts({})}
                    style={{ border: 'none', background: 'none', padding: 0, fontSize: 12, fontWeight: 700, color: '#4f46e5', cursor: 'pointer' }}>
                    Clear selection
                  </button>
                )}
                <span style={{ marginLeft: 'auto', fontSize: 12, color: t.textSecondary }}>
                  Selected total <strong style={{ fontSize: 15, color: t.textPrimary, marginLeft: 4, fontVariantNumeric: 'tabular-nums' }}>{rupee(multiTotal)}</strong>
                </span>
              </div>
              {formLocked ? (
                <div style={{ fontSize: 12, color: t.textSecondary, padding: '6px 2px' }}>Select a customer to see the Payment Types they can pay.</div>
              ) : paymentForOptions.length === 0 ? (
                <div style={{ fontSize: 12, color: t.textSecondary, padding: '6px 2px' }}>Nothing is due on this customer's scheme.</div>
              ) : (
                <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '6px 10px' }}>
                  {paymentForOptions.map((o) => {
                    const checked = multiAmounts[o.key] !== undefined;
                    const over = checked && overMax(o.key, multiAmounts[o.key]);
                    const bad = (submitAttempted && checked && !(Number(multiAmounts[o.key]) > 0)) || over;
                    return (
                      <div key={o.key} className="flex items-center" style={{ gap: 8, minHeight: 40, padding: '0 4px 0 9px', borderRadius: 9,
                        border: `1px solid ${bad ? '#ef4444' : checked ? 'rgba(79,70,229,0.45)' : t.inputBorder}`, background: checked ? (isDark ? 'rgba(79,70,229,0.14)' : '#eef2ff') : t.inputBg }}>
                        <label className="flex items-center" style={{ gap: 8, flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 600, color: t.textPrimary, cursor: 'pointer' }}>
                          <input type="checkbox" checked={checked} onChange={() => toggleMultiType(o.key)} style={{ width: 16, height: 16, accentColor: '#4f46e5', margin: 0 }} />
                          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{o.label}</span>
                        </label>
                        <input type="text" inputMode="numeric" aria-label={`${o.label} amount`} disabled={!checked} placeholder="₹ 0"
                          value={checked ? formatAmountDisplay(multiAmounts[o.key]) : ''}
                          onChange={(e) => { const v = clampToMax(o.key, e.target.value.replace(/[^\d]/g, '')); setMultiAmounts((m) => ({ ...m, [o.key]: v })); }}
                          style={{ ...fieldInputStyle(bad), width: 110, padding: '6px 9px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', ...(checked ? {} : { background: t.insetBg, color: t.textSecondary, cursor: 'not-allowed' }) }} />
                        {checked && maxFor(o.key) != null && (
                          <span title={`Left on ${o.label}`} style={{ fontSize: 10.5, fontWeight: 700, whiteSpace: 'nowrap', color: over ? '#dc2626' : t.textSecondary }}>
                            max {rupee(maxFor(o.key) as number)}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {errorFor('multi') && <p style={{ color: '#ef4444', fontSize: 11.5, marginTop: 6 }}>{errorFor('multi')}</p>}
            </div>
          )}
        </div>
      </div>

      {/* ── Toolbar — Building + Employee + global search + Status filters
          (Payment For is filtered via the stat boxes above instead — see
          item 8.3), follow-up badge, Export CSV and Refresh all in a
          single row. Filter widths are kept narrow (and the follow-up
          badge/export button compact) so the whole row fits typical
          laptop/sidebar widths without a horizontal scrollbar; flex-wrap
          only kicks in as a fallback on very small screens instead of
          clipping/hiding anything. ── */}
      <div className="due-report-toolbar rounded-2xl mb-3 p-3" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
        <div className="due-report-toolbar-row flex items-center flex-wrap" style={{ gap: 10 }}>
          <div className="due-report-toolbar-filters flex items-center flex-wrap gap-2" style={{ minWidth: 0 }}>
            {/* V_23.0 item 3 — reordered to: Search Across All Data, Search
                by Employee Name, Search by Building Name, All Status.
                (The "Select Payment For" dropdown that used to sit here was
                removed in an earlier pass: it duplicated the stat boxes'
                click-to-filter above with a different control.) */}
            <div className="due-report-filter-item due-report-global-search relative" style={{ width: 160, flexShrink: 0 }}>
              <MdSearch size={15} style={{ position: 'absolute', left: 10, top: 11, color: t.textSecondary, pointerEvents: 'none' }} />
              <input type="text" placeholder="Search all..." value={globalSearch} onChange={(e) => setGlobalSearch(e.target.value)}
                style={{ width: '100%', background: t.inputBg, border: `1px solid ${t.inputBorder}`, color: t.inputText, borderRadius: 10, padding: '9px 10px 9px 30px', fontSize: 12, outline: 'none' }} />
            </div>
            {showEmployeeFilter && (
              <div className="due-report-filter-item" style={{ width: 140, flexShrink: 0 }}>
                <SearchableSelect t={t} placeholder="Employee" options={employeeNameOptions} value={filterEmployee} onChange={setFilterEmployee} />
              </div>
            )}
            <div className="due-report-filter-item" style={{ width: 140, flexShrink: 0 }}>
              <SearchableSelect t={t} placeholder="Building name" options={buildingNames} value={filterBuilding} onChange={setFilterBuilding} />
            </div>
            <div className="due-report-filter-item" style={{ width: 120, flexShrink: 0 }}>
              <StatusPillSelect t={t} value={statusFilter} onChange={setStatusFilter} />
            </div>
            {anyFilterApplied && (
              <button
                type="button" onClick={clearAllFilters} title="Reset Filters" aria-label="Reset Filters"
                className="flex items-center justify-center rounded-full"
                style={{ width: 36, height: 36, background: 'var(--brand-gradient)', border: 'none', color: '#fff', cursor: 'pointer', flexShrink: 0 }}
              >
                <MdClose size={17} />
              </button>
            )}
          </div>
          {/* V_25.0 — a Head's My Data / Team Data (same look as Payment
              Received's All / Approved / UnApproved), centred in the space
              between the filters (All Status) and Take Follow Ups. */}
          {viewerIsHead && (
            <div className="due-report-scope-tabs flex items-center justify-center" style={{ flex: '1 1 auto', minWidth: 'max-content', padding: '0 12px' }}>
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
            </div>
          )}
          <div className="due-report-toolbar-actions flex items-center gap-2" style={{ marginLeft: 'auto', flexShrink: 0 }}>
            {/* Payment Upcoming lives here (moved from Payment Received). */}
            {isAdmin && (
              <button type="button" onClick={() => navigate(ROUTES.ADMIN.PAYMENT_UPCOMING)}
                className="due-report-export-btn flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold"
                style={{ background: 'var(--brand-gradient)', border: 'none', color: '#fff', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}>
                <MdUpcoming size={16} /> <span className="due-report-export-btn-text">Payment Upcoming</span>
              </button>
            )}
            {/* In-app-only badge — every open customer follow-up across the
                team; clicking it lists them with their follow-up dates. */}
            <button type="button" title="Take Follow Ups" onClick={() => setFollowUpListOpen(true)}
              className="due-report-followup-badge flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold"
              style={{ background: 'var(--brand-gradient)', border: 'none', color: '#fff', whiteSpace: 'nowrap', flexShrink: 0, cursor: 'pointer', fontFamily: 'inherit' }}>
              {/* Same size, padding and font as Export CSV next to it. */}
              <MdNoteAdd size={16} style={{ color: '#fff' }} />
              <span className="due-report-followup-badge-text">Take Follow Ups ({followUpListTasks.length})</span>
            </button>
            {/* V_25.0 — Export CSV is Admin-only. */}
            {isAdmin && (
            <button type="button" onClick={handleExportCsv} disabled={exportingCsv || filteredDueRows.length === 0}
              className="due-report-export-btn flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold"
              style={{ background: 'var(--brand-gradient)', border: 'none', color: '#fff', cursor: exportingCsv ? 'not-allowed' : 'pointer', opacity: exportingCsv ? 0.6 : 1, whiteSpace: 'nowrap', flexShrink: 0 }}>
              <MdDownload size={16} /> <span className="due-report-export-btn-text">{exportingCsv ? 'Exporting…' : 'Export CSV'}</span>
            </button>
            )}
            <button type="button" onClick={handleRefresh} title="Refresh"
              className="due-report-refresh-btn flex items-center justify-center rounded-xl"
              style={{ width: 36, height: 36, background: 'var(--brand-gradient)', border: 'none', color: '#fff', cursor: 'pointer', flexShrink: 0 }}>
              <MdRefresh size={18} />
            </button>
          </div>
        </div>
      </div>

      {/* ── Payment Due table — Customer, Company/Project/Location, Building/
          Wing/Flat, Assigned Employee+Code, Contact, Payment For (color-
          coded badge, matching the top boxes), Amount, Status, Detail,
          Follow Up. ────────────────────────────────────────────────────── */}
      <div className="due-report-table-card rounded-2xl" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
        <div className="due-report-table-scroll" style={{ overflowX: 'auto' }}>
          <table className="due-report-table master-table fit-table" style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1000 }}>
            <thead>
              <tr className="master-table-header-gradient" style={{ background: t.tableHeaderBg }}>
                {['Customer Name', 'Location', 'Building Details', 'Phone Number',
                  ...(showSplitAssign ? ['Assigned by Admin', 'Assigned by Head'] : ['Assigned Employee']), 'Total Amount', 'Details', 'Follow Up'].map((h) => (
                  <th key={h} style={{ padding: '4px 8px', textAlign: 'left', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>
                    {h === 'Building Details' ? <SortHeaderButton label={h} dir={buildingSort} onClick={() => setBuildingSort((d) => nextSortDir(d))} /> : h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loadingDueList ? (
                <tr><td colSpan={tableCols} style={{ padding: 28, textAlign: 'center', color: t.textSecondary }}>Loading payment dues...</td></tr>
              ) : groupedRows.length === 0 ? (
                <tr><td colSpan={tableCols} style={{ padding: 28, textAlign: 'center', color: t.textSecondary }}>
                  {baseDisplayRows.length === 0 ? 'No customers currently have a payment due.' : 'No dues match the selected filters.'}
                </td></tr>
              ) : (
                pagedGroups.map((g) => {
                  const open = expandedCustomers.has(g.customer_id);
                  // Dark red on the black theme was 2.3:1 — overdue amounts use a light red there.
                  // Readable text for a status colour on a plain card (yellow text on white isn't).
                  const chipText = (c: string) => (c === STATUS_COLORS.upcoming ? (isDark ? '#fde047' : '#a16207')
                    : isDark && c === STATUS_COLORS.overdue ? '#fca5a5' : isDark && c === STATUS_COLORS.due_today ? '#86efac' : c);
                  // V_25.0 — red: overdue, green: due today (unpaid), yellow:
                  // upcoming (never in red).
                  const sumOf = (cats: string[]) => g.items.filter((r) => cats.includes(r.dueRow?.due_category ?? '')).reduce((n, r) => n + r.amount, 0);
                  const circles = { overdue: sumOf(['overdue']), due_today: sumOf(['due_today']), upcoming: sumOf(['upcoming']) };
                  return (
                    <React.Fragment key={`cust-${g.customer_id}`}>
                      <tr className="master-table-row-hover" style={{ borderTop: `1px solid ${t.divider}` }}>
                        
                        {/* V_26.0 — one line per record: name · ID, unit, assignee · code. */}
                        <td style={{ padding: '4px 8px', fontSize: 12, color: t.textPrimary, whiteSpace: 'nowrap' }}>
                          {/* V_31.0 — the customer's photo (initial when none). */}
                          <span className="inline-flex items-center gap-2" style={{ verticalAlign: 'middle' }}>
                            {g.customer_image ? (
                              <img src={resolveThumbUrl(g.customer_image)} alt="" className="rounded-full flex-shrink-0" style={{ width: 26, height: 26, objectFit: 'cover' }} />
                            ) : (
                              <span className="inline-flex items-center justify-center rounded-full flex-shrink-0 text-white font-bold" style={{ width: 26, height: 26, fontSize: 11, background: 'var(--grad-purple)' }}>
                                {(g.customer_name || '—').slice(0, 1).toUpperCase()}
                              </span>
                            )}
                            <span>
                              <span style={{ fontWeight: 600 }}>{g.customer_name}</span>
                              <JointOwnerBadge name={jointByCustomer.get(String(g.customer_id))} />
                              <CustomerCodeBadge code={g.customer_code} style={{ marginLeft: 6 }} />
                            </span>
                          </span>
                        </td>
                        <td style={{ padding: '4px 8px', fontSize: 11, color: t.textPrimary, whiteSpace: 'nowrap' }}>
                          <div className="master-cell-truncate" title={g.location || ''}>{g.location || '—'}</div>
                        </td>
                        <td style={{ padding: '4px 8px', fontSize: 11, color: t.textPrimary, whiteSpace: 'nowrap' }}>
                          {unitShort(g.building_name, g.wing_name, g.flat_no)}
                        </td>
                        <td style={{ padding: '4px 8px', fontSize: 11, color: t.textPrimary, whiteSpace: 'nowrap' }}>{g.mobile_number || '—'}</td>
                        {(showSplitAssign
                          ? [g.assigned_head, g.assigned_sub]
                          : [g.assigned_employee_name ? { id: 0, name: g.assigned_employee_name, code: g.assigned_employee_code } : null]
                        ).map((a, idx) => (
                          <td key={idx} style={{ padding: '4px 8px', fontSize: 11, color: t.textPrimary, whiteSpace: 'nowrap' }}>
                            <span style={{ fontWeight: 600 }}>{a?.name || '—'}</span>
                            {/* Client review — the Employee ID as a badge, like the Customer ID. */}
                            {a?.code && <CustomerCodeBadge code={a.code} title="Employee ID" style={{ marginLeft: 6 }} />}
                            {/* V_26.0 — who made the assignment, at a glance. */}
                            {showSplitAssign && idx === 0 && a && <span title="Assigned by Admin" style={{ marginLeft: 6, padding: '0 6px', borderRadius: 999, fontSize: 9.5, fontWeight: 800, lineHeight: 1.6, color: isDark ? '#bfdbfe' : '#1d4ed8', background: isDark ? 'rgba(59,130,246,0.25)' : '#dbeafe', whiteSpace: 'nowrap' }}>by Admin</span>}
                          </td>
                        ))}
                        <td style={{ padding: '4px 8px', whiteSpace: 'nowrap' }}>
                          {/* Boxes and the total on ONE row. */}
                          <DueCircles amounts={circles} size={34}>
                            {/* The total only adds something when more than one box shows. */}
                            {Object.values(circles).filter((v) => v > 0).length > 1 && (
                              <span style={{ fontSize: 10.5, fontWeight: 600, color: t.textSecondary, marginLeft: 4, whiteSpace: 'nowrap' }}>Total {rupee(g.total)}</span>
                            )}
                          </DueCircles>
                        </td>
<td style={{ padding: '4px 8px' }}>
                          {/* V_26.0 — the expand arrow sits at the end of the row. */}
                          <button type="button" onClick={() => toggleExpanded(g.customer_id)}
                            title={open ? 'Hide details' : 'View details'} aria-label={open ? 'Hide details' : 'View details'} aria-expanded={open}
                            className="flex items-center justify-center rounded-lg"
                            style={{ width: 26, height: 26, background: open ? 'var(--brand-gradient)' : t.insetBg, border: `1px solid ${t.surfaceBorder}`, color: open ? '#fff' : 'var(--brand-ink)', cursor: 'pointer' }}>
                            {open ? <MdExpandMore size={18} /> : <MdChevronRight size={18} />}
                          </button>
                        </td>
                        <td style={{ padding: '4px 8px' }}>
                          {(() => {
                            const scheduled = followUpByCustomer.get(String(g.customer_id));
                            const target: FollowUpTarget = { customer_id: g.customer_id, customer_name: g.customer_name, customer_code: g.customer_code };
                            const iconBtn: React.CSSProperties = { width: 26, height: 26, background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, color: 'var(--brand-ink)', cursor: 'pointer' };
                            const isPast = !!scheduled?.due_date && toLocalYmd(scheduled.due_date) < serverTodayYmd();
                            return (
                              <div className="flex items-center gap-1.5" style={{ whiteSpace: 'nowrap' }}>
                                {/* This booking's payment history (same table as Customer Details). */}
                                <button type="button" onClick={() => setHistoryFor({ id: g.customer_id, name: g.customer_name, code: g.customer_code, unit: [g.building_name, g.wing_name && `${g.wing_name} Wing`, g.flat_no && `Flat ${g.flat_no}`].filter(Boolean).join(' - ') })}
                                  title="Payment History" aria-label={`Payment History of ${g.customer_name}`}
                                  className="flex items-center justify-center rounded-lg flex-shrink-0" style={iconBtn}>
                                  <MdHistory size={15} />
                                </button>
                                {/* V_31.0 — this booking's full EMI Schedule (right after Payment History, as the client asked). */}
                                <button type="button" title="EMI Schedule" aria-label={`EMI Schedule of ${g.customer_name}`}
                                  onClick={() => setScheduleFor({ id: g.customer_id, name: g.customer_name, code: g.customer_code, unit: [g.building_name, wingLabel(g.wing_name), g.flat_no && `Flat ${g.flat_no}`].filter(Boolean).join(' · ') })}
                                  className="flex items-center justify-center rounded-lg flex-shrink-0" style={iconBtn}>
                                  <MdCalendarMonth size={14} />
                                </button>
                                <button type="button" onClick={() => openFollowUp(target)}
                                  title={scheduled ? 'Change follow-up' : 'Schedule a follow-up'}
                                  className="flex items-center justify-center rounded-lg flex-shrink-0" style={iconBtn}>
                                  <MdNoteAdd size={14} />
                                </button>
                                <button type="button" onClick={() => openFollowUpHistory(target)} title="Follow-up history"
                                  className="flex items-center justify-center rounded-lg flex-shrink-0" style={iconBtn}>
                                  <MdForum size={13} />
                                </button>
                                {scheduled?.due_date && (
                                  <span style={{ fontSize: 11, fontWeight: 700, color: isPast ? '#dc2626' : 'var(--brand-ink)', whiteSpace: 'nowrap' }}>
                                    {formatDate(scheduled.due_date)}
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                      </tr>
                      {open && (
                        <tr style={{ background: t.insetBg }}>
                          <td colSpan={tableCols} className="due-report-cards-cell" style={{ padding: '6px 8px' }}>
                            {/* Inline Payment Summary: one compact line — the
                                customer's total on the left, then one small
                                chip per due (type, status, amount, duration). */}
                            <div className="due-summary">
                              <div className="due-summary-chips">
                              {g.items.map((r) => (
                                <DueCard key={r.key} t={t} r={r} textColor={chipText(r.statusColor)}
                                  emiWise={emiWiseOpen.has(r.key)} onToggleEmiWise={() => toggleEmiWise(r.key)} />
                              ))}
                              </div>
                              {/* V_26.0 — Extra Pay is money already paid, not a due:
                                  only a grey note here (it never reduces the dues above). */}
                              {g.extraBalance > 0 && (
                                <div style={{ fontSize: 11, color: t.textSecondary, marginTop: 6 }}
                                  title="Paid with Payment For = Extra Pay. Kept separate from EMIs, so the dues above are unchanged.">
                                  Already paid separately: <b>Extra Pay {rupee(g.extraBalance)}</b> (not used for these dues)
                                </div>
                              )}
                              {/* V_26.0 — the latest payment reminder per channel. */}
                              {g.reminders.length > 0 && (
                                <div className="flex items-center gap-2 flex-wrap" style={{ fontSize: 11, color: t.textSecondary, marginTop: 6 }}>
                                  <MdNotificationsActive size={13} /> Reminders:
                                  {g.reminders.map((m) => (
                                    <span key={m.channel} style={{ fontWeight: 600, color: m.status === 'failed' ? '#dc2626' : m.status === 'sent' ? (isDark ? '#86efac' : '#15803d') : t.textSecondary }}>
                                      {m.channel === 'email' ? 'Email' : 'WhatsApp'} {m.status === 'sent' ? `sent ${formatDate(m.sent_at)}` : m.status === 'upcoming' ? 'upcoming' : `${m.status} ${formatDate(m.sent_at)}`}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
              {/* Invisible sentinel row — scrolling near it renders the next
                  100 customers. Only present while there is more to show. */}
              {hasMoreRows && (
                <tr ref={lazyLoadSentinelRef} aria-hidden="true"><td colSpan={tableCols} style={{ padding: 0, border: 'none' }} /></tr>
              )}
            </tbody>
          </table>
        </div>
        {groupedRows.length > 0 && (
          <div className="flex items-center justify-center px-4 py-3" style={{ borderTop: `1px solid ${t.divider}`, fontSize: 12, color: t.textSecondary }}>
            Showing {pagedGroups.length} of {groupedRows.length} customers{hasMoreRows ? ' — scroll down to load more' : ''}
          </div>
        )}
      </div>

      {scheduleFor && (
        <CustomerEmiScheduleModal t={t} customer={scheduleFor} onClose={() => setScheduleFor(null)} />
      )}

      {/* ── Follow-up modal (V_22.0) — note + follow-up date + assigned
          employee for the row's customer, backed by the Task entity. ──── */}
      {followUpRow && createPortal(
        <div className="due-report-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)' }}>
          <div className="due-report-modal rounded-2xl w-full" style={{ maxWidth: 440, background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: `1px solid ${t.divider}` }}>
              <div>
                <div style={{ fontSize: 14.5, fontWeight: 800, color: t.textPrimary }}>{followUpEditing ? 'Change Follow-up' : 'Schedule Follow-up'}</div>
                <div className="flex items-center gap-1.5" style={{ fontSize: 11, color: t.textSecondary }}>{followUpRow.customer_name} <CustomerCodeBadge code={followUpRow.customer_code} /></div>
              </div>
              <button type="button" onClick={closeFollowUp} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.textSecondary }}>
                <MdClose size={20} />
              </button>
            </div>
            <div className="p-5" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                {followUpEditing?.description && (
                  <div style={{ marginBottom: 10, padding: '8px 10px', borderRadius: 10, background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, fontSize: 11.5, color: t.textSecondary }}>
                    <span style={{ fontWeight: 700, color: t.textPrimary }}>Last conversation ({formatDate(followUpEditing.created_at)}):</span>{' '}
                    {followUpEditing.description}
                  </div>
                )}
                <label style={fieldLabelStyle}>Remarks / Note <span style={{ color: '#dc2626' }}>*</span></label>
                <textarea rows={3} value={followUpNote} onChange={(e) => setFollowUpNote(e.target.value)}
                  placeholder="What was discussed with the customer?" style={{ ...fieldInputStyle(), resize: 'vertical' }} />
              </div>
              <div>
                <label style={fieldLabelStyle}>Follow-up Date</label>
                <DateInput t={t} value={followUpDate} min={serverTodayYmd()} onChange={(v) => setFollowUpDate(v)} style={fieldInputStyle()} />
              </div>
              <button type="button" onClick={handleSubmitFollowUp} disabled={followUpSubmitting || !followUpNote.trim()}
                title={!followUpNote.trim() ? 'Enter the remarks first' : undefined}
                className="w-full py-2.5 rounded-xl text-sm font-semibold text-white"
                style={{ background: followUpSubmitting || !followUpNote.trim() ? '#6b7280' : '#16a34a', border: 'none', cursor: followUpSubmitting || !followUpNote.trim() ? 'not-allowed' : 'pointer' }}>
                {followUpSubmitting ? 'Saving...' : followUpEditing ? 'Update Follow-up' : 'Schedule Follow-up'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Follow-up list popup — the badge's own click target: every open
          customer follow-up with the date it's set for, soonest first. ── */}
      {followUpListOpen && createPortal(
        <div className="due-report-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)' }}>
          <div className="due-report-modal rounded-2xl w-full" style={{ maxWidth: 480, maxHeight: '80vh', display: 'flex', flexDirection: 'column', background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 rounded-t-2xl" style={{ background: 'var(--grad-green)' }}>
              <div style={{ fontSize: 14.5, fontWeight: 800, color: '#fff' }}>Follow-ups ({followUpListTasks.length})</div>
              <button type="button" onClick={() => setFollowUpListOpen(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#fff' }}>
                <MdClose size={20} />
              </button>
            </div>
            <div style={{ padding: '8px 0', overflowY: 'auto' }}>
              {followUpListTasks.length === 0 ? (
                <p style={{ color: t.textSecondary, fontSize: 12, padding: '16px 20px' }}>No follow-ups scheduled.</p>
              ) : followUpListTasks.map((task) => {
                const isPast = !!task.due_date && toLocalYmd(task.due_date) < serverTodayYmd();
                return (
                  <div key={task.id} style={{ padding: '10px 20px', borderBottom: `1px solid ${t.divider}` }}>
                    <div className="flex items-center justify-between gap-3">
                      <div style={{ fontSize: 12.5, fontWeight: 700, color: t.textPrimary }}>{task.customer_name || task.title}</div>
                      <div style={{ fontSize: 11.5, fontWeight: 800, color: isPast ? '#dc2626' : 'var(--brand-ink)', whiteSpace: 'nowrap' }}>
                        {task.due_date ? formatDate(task.due_date) : 'No date'}
                      </div>
                    </div>
                    {task.description && (
                      <div style={{ fontSize: 11, color: t.textSecondary, marginTop: 2 }}>{task.description}</div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Follow-up history popup — every follow-up set for one customer,
          oldest first, as a conversation-style log. ─────────────────────── */}
      {historyTarget && createPortal(
        <div className="due-report-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)' }}>
          <div className="due-report-modal rounded-2xl w-full" style={{ maxWidth: 480, maxHeight: '80vh', display: 'flex', flexDirection: 'column', background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}
            onClick={(e) => e.stopPropagation()}>
            {/* Light green header — fixed colors so it looks the same in
                every theme. */}
            <div className="flex items-center justify-between px-5 py-4 rounded-t-2xl" style={{ background: '#dcfce7', borderBottom: '1px solid #bbf7d0' }}>
              <div className="flex items-center gap-2.5">
                <div className="flex items-center justify-center rounded-xl" style={{ width: 34, height: 34, background: '#16a34a', color: '#fff' }}>
                  <MdForum size={18} />
                </div>
                <div>
                  <div style={{ fontSize: 14.5, fontWeight: 800, color: '#14532d' }}>Follow-up History</div>
                  <div className="flex items-center gap-1.5" style={{ fontSize: 11, fontWeight: 600, color: '#166534' }}>{historyTarget.customer_name} <CustomerCodeBadge code={historyTarget.customer_code} /></div>
                </div>
              </div>
              <button type="button" onClick={() => setHistoryTarget(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#14532d' }}>
                <MdClose size={20} />
              </button>
            </div>
            <div style={{ padding: '14px 18px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {historyLoading ? (
                <p style={{ color: t.textSecondary, fontSize: 12 }}>Loading history...</p>
              ) : historyTasks.length === 0 ? (
                <p style={{ color: t.textSecondary, fontSize: 12 }}>No follow-ups yet for this customer.</p>
              ) : groupByDay(historyTasks).map(([day, tasks], gi) => {
                // Each date gets its own color (cycling), used for its date
                // badge and for the stripe/tint of that day's entries.
                const tone = HISTORY_DAY_TONES[gi % HISTORY_DAY_TONES.length];
                return (
                <div key={day} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {/* Date divider — the day the conversation was logged. */}
                  <div className="flex items-center gap-2" style={{ fontSize: 11.5, fontWeight: 800 }}>
                    <span style={{ flex: 1, height: 2, borderRadius: 2, background: tone.soft }} />
                    <span className="inline-flex items-center gap-1" style={{ padding: '3px 11px', borderRadius: 999, background: tone.solid, color: '#fff' }}>
                      <MdEvent size={13} /> {day}
                    </span>
                    <span style={{ flex: 1, height: 2, borderRadius: 2, background: tone.soft }} />
                  </div>
                  {tasks.map((task) => {
                    const open = task.status === 'pending';
                    const reminder = (task.status as string) === 'reminder';
                    return (
                      <div key={task.id} style={{ background: tone.tint, border: `1px solid ${tone.soft}`, borderLeft: `4px solid ${tone.solid}`, borderRadius: 12, padding: '9px 12px' }}>
                        <div className="flex items-center gap-2" style={{ fontSize: 10.5, marginBottom: 5 }}>
                          <span className="inline-flex items-center gap-1" style={{ fontWeight: 800, color: tone.solid }}>
                            <MdPerson size={13} /> {task.assigned_by_name?.trim() || '—'}
                          </span>
                          <span className="inline-flex items-center gap-1" style={{ color: t.textSecondary, fontWeight: 600 }}>
                            <MdAccessTime size={12} /> {formatTime(task.created_at)}
                          </span>
                          <span style={{ marginLeft: 'auto', padding: '2px 8px', borderRadius: 999, fontWeight: 700, color: '#fff', background: reminder ? '#7c3aed' : open ? '#16a34a' : task.status === 'superseded' ? '#6b7280' : '#475569' }}>
                            {reminder ? 'Email sent' : open ? 'Open' : task.status === 'superseded' ? 'Replaced' : 'Closed'}
                          </span>
                        </div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: t.textPrimary, whiteSpace: 'pre-wrap' }}>{task.description || <span style={{ color: t.textSecondary, fontWeight: 500 }}>(no note)</span>}</div>
                        {!reminder && (
                        <div className="flex items-center gap-1.5 flex-wrap" style={{ marginTop: 7, fontSize: 10.5, fontWeight: 700 }}>
                          <span className="inline-flex items-center gap-1" style={{ padding: '2px 8px', borderRadius: 999, background: '#e0f2fe', color: '#0369a1' }}>
                            <MdEventAvailable size={12} /> Next follow-up: {task.due_date ? formatDate(task.due_date) : 'No date'}
                          </span>
                        </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                );
              })}
            </div>
          </div>
        </div>,
        document.body
      )}
      {historyFor && (
        <CustomerPaymentHistoryModal t={t} isDark={isDark} customerId={historyFor.id} customerName={historyFor.name}
          customerCode={historyFor.code} unit={historyFor.unit} vars={cssVars} onClose={() => setHistoryFor(null)} />
      )}
    </div>
  );
};

export default DueReportPage;
