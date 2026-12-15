// ==========================================
// DREAM GROUP CRM - CUSTOMER DETAILS LIST PAGE
// ==========================================
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useListPageState, useOnChange } from '../../../../hooks/useListPageState';
import { createPortal } from 'react-dom';
import JointOwnerBadge from '../../../../components/common/JointOwnerBadge';
import CustomerCodeBadge from '../../../../components/common/CustomerCodeBadge';
import SortHeaderButton, { nextSortDir, type SortDir } from '../../../../components/common/SortHeaderButton';
import { useNavigate } from 'react-router-dom';
import { toast } from '@/utils/toast';
import {
  MdAdd, MdDelete, MdDownload, MdEdit, MdRefresh, MdVisibility,
  MdGroups, MdPersonAddAlt1, MdPersonOff, MdClose,
  MdKeyboardArrowDown, MdMoreVert, MdHistory, MdCalendarMonth, MdPhone, MdEmail,
  MdPayments, MdPrint, MdDescription,
  MdGridView, MdViewList, MdLocationOn, MdBadge, MdEventBusy, MdPendingActions, MdInfoOutline,
} from 'react-icons/md';

import { useAppDispatch, useAppSelector } from '../../../../hooks';
import { useDebouncedValue } from '../../../../hooks/useDebouncedValue';
import { usePermission } from '../../../../hooks/usePermission';
import { useAccessProfile } from '../../../../hooks/useAccessProfile';
import { setPageTitle } from '../../../../redux/slices/uiSlice';
import { AppTheme } from '../../../../styles/theme';
import { useAppearanceTokens } from '../../../../styles/appearanceTokens';
import StatCard from '../../../../components/masters/StatCard';
import DraftsButton from '../../../../components/common/DraftsButton';
import PaginationFooter from '../../../../components/common/PaginationFooter';
import {
  fetchAllCustomerDetails, assignCustomersToEmployee, fetchCustomerPaymentHistory,
  fetchCustomerFullDetails, fetchCustomerScheme,
} from '../../../../services/customerDetailsService';
import CancelBookingModal from '../CancelledBooking/CancelBookingModal';
import {
  collectPayment, fetchPaymentReceipt, deletePayment, paymentForLabel,
} from '../../../../services/paymentService';
import { exportPaymentHistoryPdf, exportPaymentSchedulePdf, exportPaymentReceiptPdf } from './paymentPdfExport.lazy';
import PaymentHistoryTable, { toPaymentHistoryRow, hasReceipt, noReceiptReason } from '../../../../components/common/PaymentHistoryTable';
import { HistoryCard, HistorySection, customerInfoItems, propertyInfoItems } from '../../../../components/common/HistoryPopup';
import { FetchBuildingList, ViewBuilding } from '../../../../services/buildingService';
import { areaRoleLabel, fetchEmployeesWithArea } from '../../../../services/accessService';
import { FetchEmployeeDetails } from '../../../../services/employeeDetailsService';
import {
  Customer, Building, CustomerPaymentRecord, CustomerListSummary, CustomerListFilters,
  PaymentFor, PaymentReceipt, CollectPaymentPayload, isAdminRole,
} from '../../../../types/index';
import { formatDate, showAlert, resolveFileUrl, resolveThumbUrl, unitShort } from '../../../../utils';
import { fetchMyChangeRequests, ChangeRequestRow } from '../../../../services/changeRequestsService';
import './CustomerDetails.css';
import { useRoleBasePath } from '../../../../hooks/useRoleBasePath';
import { BackdatedDot } from '../../../../components/common/BackdatedDot';
import { cssRect, viewportWidth, viewportHeight } from '../../../../utils/appZoom';
import { PaymentReceiptViewModal } from '../../../../components/common/PaymentReceiptViewModal';
import DateInput from '../../../../components/common/DateInput';
import { usePendingRequests, RequestReviewModal, RequestTag, PendingRequestsList, reviewFormPath } from '../../../../components/approvals/RequestReview';

type Theme = AppTheme;

// ── SearchableSelect — module scope (not inside the page component), so
// typing in it never causes the "cursor disappears" bug seen before.
// Click anywhere in the field to open, type to filter live, pick from the
// list, or clear with the X. Used for every filter/picker in this page. ──
const SearchableSelect: React.FC<{
  t: Theme;
  placeholder: string;
  options: string[];
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  // Overrides only the DISPLAYED text of each dropdown option — filtering,
  // the stored value, and what lands in the input box on selection all
  // still work off the plain option string. Used by the Flat No filter to
  // show "A-101 · 2 BHK · 850 Sq Mt" per option while still filtering
  // customers by the bare flat number underneath.
  labelFor?: (opt: string) => string;
  // Fired once the field's dropdown closes with a committed value — either
  // an option was clicked, or the user clicked away. Used by the chip/tag
  // filter bar to collapse a filter back into its compact pill once a value
  // has been chosen, instead of leaving the full dropdown open.
  onCommit?: () => void;
  autoFocus?: boolean;
  // Loading/empty-state support (item 6's Assign Employee fix) — without
  // this, a field whose `options` list is empty (still fetching, fetch
  // failed, or genuinely zero results) rendered its dropdown as literally
  // nothing when clicked: `filtered.length > 0` gated the whole panel, so
  // there was no visual difference between "still loading" and "silently
  // broken". `loading` shows an in-progress row instead of an empty panel;
  // `emptyMessage`/`onRetry` show a real "nothing here" state with a way
  // to recover instead of a dead field.
  loading?: boolean;
  emptyMessage?: string;
  onRetry?: () => void;
}> = ({ t, placeholder, options, value, onChange, disabled, labelFor, onCommit, autoFocus, loading, emptyMessage = 'No options found.', onRetry }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => { setQuery(value); }, [value]);

  // Every dropdown here used to render as a plain position:absolute child
  // of its own field wrapper (z-index 30) — nothing but that number kept it
  // above the results grid/table right below it, and the grid's own cards/
  // rows won a real browser's stacking order often enough that the
  // Customer Name suggestions and the Assign Employee list both ended up
  // visually and click-through BEHIND the table: options looked selectable
  // but the click actually landed on whatever table row/cell was underneath.
  // Portaling to document.body (position:fixed, computed from the field's
  // own bounding rect on open) removes the ambiguity entirely — same fix
  // already applied to RowActionMenu and to CustomerDetailsCrudPage.tsx's
  // own SearchableSelect.
  const openDropdown = () => {
    if (disabled) return;
    const r = cssRect(ref.current);
    if (r) setMenuPos({ top: r.bottom + 4, left: r.left, width: r.width });
    setOpen(true);
  };

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ref.current && !ref.current.contains(target) && !(target as HTMLElement).closest?.('[data-searchable-select-menu]')) {
        setOpen(false);
        onCommit?.();
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onCommit]);

  // Reposition (rather than just closing) on scroll/resize while open — this
  // page's filter row and results grid share one scroll container, so a
  // stale position from an earlier openDropdown() would otherwise drift out
  // from under the field the moment the page scrolls.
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
      <div
        className="flex items-center gap-1.5 px-3 py-2 rounded-xl"
        style={{ background: disabled ? t.insetBg : t.inputBg, border: `1px solid ${t.inputBorder}`, cursor: disabled ? 'not-allowed' : 'text' }}
        onClick={openDropdown}
      >
        <input
          type="text"
          placeholder={placeholder}
          value={query}
          disabled={disabled}
          autoFocus={autoFocus}
          onFocus={openDropdown}
          onChange={(e) => { setQuery(e.target.value); onChange(e.target.value); openDropdown(); }}
          style={{ background: 'transparent', border: 'none', outline: 'none', color: t.inputText, fontSize: 11.5, width: '100%' }}
        />
        {value && !disabled && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onChange(''); setQuery(''); }}
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.textSecondary, padding: 0, display: 'flex', flexShrink: 0 }}
          >
            <MdClose size={15} />
          </button>
        )}
        <MdKeyboardArrowDown size={16} style={{ color: t.textSecondary, flexShrink: 0 }} />
      </div>
      {open && !disabled && menuPos && (loading || filtered.length > 0 || emptyMessage) && createPortal(
        <div
          data-searchable-select-menu
          style={{
            position: 'fixed', top: menuPos.top, left: menuPos.left, width: menuPos.width, zIndex: 200, maxHeight: 220, overflowY: 'auto',
            background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 10,
            boxShadow: '0 8px 24px rgba(0,0,0,0.12)', padding: '4px 0',
          }}
        >
          {loading ? (
            <div className="px-3.5 py-2 text-sm" style={{ color: t.textSecondary, fontFamily: t.fontFamily }}>Loading...</div>
          ) : filtered.length === 0 ? (
            <div className="px-3.5 py-2" style={{ fontFamily: t.fontFamily }}>
              <div className="text-sm" style={{ color: t.textSecondary, marginBottom: onRetry ? 6 : 0 }}>{emptyMessage}</div>
              {onRetry && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onRetry(); }}
                  className="text-sm font-semibold"
                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#7c3aed', padding: 0 }}
                >
                  Retry
                </button>
              )}
            </div>
          ) : (
            filtered.map((opt) => (
              <button
                key={opt} type="button"
                onClick={() => { onChange(opt); setQuery(opt); setOpen(false); onCommit?.(); }}
                className="w-full text-left px-3.5 py-2 text-sm"
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.textPrimary, fontFamily: t.fontFamily }}
              >
                {labelFor ? labelFor(opt) : opt}
              </button>
            ))
          )}
        </div>,
        document.body
      )}
    </div>
  );
};

// Date-field styling now lives in CustomerDetails.css as .cust-date-field —
// colors come in via the --cust-* CSS vars set on the page's outer wrapper.

// Fires showPicker() on both click AND focus — a plain onClick alone opens
// the calendar when the browser-drawn icon is clicked, but clicking into
// the day/month/year text segments only moves focus between them without
// reopening it. Wrapped in try/catch — showPicker() throws if called
// without an active user gesture or while already open.
const openPicker = (e: React.SyntheticEvent<HTMLInputElement>) => {
  try { e.currentTarget.showPicker?.(); } catch { /* already open / no gesture — ignore */ }
};

// The View/Edit/Delete row menu used to render `position:absolute` inside
// the table's own `overflow-x:auto` wrapper — setting only overflow-x
// (with overflow-y left as the default) makes the browser clip BOTH axes
// per the CSS spec, so the dropdown was getting cut off (sometimes down to
// a sliver of the "View" row) any time it opened near the bottom of the
// table. Rendering it into a portal at document.body, positioned with
// `fixed` from the trigger button's own bounding rect, escapes that
// clipped container entirely — the dropdown always shows all three
// options in full, wherever the row sits on screen.
// Compact popup, positioned beside the 3-dot trigger, with a horizontal
// divider between every option (item 7's "Action menu matching Employee
// List style") — same trio as before, just tighter width/padding and
// dividers instead of a plain stacked list.
//
// Opens immediately to the RIGHT of the 3-dot button (not downward below
// the row) so it stays visually attached to the icon that opened it —
// flips to the left when there isn't enough room on the right, and clamps
// vertically so it never runs off the bottom of the screen.
// Checkbox column width (header + rows).
const CHECK_COL_W = 40;
// Action column: three 26px buttons + two 8px gaps + 6px padding each side.
const ACTION_COL_W = 108;
const CUSTOMER_MENU_WIDTH = 186;
const CUSTOMER_MENU_HEIGHT = 240; // up to 6 rows incl. borders/padding (V_23.0 added Cancel Booking)
const computeCustomerMenuPos = (rect: DOMRect): { top: number; left: number } => {
  const spaceRight = viewportWidth() - rect.right;
  const left = spaceRight >= CUSTOMER_MENU_WIDTH + 8
    ? rect.right + 4
    : Math.max(8, rect.left - CUSTOMER_MENU_WIDTH - 4);
  const top = Math.max(8, Math.min(rect.top, viewportHeight() - CUSTOMER_MENU_HEIGHT - 8));
  return { top, left };
};

// One line describing whichever unit this customer actually booked. A shop
// booking carries no wing/flat at all (the two sides are mutually
// exclusive — see the Customer form's unitType), so the flat-only template
// this used to inline rendered "Dream Vista, undefined Wing, undefined"
// for every shop customer on the grid view. The table's own Building
// Details cell already branched on unit_type; this gives the card the same
// treatment from one place.
// V_26.0 — "2026-05-05" → "5th of every month".
const dayOfMonthLabel = (ymd: string, day?: number | null): string => {
  const d = day || Number(String(ymd).slice(8, 10));
  if (!d) return formatDate(ymd);
  const v = d % 100;
  const suffix = v >= 11 && v <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[d % 10] ?? 'th';
  return `${d}${suffix} of every month`;
};

// Client review — Monthly Installment Date column: the day stands out ("5th") with
// "of every month" beside it, inside one bordered badge with a calendar icon.
const PaymentDayBadge: React.FC<{ ymd: string; day?: number | null; isDark: boolean }> = ({ ymd, day, isDark }) => {
  const label = dayOfMonthLabel(ymd, day);
  const m = /^(\d+\w{2}) (of every month)$/.exec(label);
  const ink = isDark ? '#99f6e4' : '#0a5c5c';
  return (
    <span title={`Next EMI on ${formatDate(ymd)}`}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 10px 3px 8px', borderRadius: 999, fontSize: 11, lineHeight: 1.4,
        background: isDark ? 'rgba(20,184,166,0.16)' : '#eef7f7', border: `1px solid ${isDark ? 'rgba(153,246,228,0.35)' : '#b9dede'}`, color: ink, whiteSpace: 'nowrap' }}>
      <MdCalendarMonth size={13} style={{ flexShrink: 0 }} />
      {m ? (<><span style={{ fontWeight: 800 }}>{m[1]}</span><span style={{ fontWeight: 600, opacity: 0.85 }}>{m[2]}</span></>)
        : <span style={{ fontWeight: 700 }}>{label}</span>}
    </span>
  );
};

// Client review — same short form as Payment Due / Received / Upcoming:
// "Daisy - B/401" (a shop: "Daisy - Shop 12").
const unitLabel = (c: Customer): string => {
  if (!c.building_name) return '—';
  return c.unit_type === 'shop'
    ? `${c.building_name} - Shop ${c.shop_no || '—'}`
    : unitShort(c.building_name, c.wing_name, c.flat_no);
};

const RowActionMenu: React.FC<{
  t: Theme; pos: { top: number; left: number };
  onView: () => void; onEdit?: () => void; onCancelBooking?: () => void;
  onDownloadHistory: () => void; onDownloadSchedule: () => void;
  /** V_26.0 — Admin: a request waits on this customer. */
  onReview?: () => void;
}> = ({ t, pos, onView, onEdit, onCancelBooking, onDownloadHistory, onDownloadSchedule, onReview }) => createPortal(
  <div
    data-customer-row-menu
    style={{
      position: 'fixed', top: pos.top, left: pos.left, zIndex: 100, minWidth: 186,
      background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 8,
      boxShadow: '0 6px 16px rgba(0,0,0,0.16)', overflow: 'hidden',
    }}
  >
    <button type="button" onClick={onView}
      className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
      style={{ background: 'transparent', border: 'none', borderBottom: `1px solid ${t.divider}`, cursor: 'pointer', color: t.textPrimary, fontFamily: t.fontFamily }}>
      <MdVisibility size={14} color="var(--brand-gradient)" /> View
    </button>
    {onReview && (
      <button type="button" onClick={onReview}
        className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-xs whitespace-nowrap"
        style={{ background: '#fffbeb', border: 'none', borderBottom: `1px solid ${t.divider}`, cursor: 'pointer', color: '#92400e', fontWeight: 700, fontFamily: t.fontFamily }}>
        <MdVisibility size={14} /> Review request
      </button>
    )}
    {/* Edit is only rendered when a handler was supplied — an employee is
        not given it. There is no Delete entry: customers are never deleted
        from this list (use Cancel Booking instead). */}
    {onEdit && (
      <button type="button" onClick={onEdit}
        className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
        style={{ background: 'transparent', border: 'none', borderBottom: `1px solid ${t.divider}`, cursor: 'pointer', color: t.textPrimary, fontFamily: t.fontFamily }}>
        <MdEdit size={13} color="var(--brand-ink)" /> Edit
      </button>
    )}
    {/* Admin cancels directly; an employee's goes to admin approval. Hidden
        while a request is already pending (the handler isn't passed). */}
    {onCancelBooking && (
      <button type="button" onClick={onCancelBooking}
        className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-xs whitespace-nowrap"
        style={{ background: 'transparent', border: 'none', borderBottom: `1px solid ${t.divider}`, cursor: 'pointer', color: '#dc2626', fontFamily: t.fontFamily }}>
        <MdEventBusy size={14} /> Cancel Booking
      </button>
    )}
    <button type="button" onClick={onDownloadHistory}
      className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-xs whitespace-nowrap"
      style={{ background: 'transparent', border: 'none', borderBottom: `1px solid ${t.divider}`, cursor: 'pointer', color: t.textPrimary, fontFamily: t.fontFamily }}>
      <MdDownload size={13} color="#7c3aed" /> Download Payment History
    </button>
    <button type="button" onClick={onDownloadSchedule}
      className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-xs whitespace-nowrap"
      style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.textPrimary, fontFamily: t.fontFamily }}>
      <MdDownload size={13} color="#059669" /> Download Schedule
    </button>
  </div>,
  document.body
);

// ── Grid card — module scope, mirrors Employee Grid View's card design
// (avatar/status top, 3-dot menu top-right, contact rows below) so the two
// modules' Grid Views read as one consistent visual language (item 10). ──
const CustomerCard: React.FC<{
  c: Customer; t: Theme; isDark: boolean;
  onOpenMenu: (e: React.MouseEvent<HTMLButtonElement>) => void;
  menuOpen: boolean; menuPos: { top: number; left: number } | null;
  onView: () => void; onEdit?: () => void; onCancelBooking?: () => void;
  onDownloadHistory: () => void; onDownloadSchedule: () => void;
  onOpenPaymentHistory: () => void; onOpenScheme: () => void;
}> = ({ c, t, isDark, onOpenMenu, menuOpen, menuPos, onView, onEdit, onCancelBooking, onDownloadHistory, onDownloadSchedule, onOpenPaymentHistory, onOpenScheme }) => {
  const statusBg = c.status === 'active' ? '#dcfce7' : '#fee2e2';
  const statusColor = c.status === 'active' ? '#16a34a' : '#dc2626';
  return (
    <div className="rounded-2xl p-4" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex flex-col items-center flex-shrink-0" style={{ gap: 4 }}>
            {c.customer_photo_url ? (
              <img src={resolveThumbUrl(c.customer_photo_url)} alt="" className="rounded-full" style={{ width: 48, height: 48, objectFit: 'cover' }} />
            ) : (
              <div className="flex items-center justify-center rounded-full text-white font-bold"
                style={{ width: 48, height: 48, background: 'var(--grad-purple)', fontSize: 15 }}>
                {(c.customer_name || '—').slice(0, 1).toUpperCase()}
              </div>
            )}
            <span className="inline-flex items-center gap-1 px-1.5 rounded-full font-semibold"
              style={{ background: statusBg, color: statusColor, fontSize: 10, lineHeight: '14px', whiteSpace: 'nowrap' }}>
              <span className="w-1 h-1 rounded-full bg-current" /> {c.status === 'active' ? 'Active' : 'Inactive'}
            </span>
          </div>
          <div className="min-w-0">
            <div style={{ fontSize: 13, fontWeight: 700, color: t.textPrimary, lineHeight: 1.25, wordBreak: 'break-word' }}>
              {c.customer_name}
            </div>
            {c.cancellation_pending && (
              <span title="Cancel Booking request is waiting for admin approval"
                className="inline-flex items-center rounded-full px-2"
                style={{ background: '#b45309', color: '#fff', fontSize: 9.5, fontWeight: 700, lineHeight: '16px' }}>
                Cancellation Pending
              </span>
            )}
            {c.customer_code ? (
              <CustomerCodeBadge code={c.customer_code} onClick={onView} />
            ) : (
              <span style={{ fontSize: 11, fontWeight: 600, color: '#7c3aed' }}>—</span>
            )}
          </div>
        </div>
        <div className="flex items-center" style={{ gap: 2, flexShrink: 0 }}>
          <button type="button" title="Show Payment History" onClick={onOpenPaymentHistory}
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.textSecondary, padding: 2 }}>
            <MdHistory size={16} />
          </button>
          <button type="button" title="Show Scheme" onClick={onOpenScheme}
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.textSecondary, padding: 2 }}>
            <MdCalendarMonth size={16} />
          </button>
          <div style={{ position: 'relative' }}>
            <button type="button" onClick={onOpenMenu} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.textSecondary, padding: 2 }}>
              <MdMoreVert size={18} />
            </button>
            {menuOpen && menuPos && (
              <RowActionMenu t={t} pos={menuPos} onView={onView} onEdit={onEdit} onCancelBooking={onCancelBooking}
                onDownloadHistory={onDownloadHistory} onDownloadSchedule={onDownloadSchedule} />
            )}
          </div>
        </div>
      </div>

      <div className="space-y-1.5" style={{ fontSize: 11, color: t.textSecondary }}>
        <div className="flex items-center gap-1.5 min-w-0">
          <MdEmail size={14} className="flex-shrink-0" />
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.email || '—'}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <MdPhone size={14} className="flex-shrink-0" />
          {c.mobile_number || '—'}
        </div>
        <div className="flex items-center gap-1.5">
          <MdLocationOn size={14} className="flex-shrink-0" />
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.address || '—'}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <MdBadge size={14} className="flex-shrink-0" />
          {unitLabel(c)}
        </div>
      </div>

      <div style={{ fontSize: 10, color: t.textSecondary, marginTop: 10, paddingTop: 8, borderTop: `1px solid ${t.divider}` }}>
        Booked on {formatDate(c.booking_date)}
      </div>
    </div>
  );
};

// Client review — the red "i" badge marks an Incomplete customer; hovering it lists, as bullets,
// what this customer still needs before they become a normal customer.
const IncompleteInfo: React.FC<{ missing?: string[]; since?: string | null; color?: string }> = ({ missing, since, color = '#dc2626' }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const show = () => { const r = ref.current?.getBoundingClientRect(); if (r) setPos({ left: Math.min(r.left, window.innerWidth - 290), top: r.bottom + 6 }); };
  const hide = () => setPos(null);
  const items = missing ?? [];
  return (
    <span ref={ref} tabIndex={0} aria-label={items.length ? `Still missing: ${items.join(', ')}` : 'About Incomplete Customer'}
      onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}
      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', verticalAlign: 'middle', marginLeft: 6,
        width: 16, height: 16, borderRadius: 999, background: color, boxShadow: '0 1px 2px rgba(0,0,0,0.25)', cursor: 'help' }}>
      {/* A plain "i": dot + stem, white on the red circle. */}
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" style={{ display: 'block' }}>
        <circle cx="5" cy="1.9" r="1.25" fill="#fff" />
        <rect x="3.95" y="4" width="2.1" height="5.2" rx="1.05" fill="#fff" />
      </svg>
      {pos && createPortal(
        <div role="tooltip" style={{ position: 'fixed', left: pos.left, top: pos.top, zIndex: 9999, width: 280, background: '#1f2937', color: '#fff', borderRadius: 10, padding: '10px 12px', fontSize: 12, lineHeight: 1.45, boxShadow: '0 8px 24px rgba(0,0,0,0.25)', pointerEvents: 'none' }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>{items.length ? 'Still missing for this customer:' : 'Incomplete Customer'}</div>
          {items.length > 0 ? (
            <ul style={{ margin: 0, paddingLeft: 18, listStyle: 'disc' }}>
              {items.map((m) => <li key={m}>{m}</li>)}
            </ul>
          ) : (
            <div>Saved before every document was uploaded.</div>
          )}
          {/* Client review — "Incomplete since" lives here now (was a red line under the name). */}
          {since && (
            <div style={{ marginTop: 6, fontWeight: 700, color: '#fca5a5' }}>
              Incomplete since {formatDate(since)}{(() => {
                const days = Math.floor((Date.now() - new Date(since).getTime()) / 86400000);
                return days >= 1 ? ` · ${days} day${days === 1 ? '' : 's'}` : '';
              })()}
            </div>
          )}
          <div style={{ marginTop: 6, opacity: 0.8, fontSize: 11 }}>No portal login yet — it is created and e-mailed automatically once all of these are in.</div>
        </div>,
        document.body,
      )}
    </span>
  );
};

const CustomerDetailsListPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { isDark, t, cssVars: appearanceCssVars } = useAppearanceTokens();
  const role = useAppSelector((s) => s.auth.role);
  // This page is mounted under /admin AND /employee (an employee sees the
  // same list, scoped server-side to their assigned customers), so its own
  // links must follow whichever tree the user is actually in — a
  // hardcoded '/admin/...' here would bounce an employee off
  // ProtectedRoute. See hooks/useRoleBasePath.
  const paths = useRoleBasePath();
  // V_25.0 — a Head assigns only to the Executives reporting to them, and
  // only a Head with "Can Add Customer" gets the Add button (the customer
  // still goes to Admin approval).
  const access = useAccessProfile();
  // V_26.0 — Admin approves employees' customer requests right here: the
  // "Waiting for your approval" box, a tag on each customer with one, and
  // the Review popup (no separate Pending Approval page).
  const pending = usePendingRequests('customer', paths.isAdmin);
  const pendingByCustomer = useMemo(() => {
    const m = new Map<string, ChangeRequestRow[]>();
    for (const r of pending.rows) if (r.entity_id != null) m.set(String(r.entity_id), [...(m.get(String(r.entity_id)) ?? []), r]);
    return m;
  }, [pending.rows]);
  const [showRequests, setShowRequests] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('approvals') === '1'; } catch { return false; }
  });
  const [reviewRow, setReviewRow] = useState<ChangeRequestRow | null>(null);
  // Add / edit requests open in the real form; the rest in the review popup.
  const openReview = (r: ChangeRequestRow) => { const to = reviewFormPath(r); if (to) navigate(to); else setReviewRow(r); };
  // The old customers.assign permission counts only for Admin and for
  // employees whose department is not set up yet (same rule as the API);
  // otherwise only a Head assigns, to their own Executives.
  const assignPermission = usePermission('customers', 'assign');
  const legacyAssignPermission = assignPermission && (paths.isAdmin || Boolean(access.profile?.legacy));
  const headTeam = !paths.isAdmin && !legacyAssignPermission ? (access.profile?.customer_team ?? []) : [];
  const canAddCustomer = paths.isAdmin || Boolean(access.profile && !access.profile.legacy && access.profile.can_add_customer);
  const needsAllEmployees = paths.isAdmin || legacyAssignPermission;
  const isAdmin = isAdminRole(role);
  // V_25.0 — once the employee's department is set up: an Executive only
  // views (View / Payment History / Download Schedule); a Head may also
  // Edit and Cancel Booking (both go to Admin approval). The top boxes
  // become All / Assigned by Head / Assigned by Admin.
  const setUpEmployee = !paths.isAdmin && Boolean(access.profile && !access.profile.legacy);
  const isHead = Boolean(access.profile && access.profile.head_of.length > 0);
  const viewOnly = setUpEmployee && !isHead;
  const canEditCustomer = paths.isAdmin || (setUpEmployee && isHead);
  const showSplitAssign = paths.isAdmin || isHead;
  // V_26.0 — Cancel Booking: Admin, Refund (a department not set up yet
  // keeps it, as before) and a Head, for their own and team's customers; no
  // other Executive. An employee's request goes to Admin approval. Same rule
  // the server applies.
  const canCancelBooking = access.has('cancelled_booking') || (setUpEmployee && isHead);

  // allCustomers now holds ONLY the current server page (see fetchCustomers
  // below) — previously this held up to 1000 rows fetched once, with
  // filtering/pagination done client-side in memory. Past 1000 customers
  // that was a real correctness bug (rows past the cutoff silently never
  // appeared anywhere on this page, not just a performance issue), not
  // just something worth optimizing — see `total` below for the real
  // server-side count driving pagination now.
  const [allCustomers, setAllCustomers] = useState<Customer[]>([]);
  const [total, setTotal] = useState(0);
  // A small, server-searched result set (top 25, matching whatever's
  // currently typed into the customer-name field) used ONLY for the
  // customer-name autocomplete and the "select a name -> auto-fill
  // Building/Wing/Flat" convenience (handleCustomerNameFilterChange below)
  // — decoupled from allCustomers so those two features keep working
  // independent of the real table/pagination. Previously this was a single
  // unfiltered fetch of up to 1000 customers on mount — harmless with a
  // few hundred customers, but a real per-load cost (and still an
  // eventual correctness cap) once a company has tens of thousands. Since
  // selecting a suggestion only ever picks from what's currently rendered
  // in the dropdown, and the dropdown only ever renders what's in this
  // array, narrowing it to a live search has no effect on either feature's
  // correctness — see the fetch effect below.
  const [customerDirectory, setCustomerDirectory] = useState<Customer[]>([]);
  const [summary, setSummary] = useState<CustomerListSummary>({ total_customers: 0, active_customers: 0, inactive_customers: 0, new_this_month: 0, assigned_customers: 0, unassigned_customers: 0 });
  const [loading, setLoading] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [page, setPage] = useListPageState('page', 1);
  const [limit, setLimit] = useListPageState('limit', 10);
  const [view, setView] = useState<'grid' | 'list'>('list');

  const [buildings, setBuildings] = useState<Building[]>([]);
  const [employees, setEmployees] = useState<{ id: string; label: string }[]>([]);

  // ── filters ──────────────────────────────────────────────────────────
  const [customerNameFilter, setCustomerNameFilter] = useState('');
  // This is now a real server-side search (see fetchCustomers below), so —
  // same reasoning as Audit History/Leads — debounce it rather than firing
  // a network request on every keystroke.
  const debouncedCustomerNameFilter = useDebouncedValue(customerNameFilter, 400);
  const [buildingFilter, setBuildingFilter] = useState('');
  const [wingFilter, setWingFilter] = useState('');
  const [floorFilter, setFloorFilter] = useState('');
  const [flatNoFilter, setFlatNoFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  // Item 13: the assign/unassign area doubles as an Assigned/Unassigned
  // filter on the table below it.
  const [assignmentStatusFilter, setAssignmentStatusFilter] = useState<'all' | 'assigned' | 'unassigned'>('all');
  // V_31.0 (client review) — the Incomplete Customers box filters to them.
  const [incompleteOnly, setIncompleteOnly] = useState(false);
  const [assignedKindFilter, setAssignedKindFilter] = useState<'all' | 'by_head' | 'by_admin'>('all');

  // ── selection + assignment ──────────────────────────────────────────
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [assigning, setAssigning] = useState(false);

  // ── row action menu + modals ────────────────────────────────────────
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [infoModal, setInfoModal] = useState<{
    type: 'payment'; customer: Customer; loading: boolean;
    payments?: CustomerPaymentRecord[];
    // Total Cost of Flat — the list's own Customer type doesn't carry
    // flat_amount, so this is fetched alongside everything else above via
    // the same allSettled call (fetchCustomerFullDetails), best-effort.
    // Pending Amount is derived from this and `payments` at render time
    // (totalFlatCost - sum of payments) — see its own comment below for
    // why this replaced a separate fetchCustomerDue() call.
    totalFlatCost?: number;
  } | null>(null);

  // same customer. ────────────────────────────────────────────────────
  const [collectPaymentModal, setCollectPaymentModal] = useState<{ customer: Customer } | null>(null);
  const [cpPaymentFor, setCpPaymentFor] = useState<PaymentFor>('EMIAmount');
  const [cpAmount, setCpAmount] = useState('');
  const [cpInstDate, setCpInstDate] = useState('');
  const [cpModeOfPayment, setCpModeOfPayment] = useState('');
  const [cpChequeNumber, setCpChequeNumber] = useState('');
  const [cpClearanceDate, setCpClearanceDate] = useState('');
  const [cpCompany, setCpCompany] = useState('');
  const [cpMaintenance, setCpMaintenance] = useState('');
  const [cpIsAdvancePay, setCpIsAdvancePay] = useState(false);
  const [cpDate, setCpDate] = useState('');
  const [cpPaymentDate, setCpPaymentDate] = useState('');
  const [collecting, setCollecting] = useState(false);

  // ── View Receipt modal — layered on top of the Payment History modal,
  // opened from a "View Receipt" button on each of its rows. ──────────
  const [receiptModal, setReceiptModal] = useState<{ transactionId: string; loading: boolean; data?: PaymentReceipt; pendingApproval?: boolean } | null>(null);

  useEffect(() => { dispatch(setPageTitle('Customer Details')); }, [dispatch]);

  // ── Employee dropdown for "Assign to Employee" — root cause of the
  // reported "select customer, open Assign, dropdown stays empty" bug:
  // this fetch used to run exactly once on page mount with its failure
  // silently swallowed (empty catch, no toast, no retry) and no way to
  // notice it had failed, since the field itself stays disabled — and
  // invisible — until a customer is actually selected. If that one
  // mount-time request hit any transient failure (auth/token refresh
  // race on initial load, a network blip), `employees` stayed `[]` for
  // the rest of the page's life with zero visible sign anything was
  // wrong, right up to the exact moment the user needed it. Fix: surface
  // the failure with a toast, and retry automatically the moment the
  // Assign row becomes usable (a customer gets checked) if the list is
  // still empty, so a one-off failure self-heals instead of requiring a
  // full page reload.
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const fetchEmployeesForAssignment = useCallback(async () => {
    setLoadingEmployees(true);
    try {
      // activeOnly=true — don't offer a deactivated employee as an
      // assignee for a customer.
      // V_26.0 — only employees whose department has Customer Details
      // (Recovery), not e.g. Sales. If that list can't load, everyone is
      // offered as before and the server still checks.
      const [res, withCustomers] = await Promise.all([
        FetchEmployeeDetails(1, 1000, undefined, true),
        fetchEmployeesWithArea('customers').catch(() => null),
      ]);
      if (res.success) {
        // V_26.0 — department · designation in the label, so two people with
        // the same name can be told apart when assigning. V_29.0 — the
        // department that gives Customer Details (e.g. "Recovery · Executive"),
        // not the employee's first department.
        setEmployees((res.rows ?? []).filter((e) => !withCustomers || withCustomers.has(String(e.id))).map((e) => {
          const role = areaRoleLabel(withCustomers?.get(String(e.id))) || [e.department, e.designation].filter(Boolean).join(' · ');
          return { id: e.id, label: `${e.first_name} ${e.last_name} (${e.employee_code})${role ? ` — ${role}` : ''}` };
        }));
      } else {
        toast.error('Failed to load employees for assignment.');
      }
    } catch {
      toast.error('Failed to load employees for assignment. Please try again.');
    } finally {
      setLoadingEmployees(false);
    }
  }, []);

  // ── fetch everything this page needs ────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const res = await FetchBuildingList(1, 1000);
        if (res.success) setBuildings(res.rows ?? []);
      } catch { /* dropdowns just stay empty if this fails */ }
    })();
    // The full employee list is only for assigning from this page (Admin /
    // the existing assign permission); a Head picks from their team, and
    // everyone else can't assign — so don't load up to 1000 rows for them.
    if (needsAllEmployees) fetchEmployeesForAssignment();
  }, [fetchEmployeesForAssignment, needsAllEmployees]);

  // Customer-name autocomplete — a small server search (top 25) that
  // re-runs as the user types, instead of one unfiltered fetch of up to
  // 1000 rows on mount. Keyed on the same debounced value that drives the
  // main table's own name filter, so both settle together; an empty query
  // still returns a small "most recent" batch so the field isn't empty the
  // moment it's focused. See customerDirectory's own declaration for why
  // narrowing this is safe for the auto-populate feature too.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchAllCustomerDetails(1, 25, { customer_name: debouncedCustomerNameFilter || undefined });
        if (!cancelled && res.success) setCustomerDirectory(res.rows ?? []);
      } catch { /* autocomplete just stays at its last results if this fails */ }
    })();
    return () => { cancelled = true; };
  }, [debouncedCustomerNameFilter]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      // The dropdown itself now lives in a document.body portal (see
      // RowActionMenu), so it's no longer inside menuRef — it's tagged
      // with data-customer-row-menu instead, and both are checked here.
      if (menuRef.current?.contains(target)) return;
      if (target.closest?.('[data-customer-row-menu]')) return;
      setOpenMenuId(null);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // ── cascading Building -> Wing -> Floor -> Flat option lists ────────────
  // FetchBuildingList (used for the Building Name options below) is a LIST
  // endpoint — its wings/floors/flats are placeholder entries sized to match
  // aggregate counts only (empty name/label/flat_no on every one of them;
  // see buildingService.ts's fromListRow), never real names. Real wing/
  // floor/flat names only come from the per-building detail endpoint
  // (ViewBuilding), so once a specific building is selected here its real
  // detail is fetched and THAT backs the Wing/Floor/Flat option lists below
  // — not the list row's placeholders. Customer itself carries no floor_id
  // (only flat_no), but the backend resolves Floor to a real filter by
  // joining through the customer's flat (see buildActiveFilters below and
  // customer.repository.ts's findCustomerList) — Floor narrows the Flat No
  // list here AND filters the customer list on its own, independently of
  // whether a specific flat is also picked. ──────────────────────────────
  const buildingNameOptions = useMemo(() => Array.from(new Set(buildings.filter((b) => b.is_active).map((b) => b.building_name))), [buildings]);
  const selectedBuilding = useMemo(() => buildings.find((b) => b.building_name === buildingFilter), [buildings, buildingFilter]);

  const [buildingDetail, setBuildingDetail] = useState<Building | null>(null);
  const [loadingBuildingDetail, setLoadingBuildingDetail] = useState(false);
  useEffect(() => {
    if (!selectedBuilding) { setBuildingDetail(null); return; }
    let cancelled = false;
    setLoadingBuildingDetail(true);
    (async () => {
      try {
        const res = await ViewBuilding(selectedBuilding.id);
        if (!cancelled && res.success) setBuildingDetail(res.data);
      } catch { /* Wing/Floor/Flat just stay empty if this fails */ }
      finally { if (!cancelled) setLoadingBuildingDetail(false); }
    })();
    return () => { cancelled = true; };
  }, [selectedBuilding?.id]);

  const wingNameOptions = useMemo(() => (buildingDetail ? Array.from(new Set(buildingDetail.wings.map((w) => w.name))) : []), [buildingDetail]);
  const selectedWing = useMemo(() => buildingDetail?.wings.find((w) => w.name === wingFilter), [buildingDetail, wingFilter]);
  const floorLabelOptions = useMemo(() => (selectedWing ? Array.from(new Set(selectedWing.floors.map((f) => f.label))) : []), [selectedWing]);
  const selectedFloor = useMemo(() => selectedWing?.floors.find((f) => f.label === floorFilter), [selectedWing, floorFilter]);
  const flatsInScope = useMemo(() => selectedFloor?.flats ?? [], [selectedFloor]);

  // ── fetch the customer list itself ──────────────────────────────────
  // Client review — Building Details column sort (server-side, whole list).
  const [buildingSort, setBuildingSort] = useState<SortDir>('');

  // Shared by fetchCustomers (below) and handleExportCsv — both need the
  // SAME current-filter-chips-as-backend-params translation, building/
  // wing/flat resolved to ids (selectedBuilding/selectedWing/selectedFloor
  // above) since the backend can only filter those by id, never by
  // display name.
  const buildActiveFilters = (): CustomerListFilters => ({
    customer_name: debouncedCustomerNameFilter,
    building_id: selectedBuilding?.id,
    wing_id: selectedWing?.id,
    // V_30.0 — the Floor filter was never actually sent to the backend: it
    // only narrowed the Flat No dropdown's own options below, so picking a
    // floor without also picking one specific flat left the list
    // completely unfiltered. floor_id is sent whenever a floor is chosen,
    // independent of whether a specific flat is also picked.
    floor_id: selectedFloor?.id,
    flat_id: selectedFloor?.flats.find((fl) => fl.flat_no === flatNoFilter)?.id,
    from_date: fromDate,
    to_date: toDate,
    assignment_status: assignmentStatusFilter === 'all' ? undefined : assignmentStatusFilter,
    assigned_kind: assignedKindFilter === 'all' ? undefined : assignedKindFilter,
    incomplete: incompleteOnly ? 'true' : undefined,
    sort: buildingSort ? `building_${buildingSort}` as const : undefined,
  });

  // Real server pagination + filtering (see customer.repository.ts's
  // findCustomerList).
  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAllCustomerDetails(page, limit, buildActiveFilters());
      if (res.success) {
        setAllCustomers(res.rows ?? []);
        setTotal(res.total ?? 0);
        if (res.summary) setSummary(res.summary);
      } else toast.error('Failed to Fetch Customers');
    } catch {
      toast.error('Failed to fetch customers. Please try again.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, limit, debouncedCustomerNameFilter, selectedBuilding?.id, selectedWing?.id, flatNoFilter, selectedFloor, fromDate, toDate, assignmentStatusFilter, assignedKindFilter, incompleteOnly, buildingSort]);

  useEffect(() => { fetchCustomers(); }, [fetchCustomers]);

  // V_26.0 — an employee's own customers still waiting for Admin approval
  // are listed (greyed) at the top, so a submission never just vanishes.
  // Reloaded with the list and when the tab is focused again.
  const [pendingCreates, setPendingCreates] = useState<ChangeRequestRow[]>([]);
  const loadPendingCreates = useCallback(() => {
    if (paths.isAdmin) return;
    fetchMyChangeRequests({ module: 'customer', action: 'create', status: 'pending' })
      .then(setPendingCreates)
      .catch(() => { /* the list itself still shows; this is extra */ });
  }, [paths.isAdmin]);
  useEffect(() => { loadPendingCreates(); }, [loadPendingCreates, allCustomers]);
  useEffect(() => { window.addEventListener('focus', loadPendingCreates); return () => window.removeEventListener('focus', loadPendingCreates); }, [loadPendingCreates]);
  const pendingName = (r: ChangeRequestRow) => {
    const v = { ...r.new_values, ...(r.admin_values ?? {}) } as Record<string, unknown>;
    return [v.name, v.middle_name, v.last_name].filter(Boolean).join(' ') || `Request #${r.id}`;
  };
  const pendingMobile = (r: ChangeRequestRow) => {
    const v = { ...r.new_values, ...(r.admin_values ?? {}) } as Record<string, unknown>;
    return v.mobile_number ? `${v.mobile_country_code ?? ''} ${v.mobile_number}`.trim() : '';
  };
  const flatNoOptions = useMemo(() => Array.from(new Set(flatsInScope.map((fl) => fl.flat_no))), [flatsInScope]);
  // "A-101" -> "A-101 · 2 BHK · 850 Sq Mt" for the Flat No dropdown's option
  // text — filtering/selection still work off the bare flat_no.
  const flatLabelFor = (flatNo: string): string => {
    const fl = flatsInScope.find((f) => f.flat_no === flatNo);
    if (!fl) return flatNo;
    const parts = [flatNo, fl.flat_type, fl.area_sqft != null ? `${fl.area_sqft} Sq Mt` : null].filter(Boolean);
    return parts.join(' · ');
  };

  const customerNameOptions = useMemo(() => Array.from(new Set(customerDirectory.map((c) => c.customer_name))), [customerDirectory]);
  // A Head picks from their own team; Admin (and holders of the existing
  // assign permission) from every active employee.
  const assignableEmployees = useMemo(
    () => (headTeam.length > 0
      ? headTeam.map((m) => ({ id: String(m.id), label: `${m.name}${m.employee_code ? ` (${m.employee_code})` : ''}` }))
      : employees),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [employees, headTeam.map((m) => m.id).join(',')],
  );
  // V_29.0 — Admin may leave customers Unassigned; a Head may take them
  // back from their Executives ("Assign to Me").
  const UNASSIGNED_OPTION = 'Unassigned';
  const ASSIGN_TO_ME_OPTION = 'Assign to Me';
  const employeeOptions = useMemo(
    () => [
      ...(paths.isAdmin ? [UNASSIGNED_OPTION] : headTeam.length > 0 ? [ASSIGN_TO_ME_OPTION] : []),
      ...assignableEmployees.map((e) => e.label),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [assignableEmployees, paths.isAdmin, headTeam.length > 0],
  );

  const clearAllFilters = () => {
    setCustomerNameFilter(''); setBuildingFilter(''); setWingFilter(''); setFloorFilter(''); setFlatNoFilter('');
    setFromDate(''); setToDate(''); setAssignmentStatusFilter('all'); setIncompleteOnly(false);
  };
  const anyFilterApplied =
    !!customerNameFilter || !!buildingFilter || !!wingFilter || !!floorFilter || !!flatNoFilter || !!fromDate || !!toDate
    || assignmentStatusFilter !== 'all' || incompleteOnly;

  // Every filter is fully independent — setting/typing into Customer Name
  // touches ONLY customerNameFilter. An earlier version of this handler
  // auto-populated Building/Wing/Floor/Flat No from the matched customer's
  // own booking as a "convenience"; that is exactly the "other filters get
  // automatically selected" behavior reported against this page, so it has
  // been removed outright rather than merely guarded — the user must
  // explicitly set every filter they want applied.
  const handleCustomerNameFilterChange = (v: string) => {
    setCustomerNameFilter(v);
  };

  // allCustomers IS the current page now — the server already applied
  // every filter above (see fetchCustomers) and returned exactly this
  // page's rows, so there's no client-side filtering or slicing left to
  // do here. Resetting to page 1 on filter change still matters — a
  // filter narrowing the result set out from under an already-deep page
  // number would otherwise land on an empty or out-of-range page.
  useOnChange(() => setPage(1), [debouncedCustomerNameFilter, buildingFilter, wingFilter, floorFilter, flatNoFilter, fromDate, toDate, assignmentStatusFilter, assignedKindFilter, incompleteOnly, buildingSort]);

  const pageRows = allCustomers;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const from = total === 0 ? 0 : (safePage - 1) * limit + 1;
  const to = Math.min(safePage * limit, total);

  const pageBtns = () => {
    const start = Math.max(1, Math.min(safePage - 2, totalPages - 4));
    const end = Math.min(totalPages, start + 4);
    const arr: number[] = [];
    for (let i = start; i <= end; i++) arr.push(i);
    return arr;
  };

  // ── checkbox selection — item 13: an inactive customer can't be
  // selected for assignment at all (its checkbox is disabled in the
  // table), so these never need to guard against one slipping in via a
  // stale selection. ──────────────────────────────────────────────────
  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const activePageRows = useMemo(() => pageRows.filter((c) => c.status === 'active'), [pageRows]);
  const toggleSelectAllOnPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected = activePageRows.length > 0 && activePageRows.every((c) => next.has(c.id));
      activePageRows.forEach((c) => (allSelected ? next.delete(c.id) : next.add(c.id)));
      return next;
    });
  };

  const assignmentEnabled = selectedIds.size > 0;
  // V_24.0 — the "Search Employee / Assign to Employee" toolbar is only
  // shown to a caller who actually has the new Customers.assign
  // permission (admin/superadmin always do, per usePermission's own
  // bypass) — previously any authenticated role could reassign, matching
  // the backend's own now-tightened /customers/assign-employees route.
  const canAssignCustomers = legacyAssignPermission || headTeam.length > 0;
  // Executives (and anyone who can't assign) get no selection checkboxes.
  const showCheckboxes = paths.isAdmin || canAssignCustomers;
  const tableCols = 10 + (showCheckboxes ? 1 : 0) + (showSplitAssign ? 1 : 0);

  // Self-healing retry: if the mount-time fetch above ever failed (or is
  // still in flight when the user checks a customer), pick it back up the
  // moment the Assign row actually becomes usable, instead of leaving the
  // dropdown silently empty until a full page reload. Fires at most ONCE
  // per selection (guarded by retriedForSelectionRef, reset when the
  // selection is cleared) — a legitimately-empty employee table must not
  // turn this into a tight fetch loop every time loadingEmployees flips.
  const retriedForSelectionRef = useRef(false);
  useEffect(() => {
    if (!assignmentEnabled) { retriedForSelectionRef.current = false; return; }
    if (needsAllEmployees && employees.length === 0 && !loadingEmployees && !retriedForSelectionRef.current) {
      retriedForSelectionRef.current = true;
      fetchEmployeesForAssignment();
    }
  }, [assignmentEnabled, employees.length, loadingEmployees, fetchEmployeesForAssignment, needsAllEmployees]);

  const handleAssign = async () => {
    const unassign = paths.isAdmin && employeeSearch === UNASSIGNED_OPTION;
    const toMe = headTeam.length > 0 && employeeSearch === ASSIGN_TO_ME_OPTION;
    const employee = assignableEmployees.find((e) => e.label === employeeSearch);
    if (!employee && !unassign && !toMe) {
      toast.error('Select an employee to assign to.');
      return;
    }
    if (unassign) {
      const ok = await showAlert.confirm(`${selectedIds.size} customer(s) will have no employee assigned.`, 'Leave Unassigned?');
      if (!ok.isConfirmed) return;
    }
    setAssigning(true);
    try {
      const res = await assignCustomersToEmployee({
        customer_ids: Array.from(selectedIds), employee_id: employee && !unassign && !toMe ? employee.id : null, assign_to_me: toMe,
      });
      // V_26.0 — a Head's change waits for Admin approval (Pending Approvals).
      if (res.pending) toast.success(res.message || 'Sent to Admin for approval.');
      else toast.success('Customer(s) Assigned Successfully');
      setSelectedIds(new Set());
      setEmployeeSearch('');
      fetchCustomers();
    } catch (err) {
      toast.error((err as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Failed to assign customer(s).');
    } finally {
      setAssigning(false);
    }
  };

  // ── row actions ──────────────────────────────────────────────────────
  // V_23.0 — Cancelled Booking module: admin-only, requires a reason (the
  // dialog's own inputValidator blocks Confirm on a blank one — see
  // showAlert.confirmWithReason). Never deletes anything — soft-marks the
  // customer is_customer_deleted (backend also sets is_active=false, which
  // is what removes them from this very list) and moves them to the new
  // Cancelled Booking page, where their full booking/payment history and
  // this reason stay visible.
  // Cancel Booking popup (CancelBookingModal): an admin's submit cancels
  // now; an employee's is sent for admin approval (the backend enforces
  // this). Never deletes anything — a cancelled customer moves to the
  // Cancelled Booking page with its full history.
  const [cancelTarget, setCancelTarget] = useState<Customer | null>(null);
  const handleCancelBooking = (c: Customer) => {
    setOpenMenuId(null);
    setCancelTarget(c);
  };

  const openPaymentHistory = async (c: Customer) => {
    setInfoModal({ type: 'payment', customer: c, loading: true });
    try {
      // Payment History is unchanged; Total Flat Cost is fetched alongside
      // it so the modal can show it and derive Pending Amount from it —
      // using allSettled so a full-details failure never blocks the
      // existing payment history from rendering.
      //
      // Pending Amount used to come from fetchCustomerDue's remaining_amount
      // — that's "how much is currently OVERDUE" (getTotalDueAmount), a
      // completely different number from "how much of the flat cost is
      // still unpaid": a customer who just paid their Booking Amount with
      // no EMI due yet has $0 overdue but ~the whole flat cost still
      // outstanding, which is what this line, sitting directly under
      // "Total Flat Cost", is actually supposed to show. Fixed by deriving
      // it here instead: totalFlatCost minus the sum of this customer's own
      // payments (the same figure the modal's own Grand Total already
      // shows), so the two numbers are guaranteed to agree.
      const [historyRes, fullRes] = await Promise.allSettled([
        fetchCustomerPaymentHistory(c.id),
        fetchCustomerFullDetails(c.id),
      ]);
      if (historyRes.status === 'rejected') throw historyRes.reason;
      setInfoModal({
        type: 'payment', customer: c, loading: false,
        payments: historyRes.value.rows,
        totalFlatCost: fullRes.status === 'fulfilled' ? fullRes.value.data?.total_cost ?? undefined : undefined,
      });
    } catch {
      toast.error('Failed to load payment history.');
      setInfoModal(null);
    }
  };

  // ── Download Payment History PDF — client-side (jsPDF), reuses the same
  // data sources openPaymentHistory does. ─────────────────────────────────
  const handleDownloadPaymentHistoryPdf = async (c: Customer) => {
    try {
      const [historyRes, fullRes] = await Promise.allSettled([
        fetchCustomerPaymentHistory(c.id),
        fetchCustomerFullDetails(c.id),
      ]);
      if (historyRes.status === 'rejected') throw historyRes.reason;
      const totalFlatCost = fullRes.status === 'fulfilled' ? fullRes.value.data?.total_cost ?? null : null;
      // Same fix as openPaymentHistory above — Pending Amount is the flat
      // cost minus what this customer has actually paid, not the separate
      // "currently overdue" figure fetchCustomerDue used to supply here.
      // V_26.0 — approved payments only.
      const totalPaid = historyRes.value.rows.filter((p) => p.is_approved).reduce((s, p) => s + p.amount, 0);
      const pendingAmount = totalFlatCost != null ? Math.max(0, totalFlatCost - totalPaid) : null;
      await exportPaymentHistoryPdf(c, historyRes.value.rows, totalFlatCost, pendingAmount);
    } catch {
      toast.error('Failed to generate the payment history PDF.');
    }
  };

  // ── Download Schedule PDF — client-side (jsPDF), same EMI schedule data
  // as the "Show Scheme" page (fetchCustomerScheme). ──────────────────────
  const handleDownloadSchedulePdf = async (c: Customer) => {
    try {
      const res = await fetchCustomerScheme(c.id);
      if (!res.success || !res.data) throw new Error('No scheme data');
      await exportPaymentSchedulePdf(res.data);
    } catch {
      toast.error('Failed to generate the payment schedule PDF.');
    }
  };



  const handleCollectPayment = async () => {
    if (!collectPaymentModal) return;
    const amountNum = Number(cpAmount);
    if (!cpAmount.trim() || Number.isNaN(amountNum)) {
      toast.error('Enter a valid amount.');
      return;
    }
    setCollecting(true);
    try {
      const payload: CollectPaymentPayload = {
        customer_id: Number(collectPaymentModal.customer.id),
        amount: amountNum,
        payment_for: cpPaymentFor,
        // date/payment_date: only Admin/SuperAdmin callers actually get to
        // set these — the backend silently forces "now" for everyone else
        // (see paymentService.ts) — still sent as-is either way.
        date: cpDate || undefined,
        payment_date: cpPaymentDate || undefined,
        inst_date: cpInstDate || undefined,
        cheque_number: cpChequeNumber.trim() || undefined,
        clearance_date: cpClearanceDate || undefined,
        company: cpCompany.trim() || undefined,
        mode_of_payment: cpModeOfPayment.trim() || undefined,
        maintenance: cpMaintenance.trim() ? Number(cpMaintenance) : undefined,
        is_advance_pay: cpPaymentFor === 'EMIAmount' ? cpIsAdvancePay : undefined,
      };
      const res = await collectPayment(payload);
      toast.success(res.tag ? `${res.message} (${res.tag})` : res.message || 'Payment collected successfully.');
      const collectedFor = collectPaymentModal.customer;
      setCollectPaymentModal(null);
      // Refresh the Payment History modal (payments + due + remaining) if
      // it's open for the same customer, so the new payment shows up
      // without the user having to close and reopen it.
      if (infoModal && infoModal.type === 'payment' && infoModal.customer.id === collectedFor.id) {
        openPaymentHistory(collectedFor);
      }
    } catch {
      toast.error('Failed to collect payment.');
    } finally {
      setCollecting(false);
    }
  };

  // ── View Receipt ─────────────────────────────────────────────────────
  // Legacy blocks receipt/PDF access until an admin approves the payment —
  // the backend returns 403 for that specific case (admins bypass it
  // server-side), which is shown here as an inline "pending approval"
  // state inside the modal rather than treated like any other failure.
  const openReceipt = async (transactionId: string) => {
    setReceiptModal({ transactionId, loading: true });
    try {
      const res = await fetchPaymentReceipt(transactionId);
      setReceiptModal({ transactionId, loading: false, data: res.data });
    } catch (err: any) {
      if (err?.response?.status === 403) {
        setReceiptModal({ transactionId, loading: false, pendingApproval: true });
        return;
      }
      toast.error('Failed to load receipt.');
      setReceiptModal(null);
    }
  };

  // ── Download Receipt PDF — client-side (jsPDF), matching the reference
  // "PAYMENT RECEIPT" design (see paymentPdfExport.ts). Only reachable once
  // receiptModal.data exists at all, which itself required the approval
  // gate above to pass. ───────────────────────────────────────────────────
  const handleDownloadReceiptPdf = () => {
    if (!receiptModal?.data) return;
    exportPaymentReceiptPdf(receiptModal.data);
  };

  // ── Download Receipt directly from the Payment History table's Action
  // column — fetches the same approval-gated receipt data openReceipt does,
  // without needing the View Receipt modal open first. ────────────────────
  const handleDownloadReceiptForTransaction = async (transactionId: string) => {
    try {
      const res = await fetchPaymentReceipt(transactionId);
      await exportPaymentReceiptPdf(res.data);
    } catch (err: any) {
      if (err?.response?.status === 403) {
        toast.error('Receipt is not available until this payment is approved.');
        return;
      }
      toast.error('Failed to download receipt.');
    }
  };

  // ── Delete Payment (admin-only) — triggers the backend's EMI
  // recalculation ripple for EMIAmount transactions. Confirm dialog warns
  // about that specifically rather than using the generic delete-confirm
  // wording, since this is a bigger blast radius than a normal row delete. ─
  const handleDeletePayment = async (payment: CustomerPaymentRecord, customer: Customer) => {
    const isEmi = payment.payment_type === 'EMIAmount';
    const result = await showAlert.confirm(
      // V_31.0 — one part of a Multiple Payment: the whole entry goes.
      payment.payment_group
        ? `This payment is part of a Multiple Payment (one receipt for several Payment Types). Deleting it permanently deletes every Payment Type in that receipt for ${customer.customer_name}, and recalculates their dues.`
        : isEmi
        ? `This will permanently delete this ₹${payment.amount.toLocaleString('en-IN')} EMI payment and recalculate every other EMI transaction for ${customer.customer_name}.`
        : `This will permanently delete this ₹${payment.amount.toLocaleString('en-IN')} payment for ${customer.customer_name}.`,
      'Delete Payment?'
    );
    if (!result.isConfirmed) return;
    try {
      await deletePayment(payment.id);
      toast.success('Payment deleted.');
      openPaymentHistory(customer);
    } catch {
      toast.error('Failed to delete payment.');
    }
  };

  // allCustomers is only the current page now, so export can no longer
  // just read it off state — it does its own one-off fetch honoring the
  // SAME active filter chips (buildActiveFilters) but a high limit, so
  // the export still covers every filtered customer, not just the page
  // on screen. Capped at 5000: large enough that a real company's
  // filtered result set is very unlikely to exceed it, without needing a
  // dedicated unpaginated backend export endpoint (the way Leads has) for
  // this pass — a good candidate for one if this cap is ever actually hit.
  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const res = await fetchAllCustomerDetails(1, 5000, buildActiveFilters());
      const exportRows = res.rows ?? [];
      if (exportRows.length === 0) {
        toast.error('No customers to export.');
        return;
      }
      const header = [
        'Employee Code', 'Employee Name', 'Customer Name', 'Mobile', 'Email', 'Company', 'Project', 'Building',
        'Wing / Shop', 'Flat / Shop No', 'Unit Type / Area', 'Booking Date', 'Monthly EMI', 'Monthly Installment Date',
      ];
      const rows = exportRows.map((c) => [
        c.assigned_employee_code || '', c.assigned_employee_name || '', c.customer_name, c.mobile_number, c.email,
        c.company_name || '', c.project_name || '', c.building_name,
        c.unit_type === 'shop' ? 'Shop' : c.wing_name,
        c.unit_type === 'shop' ? (c.shop_no || '') : c.flat_no,
        c.unit_type === 'shop'
          ? `Shop${c.shop_area != null ? ` / ${c.shop_area} Sq Mt` : ''}`
          : `${c.flat_type || ''}${c.area_sqft != null ? ` / ${c.area_sqft} Sq Mt` : ''}`,
        formatDate(c.booking_date), c.monthly_emi ?? '',
        c.monthly_installment_date ? dayOfMonthLabel(c.monthly_installment_date, c.installment_day) : '',
      ]);
      const csv = [header, ...rows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `customers_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Failed to export customers. Please try again.');
    } finally {
      setExportingCsv(false);
    }
  };

  // ── CSS custom properties for CustomerDetails.css — set once here from
  // this page's own theme values, consumed by the cust-* classes used
  // throughout this page's filters/table/modals below. Also spreads in
  // the appearance system's shared vars so .cust-btn-primary (Add
  // Customer) responds to appearance switching like every other primary
  // CTA — see CustomerDetailsCrudPage.tsx for the same change. ──────────
  const cssVars = {
    ...appearanceCssVars,
    '--cust-field-bg': t.inputBg, '--cust-field-border': t.inputBorder, '--cust-field-text': t.inputText,
    '--cust-inset-bg': t.insetBg, '--cust-text-primary': t.textPrimary, '--cust-text-secondary': t.textSecondary,
    '--cust-surface-bg': t.surfaceBg, '--cust-surface-border': t.surfaceBorder, '--cust-divider': t.divider,
  } as React.CSSProperties;

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="cust-list-page" style={{ fontFamily: t.fontFamily, ...cssVars }}>

      {/* ── KPI cards — All/Assigned/Un Assigned Customer, doubling as the
          assignment filter (item 3): clicking a box applies that filter to
          the table below and highlights itself as the active one. Replaces
          the old Active/Inactive pair, which never reflected a real
          "inactive customer" concept anyway (see getCustomerListSummary's
          comment) and duplicated the separate Assigned/Unassigned toggle
          that used to sit further down this page. ─────────────────────── */}
      <div className={`cust-stat-grid grid grid-cols-1 gap-3 mb-5 ${paths.isAdmin ? 'sm:grid-cols-3 lg:grid-cols-5' : 'sm:grid-cols-2 lg:grid-cols-4'}`}>
        {setUpEmployee ? ([
          { filterKey: 'all', label: 'All Customers', value: summary.total_customers, icon: MdGroups, color: '#7c3aed' },
          { filterKey: 'by_head', label: 'Assigned by Head', value: summary.assigned_by_head ?? 0, icon: MdPersonAddAlt1, color: '#16a34a' },
          { filterKey: 'by_admin', label: 'Assigned by Admin', value: summary.assigned_by_admin ?? 0, icon: MdPersonAddAlt1, color: '#0369a1' },
        ] as const).map(({ filterKey, ...card }) => (
          <StatCard key={filterKey} {...card} bg="" loading={loading} compact
            active={!incompleteOnly && assignedKindFilter === filterKey}
            onClick={() => { setIncompleteOnly(false); setAssignedKindFilter(filterKey); }}
            surfaceBg={t.surfaceBg} surfaceBorder={t.surfaceBorder} textPrimary={t.textPrimary} textSecondary={t.textSecondary} />
        )) : ([
          { filterKey: 'all', label: 'All Customers', value: summary.total_customers, icon: MdGroups, color: '#7c3aed' },
          { filterKey: 'assigned', label: 'Assigned Customers', value: summary.assigned_customers, icon: MdPersonAddAlt1, color: '#16a34a' },
          { filterKey: 'unassigned', label: 'Un Assigned Customers', value: summary.unassigned_customers, icon: MdPersonOff, color: '#ea580c' },
        ] as const).map(({ filterKey, ...card }) => (
          <StatCard key={filterKey} {...card} bg="" loading={loading} compact
            active={!showRequests && !incompleteOnly && assignmentStatusFilter === filterKey}
            onClick={() => { setShowRequests(false); setIncompleteOnly(false); setAssignmentStatusFilter(filterKey); }}
            surfaceBg={t.surfaceBg} surfaceBorder={t.surfaceBorder} textPrimary={t.textPrimary} textSecondary={t.textSecondary} />
        ))}
        {/* V_31.0 (client review) — customers saved without all documents. */}
        <StatCard label="Incomplete Customers" value={summary.incomplete_customers ?? 0} icon={MdInfoOutline} color="#b45309" bg="" loading={loading} compact
          active={!showRequests && incompleteOnly}
          onClick={() => { setShowRequests(false); setIncompleteOnly((v) => !v); }}
          surfaceBg={t.surfaceBg} surfaceBorder={t.surfaceBorder} textPrimary={t.textPrimary} textSecondary={t.textSecondary} />
        {paths.isAdmin && (
          <StatCard label="Waiting for your approval" value={pending.rows.length} icon={MdPendingActions} color="#b45309" bg="" fill={pending.rows.length ? "linear-gradient(135deg, #d97706, #b45309)" : undefined} loading={pending.loading && pending.rows.length === 0} compact
            active={showRequests} onClick={() => setShowRequests((v) => !v)}
            surfaceBg={t.surfaceBg} surfaceBorder={t.surfaceBorder} textPrimary={t.textPrimary} textSecondary={t.textSecondary} />
        )}
      </div>

      {/* ── Filters row ───────────────────────────────────────────────── */}
      <div className="rounded-2xl mb-5 p-5" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
        {/* Fields only — no section heading, per explicit product decision.
            flex-nowrap + horizontal scroll (not flex-wrap) keeps every
            filter on one row instead of spilling to a 2nd row, same
            technique already used by the toolbar row below. Each filter
            below sets ONLY its own state — no filter clears, overwrites, or
            disables another. The option LIST a filter offers may still be
            narrowed by ones set before it (Wing's options come from
            whichever Building is selected, same as any real drill-down
            picker), but that's a list of valid choices to show, never a
            value picked on the user's behalf, and every field stays
            enabled and independently usable — a genuinely empty option
            list surfaces via SearchableSelect's own empty-state message,
            not by disabling the field. */}
        <div className="cust-filter-row flex items-end gap-3" style={{ flexWrap: 'nowrap', overflowX: 'auto', paddingBottom: 2 }}>
          <div style={{ flex: '1 1 150px', minWidth: 130 }}>
            <label className="cust-filter-label">Customer Name</label>
            <SearchableSelect t={t} placeholder="Customer" options={customerNameOptions} value={customerNameFilter} onChange={handleCustomerNameFilterChange} />
          </div>
          <div style={{ flex: '1 1 150px', minWidth: 130 }}>
            <label className="cust-filter-label">Building</label>
            <SearchableSelect t={t} placeholder="Building" options={buildingNameOptions} value={buildingFilter}
              onChange={setBuildingFilter} />
          </div>
          <div style={{ flex: '1 1 130px', minWidth: 115 }}>
            <label className="cust-filter-label">Wing</label>
            <SearchableSelect t={t} placeholder={loadingBuildingDetail ? 'Loading wings...' : 'Select wing'} options={wingNameOptions} value={wingFilter}
              loading={loadingBuildingDetail}
              emptyMessage={selectedBuilding ? 'No wings found for this building.' : 'Select a Building first to see its wings.'}
              onChange={setWingFilter} />
          </div>
          <div style={{ flex: '1 1 130px', minWidth: 115 }}>
            <label className="cust-filter-label">Floor</label>
            <SearchableSelect t={t} placeholder="Select floor" options={floorLabelOptions} value={floorFilter}
              emptyMessage={selectedWing ? 'No floors found for this wing.' : 'Select a Wing first to see its floors.'}
              onChange={setFloorFilter} />
          </div>
          <div style={{ flex: '1 1 130px', minWidth: 115 }}>
            <label className="cust-filter-label">Flat No</label>
            <SearchableSelect t={t} placeholder="Flat no." options={flatNoOptions} value={flatNoFilter}
              emptyMessage={selectedFloor ? 'No flats found for this floor.' : 'Select a Floor first to see its flats.'}
              onChange={setFlatNoFilter} labelFor={flatLabelFor} />
          </div>
          <div style={{ flex: '1 1 125px', minWidth: 115 }}>
            <label className="cust-filter-label">From Date</label>
            <DateInput t={t} value={fromDate} onChange={(v) => setFromDate(v)} className="cust-date-field" />
          </div>
          <div style={{ flex: '1 1 125px', minWidth: 115 }}>
            <label className="cust-filter-label">To Date</label>
            <DateInput t={t} value={toDate} onChange={(v) => setToDate(v)} className="cust-date-field" />
          </div>

          {/* Always visible (not just when a filter is applied), per explicit
              product decision — clicking it with nothing set is a harmless
              no-op (clearAllFilters just re-sets already-empty state), and
              a fixed clear-filters button reads clearer than one that
              appears/disappears as you type. */}
          <button
            type="button" onClick={clearAllFilters} title="Reset Filters" aria-label="Reset Filters"
            className="flex items-center justify-center rounded-full"
            style={{ width: 36, height: 36, background: 'var(--brand-gradient)', border: 'none', color: '#fff', cursor: 'pointer', flexShrink: 0, opacity: anyFilterApplied ? 1 : 0.5 }}
          >
            <MdClose size={17} />
          </button>
        </div>
      </div>

      {/* ── Toolbar — Search Employee + Assign to Employee together on the
          left, Add Customer / Grid-List / Export CSV / Refresh on the
          right — one row whenever it fits. V_26.0: when it doesn't (e.g. a
          1024px laptop), the right group wraps onto its own row instead of
          scrolling out of sight (Export CSV / Refresh were cut off). ───── */}
      <div className="cust-toolbar-row flex items-end justify-between gap-3 mb-2" style={{ flexWrap: 'wrap' }}>
        {canAssignCustomers && (
          <div className="cust-toolbar-left flex items-end gap-3" style={{ flexWrap: 'nowrap', flexShrink: 0 }}>
            <div className="cust-assign-select" style={{ width: 240 }}>
              <label className="cust-filter-label">Search Employee</label>
              <SearchableSelect
                t={t}
                placeholder={loadingEmployees ? 'Loading employees...' : 'Select employee'}
                options={employeeOptions}
                value={employeeSearch}
                onChange={setEmployeeSearch}
                disabled={!assignmentEnabled}
                loading={loadingEmployees}
                emptyMessage={employees.length === 0 ? 'No employees found.' : 'No matching employees.'}
                onRetry={employees.length === 0 && !loadingEmployees ? fetchEmployeesForAssignment : undefined}
              />
            </div>
            <button
              type="button"
              onClick={handleAssign}
              disabled={!assignmentEnabled || !employeeSearch || assigning}
              className="cust-assign-btn px-5 py-2.5 rounded-xl text-sm font-semibold"
              style={{
                background: !assignmentEnabled || !employeeSearch || assigning ? t.insetBg : 'var(--grad-purple)',
                color: !assignmentEnabled || !employeeSearch || assigning ? t.textSecondary : '#fff',
                border: `1px solid ${!assignmentEnabled || !employeeSearch || assigning ? t.surfaceBorder : 'transparent'}`,
                cursor: !assignmentEnabled || !employeeSearch || assigning ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap',
              }}
            >
              {assigning ? 'Assigning...' : employeeSearch === UNASSIGNED_OPTION ? 'Unassign' : 'Assign to Employee'}
            </button>
          </div>
        )}

        <div className="cust-toolbar-right flex items-center gap-2.5" style={{ flexWrap: 'wrap', flexShrink: 0, marginLeft: 'auto' }}>
          <button type="button" onClick={() => setView((v) => (v === 'grid' ? 'list' : 'grid'))}
            title={view === 'grid' ? 'Switch to List View' : 'Switch to Grid View'}
            className="cust-view-toggle-btn flex items-center justify-center rounded-xl"
            style={{ width: 40, height: 40, background: 'var(--brand-gradient)', border: '1px solid var(--brand-gradient)', color: '#fff', cursor: 'pointer' }}>
            {view === 'grid' ? <MdViewList size={18} /> : <MdGridView size={18} />}
          </button>
          {/* Admin only. An employee's list shows only the customers
              ASSIGNED to them, so one they created here would disappear
              from their own list the moment it saved — and assigning is
              itself an admin action. Nothing is taken away from anyone:
              this page was a placeholder on the employee side until now. */}
          {canAddCustomer && <DraftsButton module="customer" addPath={`${paths.customerDetails}/add`} showOwner={paths.isAdmin} />}
          {canAddCustomer && (
            <button type="button" onClick={() => navigate(`${paths.customerDetails}/add`)}
              className="cust-add-btn flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold text-white"
              style={{ background: 'var(--brand-gradient)', border: 'none', cursor: 'pointer', whiteSpace: 'nowrap' }}>
              <MdAdd size={18} /> <span className="cust-add-btn-text">Add Customer</span>
            </button>
          )}
          {/* V_25.0 — Export CSV is Admin-only. */}
          {paths.isAdmin && (
          <button type="button" onClick={handleExportCsv} disabled={exportingCsv}
            className="cust-export-btn flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold text-white"
            style={{ background: 'var(--brand-gradient)', border: 'none', cursor: exportingCsv ? 'not-allowed' : 'pointer', opacity: exportingCsv ? 0.6 : 1 }}>
            <MdDownload size={17} /> <span className="cust-export-btn-text">{exportingCsv ? 'Exporting…' : 'Export CSV'}</span>
          </button>
          )}
          <button type="button" onClick={fetchCustomers} title="Refresh"
            className="cust-refresh-btn flex items-center justify-center rounded-xl"
            style={{ width: 40, height: 40, background: 'var(--brand-gradient)', border: 'none', color: '#fff', cursor: 'pointer' }}>
            <MdRefresh size={18} />
          </button>
        </div>
      </div>
      {/* ── V_26.0 — Admin: the requests waiting for approval ─────────── */}
      {showRequests && paths.isAdmin && (
        <PendingRequestsList t={t} isDark={isDark} rows={pending.rows} loading={pending.loading} onReview={openReview} onShowAll={() => setShowRequests(false)} />
      )}
      {/* ── Table / Grid ──────────────────────────────────────────────── */}
      <div className="rounded-2xl" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, display: showRequests && paths.isAdmin ? 'none' : undefined }}>
        {view === 'grid' ? (
          <div className="p-5">
            {pendingCreates.length > 0 && (
              <div className="mb-4 rounded-xl p-3" role="note" style={{ background: isDark ? 'rgba(234,179,8,0.12)' : '#fefce8', border: `1px solid ${t.surfaceBorder}`, fontSize: 12, color: t.textPrimary }}>
                <b>Waiting for Admin approval:</b>{' '}
                {pendingCreates.map((r) => `${pendingName(r)} (sent ${formatDate(r.requested_at)})`).join(', ')}
              </div>
            )}
            {loading ? (
              <div className="cust-empty-state">Loading customers...</div>
            ) : pageRows.length === 0 ? (
              <div className="cust-empty-state">No customers found.</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {pageRows.map((c) => (
                  <CustomerCard key={c.id} c={c} t={t} isDark={isDark}
                    onOpenMenu={(e) => {
                      if (openMenuId === c.id) { setOpenMenuId(null); setMenuPos(null); return; }
                      const r = cssRect(e.currentTarget)!;
                      setMenuPos(computeCustomerMenuPos(r));
                      setOpenMenuId(c.id);
                    }}
                    menuOpen={openMenuId === c.id} menuPos={menuPos}
                    onView={() => { setOpenMenuId(null); navigate(`${paths.customerDetails}/view/${c.id}`); }}
                    onEdit={canEditCustomer ? () => { setOpenMenuId(null); navigate(`${paths.customerDetails}/edit/${c.id}`); } : undefined}
                    onCancelBooking={c.cancellation_pending || !canCancelBooking ? undefined : () => { setOpenMenuId(null); handleCancelBooking(c); }}
                    onDownloadHistory={() => { setOpenMenuId(null); handleDownloadPaymentHistoryPdf(c); }}
                    onDownloadSchedule={() => { setOpenMenuId(null); handleDownloadSchedulePdf(c); }}
                    onOpenPaymentHistory={() => openPaymentHistory(c)}
                    onOpenScheme={() => navigate(`${paths.customerDetails}/scheme/${c.id}`)}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
        <div className="master-table-scroll cust-list-table-scroll">
          <table className="cust-list-table master-table fit-table" style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1150 }}>
            <thead>
              <tr className="master-table-header-gradient" style={{ background: t.tableHeaderBg }}>
                {showCheckboxes && (
                <th style={{ padding: '10px 0', width: CHECK_COL_W, minWidth: CHECK_COL_W, textAlign: 'center' }}>
                  <input type="checkbox" title="Select all active customers on this page" style={{ display: 'block', margin: '0 auto' }}
                    checked={activePageRows.length > 0 && activePageRows.every((c) => selectedIds.has(c.id))} onChange={toggleSelectAllOnPage} />
                </th>
                )}
                {['Action', 'Customer Details', ...(showSplitAssign ? ['Assigned by Admin', 'Assigned by Head'] : ['Employee Name']), 'Contact Details', 'Company / Project', 'Building Details', 'Unit Type / Flat Total', 'Booking Date', 'Monthly EMI Amount', 'Monthly Installment Date'].map((h) => (
                  <th key={h}
                    style={h === 'Action'
                      // V_24.0 fix — this column holds 3 separate controls
                      // (the 3-dot menu trigger + Show Payment History +
                      // Show Scheme icon buttons), unlike Employee List's
                      // single 3-dot trigger. A tight 64px (right for
                      // Employee/Payment Received/Approval) squeezed all
                      // three together and made them overlap. minWidth
                      // only (no maxWidth) keeps it from ever being
                      // squeezed below what 3 icons need, while still
                      // never forcing it wider than its content on a
                      // large screen.
                      // Client review — as narrow as the three 26px icons allow, centred.
                      // Client review — 3-dot, Payment History, Scheme in that order, evenly spaced, centred.
                      ? { padding: '10px 6px', textAlign: 'center', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', width: ACTION_COL_W, minWidth: ACTION_COL_W }
                      : { padding: '10px 12px', textAlign: 'left', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>
                    {h === 'Building Details'
                      ? <SortHeaderButton label={h} dir={buildingSort} onClick={() => setBuildingSort((d) => nextSortDir(d))} />
                      : h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={tableCols} className="cust-empty-state">Loading customers...</td></tr>
              ) : pageRows.length === 0 && pendingCreates.length === 0 ? (
                <tr><td colSpan={tableCols} className="cust-empty-state">No customers found.</td></tr>
              ) : (<>
                {pendingCreates.map((r) => (
                  <tr key={`pending-${r.id}`} className="cust-divider-top" style={{ opacity: 0.65 }} title="Waiting for Admin approval — see My Requests">
                    {showCheckboxes && <td style={{ padding: '10px 12px' }} />}
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                      <span style={{ display: 'inline-flex', padding: '2px 10px', borderRadius: 20, fontSize: 10.5, fontWeight: 600, background: '#fef3c7', color: '#92400e' }}>Waiting for Admin approval</span>
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: 11.5, color: t.textPrimary, fontWeight: 600 }}>{pendingName(r)}</td>
                    <td colSpan={tableCols - (showCheckboxes ? 3 : 2)} style={{ padding: '10px 12px', fontSize: 11.5, color: t.textSecondary }}>
                      {[pendingMobile(r), r.new_values?.booking_date ? `Booking ${formatDate(String(r.new_values.booking_date))}` : '', `Sent ${formatDate(r.requested_at)}`].filter(Boolean).join(' · ')}
                    </td>
                  </tr>
                ))}
                {pageRows.map((c) => (
                  <tr key={c.id} className={`cust-divider-top master-table-row-hover${c.is_incomplete ? ' cust-row-incomplete' : ''}`}
                    title={c.is_incomplete ? 'Incomplete Customer — documents still missing (no portal login yet)' : undefined}>
                    {showCheckboxes && (
                    <td style={{ padding: '10px 0', width: CHECK_COL_W, minWidth: CHECK_COL_W, textAlign: 'center' }}>
                      <input type="checkbox" checked={selectedIds.has(c.id)} onChange={() => toggleSelect(c.id)} style={{ display: 'block', margin: '0 auto' }}
                        disabled={c.status !== 'active'} title={c.status !== 'active' ? "Inactive customers can't be assigned" : undefined} />
                    </td>
                    )}
                    <td style={{ padding: '10px 6px', width: ACTION_COL_W, minWidth: ACTION_COL_W, whiteSpace: 'nowrap', textAlign: 'center' }}>
                      <div className="flex items-center justify-center" style={{ gap: 8 }} ref={openMenuId === c.id ? menuRef : undefined}>
                        <div style={{ position: 'relative' }}>
                          <button
                            type="button"
                            onClick={(e) => {
                              if (openMenuId === c.id) { setOpenMenuId(null); setMenuPos(null); return; }
                              const r = cssRect(e.currentTarget)!;
                              setMenuPos(computeCustomerMenuPos(r));
                              setOpenMenuId(c.id);
                            }}
                            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: t.textSecondary, padding: 0, width: 26, height: 26, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <MdMoreVert size={18} />
                          </button>
                          {openMenuId === c.id && menuPos && (
                            <RowActionMenu
                              t={t} pos={menuPos}
                              onView={() => { setOpenMenuId(null); navigate(`${paths.customerDetails}/view/${c.id}`); }}
                              onEdit={canEditCustomer ? () => { setOpenMenuId(null); navigate(`${paths.customerDetails}/edit/${c.id}`); } : undefined}
                              onCancelBooking={c.cancellation_pending || !canCancelBooking ? undefined : () => { setOpenMenuId(null); handleCancelBooking(c); }}
                              onDownloadHistory={() => { setOpenMenuId(null); handleDownloadPaymentHistoryPdf(c); }}
                              onDownloadSchedule={() => { setOpenMenuId(null); handleDownloadSchedulePdf(c); }}
                              onReview={pendingByCustomer.has(c.id) ? () => { setOpenMenuId(null); openReview(pendingByCustomer.get(c.id)![0]); } : undefined}
                            />
                          )}
                        </div>
                        <button type="button" title="Show Payment History" className="master-icon-btn" style={{ width: 26, height: 26, minWidth: 26, padding: 0 }} onClick={() => openPaymentHistory(c)}>
                          <MdHistory size={15} />
                        </button>
                        <button type="button" title="Show Scheme" className="master-icon-btn" style={{ width: 26, height: 26, minWidth: 26, padding: 0 }} onClick={() => navigate(`${paths.customerDetails}/scheme/${c.id}`)}>
                          <MdCalendarMonth size={15} />
                        </button>
                      </div>
                    </td>
                    {/* V_26.0 — long names wrap inside a fixed band instead of
                        stretching the table; the badge drops below the name. */}
                    <td className="cust-name-cell" style={{ padding: '10px 12px', fontSize: 12, fontWeight: 600, color: isDark ? '#ffffff' : '#000000', whiteSpace: 'normal', maxWidth: 240 }}>
                      <div className="flex items-center gap-2">
                        {c.customer_photo_url ? (
                          <img src={resolveThumbUrl(c.customer_photo_url)} alt="" className="rounded-full flex-shrink-0" style={{ width: 30, height: 30, objectFit: 'cover' }} />
                        ) : (
                          <div className="flex items-center justify-center rounded-full flex-shrink-0 text-white font-bold" style={{ width: 30, height: 30, fontSize: 11, background: 'var(--grad-purple)' }}>
                            {(c.customer_name || '—').slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <span style={{ overflowWrap: 'anywhere', lineHeight: 1.35 }}>
                          {c.customer_name}
                          {/* V_31.0 — saved before every document was in. */}
                          <JointOwnerBadge name={c.joint_owner_name} />
                          {/* Client review — a red "i" badge instead of the word Incomplete; hover lists what is missing. */}
                          {c.is_incomplete && <IncompleteInfo missing={c.missing_items} since={c.incomplete_since} />}
                          {/* Client review — Customer ID sits under the name (its own column is gone). */}
                          {c.customer_code && (
                            <span style={{ display: 'block', marginTop: 3 }}>
                              <CustomerCodeBadge code={c.customer_code} onClick={() => navigate(`${paths.customerDetails}/view/${c.id}`)} />
                            </span>
                          )}
                          {(pendingByCustomer.get(c.id) ?? []).map((r) => (
                            <span key={r.id} className="ml-1.5" style={{ verticalAlign: 'middle' }}><RequestTag action={r.action} onClick={() => openReview(r)} /></span>
                          ))}
                          {c.cancellation_pending && !paths.isAdmin && (
                            <span title="Cancel Booking request is waiting for admin approval"
                              className="inline-flex items-center rounded-full px-2 ml-1.5"
                              style={{ background: '#b45309', color: '#fff', fontSize: 9.5, fontWeight: 700, lineHeight: '16px', verticalAlign: 'middle' }}>
                              Cancellation Pending
                            </span>
                          )}
                        </span>
                      </div>
                    </td>
                    {showSplitAssign ? [c.assigned_head, c.assigned_sub].map((a, idx) => (
                      <td key={idx} style={{ padding: '10px 12px', fontSize: 12, color: isDark ? '#ffffff' : '#000000', whiteSpace: 'normal', minWidth: 96, maxWidth: 180 }}>
                        <div style={{ fontWeight: 600, overflowWrap: 'anywhere', lineHeight: 1.35 }}>{a?.name || '—'}</div>
                        {/* Client review — the Employee ID as a badge, like the Customer ID. */}
                        {a?.code && <div className="flex items-center" style={{ marginTop: 2 }}><CustomerCodeBadge code={a.code} title="Employee ID" />{idx === 0 && <span title="Assigned by Admin" style={{ marginLeft: 6, padding: '0 6px', borderRadius: 999, fontSize: 9.5, fontWeight: 800, lineHeight: 1.6, color: isDark ? '#bfdbfe' : '#1d4ed8', background: isDark ? 'rgba(59,130,246,0.25)' : '#dbeafe', whiteSpace: 'nowrap' }}>by Admin</span>}</div>}
                        {/* V_26.0 — who made the assignment, at a glance. */}
                        {!a?.code && idx === 0 && a && <div style={{ marginTop: 1 }}><span title="Assigned by Admin" style={{ marginLeft: 6, padding: '0 6px', borderRadius: 999, fontSize: 9.5, fontWeight: 800, lineHeight: 1.6, color: isDark ? '#bfdbfe' : '#1d4ed8', background: isDark ? 'rgba(59,130,246,0.25)' : '#dbeafe', whiteSpace: 'nowrap' }}>by Admin</span></div>}
                      </td>
                    )) : (
                    <td style={{ padding: '10px 12px' }}>
                      <div className="flex items-center gap-2">
                        {c.assigned_employee_photo_url ? (
                          <img src={resolveThumbUrl(c.assigned_employee_photo_url)} alt="" className="rounded-full flex-shrink-0" style={{ width: 28, height: 28, objectFit: 'cover' }} />
                        ) : c.assigned_employee_name ? (
                          <div className="flex items-center justify-center rounded-full flex-shrink-0 text-white text-xs font-bold" style={{ width: 28, height: 28, background: 'var(--grad-sky)' }}>
                            {c.assigned_employee_name.slice(0, 1).toUpperCase()}
                          </div>
                        ) : null}
                        <span style={{ fontSize: 12, color: isDark ? '#ffffff' : '#000000', whiteSpace: 'normal', overflowWrap: 'anywhere', maxWidth: 160, lineHeight: 1.35 }}>{c.assigned_employee_name || '—'}</span>
                      </div>
                    </td>
                    )}
                    <td style={{ padding: '10px 12px', fontSize: 11, color: isDark ? '#ffffff' : '#000000' }}>
                      <div className="flex items-center gap-1.5"><MdPhone size={13} /> {c.mobile_number}</div>
                      <div className="flex items-center gap-1.5 mt-0.5" title={c.email || undefined}><MdEmail size={13} className="flex-shrink-0" /> <span className="master-cell-truncate" style={{ ['--master-cell-truncate-width' as string]: '128px' }}>{c.email}</span></div>
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: 11, color: isDark ? '#ffffff' : '#000000' }}>
                      <div style={{ fontWeight: 700 }}>{c.company_name || '—'}</div>
                      <div>{c.project_name || '—'}</div>
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: 11, color: isDark ? '#ffffff' : '#000000', minWidth: 110 }}>
                      {/* Client review — "Daisy - B/401", like the payment pages. */}
                      <div style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{unitLabel(c)}</div>
                      {c.location && <div style={{ opacity: 0.75 }}>{c.location}</div>}
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: 11.5, color: isDark ? '#ffffff' : '#000000', whiteSpace: 'nowrap' }}>
                      {/* V_31.0 — "1 BHK / 24.4 Sq Mt" always on one line. */}
                      <div style={{ whiteSpace: 'nowrap' }}>
                        {c.unit_type === 'shop'
                          ? `Shop${c.shop_area != null ? ` / ${c.shop_area} Sq Mt` : ''}`
                          : `${c.flat_type || '—'}${c.area_sqft != null ? ` / ${c.area_sqft} Sq Mt` : ''}`}
                      </div>
                      {/* V_31.0 — the booking's Total Flat Cost, in blue. */}
                      {c.flat_total != null && c.flat_total > 0 && (
                        <div style={{ marginTop: 3 }}>
                          <span title="Total Flat Cost" className="inline-flex items-center rounded-md"
                            style={{ whiteSpace: 'nowrap', padding: '1px 7px', fontWeight: 800, fontSize: 11.5, background: isDark ? 'rgba(59,130,246,0.25)' : '#dbeafe', color: isDark ? '#bfdbfe' : '#1d4ed8', border: `1px solid ${isDark ? 'rgba(147,197,253,0.4)' : '#93c5fd'}` }}>
                            Total ₹ {c.flat_total.toLocaleString('en-IN')}
                          </span>
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: 11.5, color: isDark ? '#ffffff' : '#000000', whiteSpace: 'nowrap' }}>{formatDate(c.booking_date)}</td>
                    <td style={{ padding: '10px 12px', fontSize: 12, fontWeight: 600, color: isDark ? '#ffffff' : '#000000', whiteSpace: 'nowrap' }}>
                      {c.monthly_emi != null ? `₹ ${c.monthly_emi.toLocaleString('en-IN')}` : '—'}
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: 11.5, color: isDark ? '#ffffff' : '#000000', whiteSpace: 'nowrap' }}>
                      {/* V_26.0 — the EMI falls on the same day each month: "5th of every month". */}
                      {c.monthly_installment_date ? (
                        <PaymentDayBadge ymd={c.monthly_installment_date} day={c.installment_day} isDark={isDark} />
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </>)}
            </tbody>
          </table>
        </div>
        )}

        <PaginationFooter t={t} limit={limit} setLimit={setLimit} setPage={setPage} safePage={safePage} totalPages={totalPages} from={from} to={to} total={total} pageBtns={pageBtns} />
      </div>

      {reviewRow && (
        <RequestReviewModal t={t} isDark={isDark} row={reviewRow} onClose={() => setReviewRow(null)}
          onDecided={() => { pending.reload(); fetchCustomers(); }}
          onUpdated={(u) => pending.setRows((rs) => rs.map((r) => (r.id === u.id ? u : r)))} />
      )}
      {cancelTarget && (
        <CancelBookingModal t={t} customer={cancelTarget} isAdmin={paths.isAdmin}
          onClose={() => setCancelTarget(null)}
          onDone={() => { setCancelTarget(null); fetchCustomers(); }} />
      )}

      {/* ── Payment History modal ────────────────────────────────────── */}
      {infoModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.45)' }}
        >
          <div style={{ width: '100%', maxWidth: 1000, maxHeight: '88vh', overflowY: 'auto', borderRadius: 16 }} onClick={(e) => e.stopPropagation()}>
            {/* V_25.0 — the shared Payment History layout (customer left,
                property right), same as every other page. */}
            <HistoryCard t={t} title={`Payments History - Total Transaction (${(infoModal.payments || []).length})`}
              onClose={() => setInfoModal(null)} loading={infoModal.loading}
              // V_29.0 (C5) — the same Payment History PDF as the row menu's Download.
              actions={!infoModal.loading && (
                <button type="button" onClick={() => handleDownloadPaymentHistoryPdf(infoModal.customer)}
                  className="inline-flex items-center gap-1.5"
                  style={{ background: 'rgba(255,255,255,0.18)', color: '#fff', border: '1px solid rgba(255,255,255,0.35)', borderRadius: 9, padding: '5px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                  <MdDownload size={15} /> Download History
                </button>
              )}
              customer={customerInfoItems({
                name: infoModal.customer.customer_name, code: infoModal.customer.customer_code,
                mobile: infoModal.customer.mobile_number, email: infoModal.customer.email, address: infoModal.customer.address,
                joint: (infoModal.customer as { joint_owner?: { name: string } | null; joint_owner_name?: string | null }).joint_owner?.name
                  ?? (infoModal.customer as { joint_owner_name?: string | null }).joint_owner_name ?? null,
              })}
              property={(() => {
                const c = infoModal.customer;
                // V_26.0 — Paid / Pending count approved payments only.
                const all = infoModal.payments ?? [];
                const paid = all.filter((p) => p.is_approved).reduce((s, p) => s + p.amount, 0);
                const awaiting = all.reduce((s, p) => s + p.amount, 0) - paid;
                const cost = infoModal.totalFlatCost;
                return propertyInfoItems({
                  project: c.project_name, location: c.location, building: c.building_name, wing: c.unit_type === 'shop' ? null : c.wing_name,
                  unitType: c.unit_type === 'shop' ? 'shop' : 'flat', unitNo: c.unit_type === 'shop' ? c.shop_no : c.flat_no,
                  flatAmount: cost, paid, pending: cost != null ? Math.max(0, cost - paid) : null, awaiting,
                });
              })()}>
              <HistorySection t={t} title="Payment Details"
                total={(infoModal.payments || []).length ? { label: 'Grand Total:', value: `₹ ${infoModal.payments!.reduce((s, p) => s + p.amount, 0).toLocaleString('en-IN')}` } : undefined}>
                {(infoModal.payments || []).length === 0 ? (
                  <p style={{ color: t.textSecondary, fontSize: 12 }}>No payment history found.</p>
                ) : (
                        <PaymentHistoryTable t={t} isDark={isDark}
                          // V_30.0 — Oldest first, latest last, by Received
                          // Date (paid_on), matching the backend's own
                          // findAllForCustomer order.
                          rows={[...infoModal.payments!].sort((x, y) => new Date(x.paid_on).getTime() - new Date(y.paid_on).getTime()).map(toPaymentHistoryRow)}
                          renderActions={(row) => (
                                    <div className="flex items-center gap-1.5">
                                      {/* No receipt until an admin approves the payment. */}
                                      <button type="button" title={hasReceipt(row) ? 'Download Receipt' : `Download Receipt (${noReceiptReason(row)})`}
                                        disabled={!hasReceipt(row)} onClick={() => handleDownloadReceiptForTransaction(String(row.id))}
                                        className="flex items-center justify-center rounded-lg"
                                        style={{ width: 26, height: 26, background: isDark ? 'rgba(22,163,74,0.15)' : '#dcfce7', border: 'none', color: '#16a34a', cursor: hasReceipt(row) ? 'pointer' : 'not-allowed', opacity: hasReceipt(row) ? 1 : 0.4 }}>
                                        <MdDownload size={13} />
                                      </button>
                                      <button type="button" title={hasReceipt(row) ? 'View Receipt' : `View Receipt (${noReceiptReason(row)})`}
                                        disabled={!hasReceipt(row)} onClick={() => openReceipt(String(row.id))}
                                        className="flex items-center justify-center rounded-lg"
                                        style={{ width: 26, height: 26, background: isDark ? 'rgba(0, 0, 255,0.18)' : '#e0f2ff', border: 'none', color: 'var(--brand-ink)', cursor: hasReceipt(row) ? 'pointer' : 'not-allowed', opacity: hasReceipt(row) ? 1 : 0.4 }}>
                                        <MdVisibility size={13} />
                                      </button>
                                      {isAdmin && (
                                        <button type="button" title="Delete Payment" onClick={() => handleDeletePayment(infoModal.payments!.find((x) => x.id === String(row.id))!, infoModal.customer)}
                                          className="flex items-center justify-center rounded-lg"
                                          style={{ width: 26, height: 26, background: isDark ? 'rgba(220,38,38,0.12)' : '#fef2f2', border: 'none', color: '#dc2626', cursor: 'pointer' }}>
                                          <MdDelete size={13} />
                                        </button>
                                      )}
                                    </div>
                          )} />
                )}
              </HistorySection>
            </HistoryCard>
          </div>
        </div>
      )}

      {/* ── View Receipt modal — layered above the Payment History modal.
          `receipt-print-area` + the inline @media print rule below make
          only this card's content visible when printed, matching how the
          rest of this app keeps one-off styling inline rather than in a
          new CSS file. ──────────────────────────────────────────────── */}
      {/* A loaded, approved receipt uses the shared receipt-book design —
          the same one Payment Received and the customer portal show, and
          the same one the PDF download produces. */}
      {receiptModal?.data && !receiptModal.loading && !receiptModal.pendingApproval && (
        <PaymentReceiptViewModal data={receiptModal.data} onClose={() => setReceiptModal(null)} onDownload={handleDownloadReceiptPdf} />
      )}
      {receiptModal && (receiptModal.loading || receiptModal.pendingApproval || !receiptModal.data) && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.55)' }}>
          <style>{`
            @media print {
              body * { visibility: hidden; }
              .receipt-print-area, .receipt-print-area * { visibility: visible; }
              .receipt-print-area { position: absolute; top: 0; left: 0; width: 100%; }
              .receipt-no-print { display: none !important; }
            }
          `}</style>
          <div className="rounded-2xl w-full receipt-print-area" style={{ maxWidth: 480, background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, maxHeight: '88vh', overflowY: 'auto' }}
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 receipt-no-print cust-divider-bottom">
              <div className="cust-modal-title">Payment Receipt</div>
              <button type="button" onClick={() => setReceiptModal(null)} className="cust-modal-close">
                <MdClose size={20} />
              </button>
            </div>
            <div className="p-5">
              {receiptModal.pendingApproval ? (
                <div className="rounded-xl p-4 text-center" style={{ background: isDark ? 'rgba(217,119,6,0.1)' : '#fffbeb', border: `1px solid ${isDark ? 'rgba(217,119,6,0.25)' : '#fde68a'}` }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: '#d97706', marginBottom: 3 }}>Pending Approval</div>
                  <div style={{ fontSize: 11, color: t.textSecondary }}>This receipt will be available to view, print, or download once an admin approves the payment.</div>
                </div>
              ) : receiptModal.loading || !receiptModal.data ? (
                <p style={{ color: t.textSecondary, fontSize: 12 }}>{receiptModal.loading ? 'Loading receipt...' : 'Receipt not found.'}</p>
              ) : null}
            </div>
            <div className="flex items-center justify-end gap-3 p-5 receipt-no-print cust-divider-top">
              <button type="button" onClick={() => setReceiptModal(null)}
                className="px-5 py-2.5 rounded-xl text-sm font-semibold cust-btn-secondary">
                Close
              </button>
              <button type="button" onClick={handleDownloadReceiptPdf} disabled={!receiptModal.data}
                className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-sm font-semibold"
                style={{ background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, color: t.textPrimary, cursor: receiptModal.data ? 'pointer' : 'not-allowed' }}>
                <MdDownload size={16} /> Download PDF
              </button>
              <button type="button" onClick={() => window.print()} disabled={!receiptModal.data}
                className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-sm font-semibold text-white cust-btn-primary">
                <MdPrint size={16} /> Print
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CustomerDetailsListPage;
