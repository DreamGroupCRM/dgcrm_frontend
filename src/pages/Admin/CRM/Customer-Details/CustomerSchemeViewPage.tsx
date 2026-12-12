// ==========================================
// DREAM GROUP CRM - CUSTOMER SCHEME VIEW PAGE
// ==========================================
// Reachable from the Customer Details list's "Show Scheme" (MdCalendarMonth)
// button. Unlike CustomizeSchemePage (a what-if calculator with no real
// customer behind it), this fetches ONE real customer's own saved Payment
// Details from the backend (GET /customers/:id/scheme — see backend
// customer.controller.ts's getCustomerScheme / scheduleGenerator.ts) and
// renders the EMI Scheme summary + EMI Schedule that were actually derived
// from what was entered on that customer's Create/Edit form, alongside the
// customer's own info at the top. Nothing here is editable — it's a report.
import React, { useEffect, useState } from 'react';
import { combineEmiBooster, combineAligned, mergeGridRows } from '../../../../utils/scheduleCombine';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from '@/utils/toast';
import {
  MdArrowBack, MdCalculate, MdListAlt, MdPerson, MdApartment, MdPhone,
  MdEmail, MdChat, MdLocationOn, MdBadge, MdExpandMore, MdExpandLess,
  MdTrendingUp, MdAccountBalanceWallet, MdHourglassEmpty, MdWarningAmber,
} from 'react-icons/md';
// V_26.0 — the portal's own summary tiles and totals (scoped .cp- styles).
import { Stat, STAT_GRADIENTS, StatusChip, AwaitingNote, totalsFromDueGrid } from '../../../Customer/CustomerPortalUi';
import '../../../Customer/CustomerPortal.css';
import './CustomerDetails.css';

import { AppTheme } from '../../../../styles/theme';
import { resolveFileUrl, resolveThumbUrl, toLocalYmd } from '../../../../utils';
import { useAppearanceTokens } from '../../../../styles/appearanceTokens';
import { fetchCustomerScheme } from '../../../../services/customerDetailsService';
import { fetchCustomerDueGrid, DueGridRow, CustomerDueGrid } from '../../../../services/paymentService';
import { CustomerSchemeData, CustomerSchemeSummaryRow, CustomerScheduleRow } from '../../../../types/index';
import { useRoleBasePath } from '../../../../hooks/useRoleBasePath';
import SchemeVersionsPanel from './SchemeVersionsPanel';

type Theme = AppTheme;

const FOOTER_HEIGHT = 76;

const formatINR = (n: number): string => `₹ ${Math.max(0, Math.round(n || 0)).toLocaleString('en-IN')}`;

// Schedule rows come from the backend already as 'yyyy-mm-dd' strings; the
// customer info block's booking_date is a raw TypeORM Date column instead,
// which serializes as a full ISO timestamp ('2026-08-10T00:00:00.000Z') —
// slicing to the first 10 chars normalizes both to the same 'yyyy-mm-dd'
// shape before splitting, so neither format renders garbled.
const formatDMY = (iso: string | null): string => {
  if (!iso) return '—';
  const [y, m, d] = toLocalYmd(iso).split('-');
  return y && m && d ? `${d}/${m}/${y}` : '—';
};

const fullName = (c: CustomerSchemeData['customer']): string =>
  [c.name, c.middle_name, c.last_name].filter(Boolean).join(' ') || c.customer_code;

// ── module-scope sub-components — same "outside the page function" rule
//    established throughout this app, so nothing here remounts on re-render. ──
const SectionCard: React.FC<{ t: Theme; isDark: boolean; children: React.ReactNode; className?: string }> = ({ t, isDark, children, className }) => (
  <div className={`rounded-2xl mb-5 overflow-hidden ${className || ''}`} style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, boxShadow: isDark ? 'none' : '0 1px 3px rgba(0,0,0,0.05)' }}>
    {children}
  </div>
);

// Accordion header — EMI Scheme and EMI Schedule both collapse/expand on
// click, chevron flips to show current state; the whole colored bar is the
// click target, not just the chevron, so it's an obvious, generous hit area.
const ResultPanelHeader: React.FC<{ icon: React.ReactNode; title: string; gradient: string; subtitle: string; expanded: boolean; onToggle: () => void }> = ({ icon, title, gradient, subtitle, expanded, onToggle }) => (
  <button
    type="button" onClick={onToggle}
    className="flex flex-wrap items-center justify-between gap-2 px-5 sm:px-6 py-4 w-full text-left"
    style={{ background: gradient, border: 'none', cursor: 'pointer' }}
  >
    <div className="flex items-center gap-2.5">
      <span className="flex items-center justify-center rounded-lg flex-shrink-0" style={{ width: 32, height: 32, background: 'rgba(255,255,255,0.2)' }}>
        {icon}
      </span>
      <h2 style={{ fontSize: 14.5, fontWeight: 800, color: '#fff', margin: 0 }}>{title}</h2>
    </div>
    <div className="flex items-center gap-3">
      <div style={{ fontSize: 12, fontWeight: 700, color: 'rgba(255,255,255,0.95)' }}>{subtitle}</div>
      {expanded ? <MdExpandLess size={20} color="#fff" /> : <MdExpandMore size={20} color="#fff" />}
    </div>
  </button>
);

const InfoField: React.FC<{ t: Theme; icon: React.ReactNode; label: string; value: React.ReactNode }> = ({ t, icon, label, value }) => (
  <div className="flex items-start gap-2.5">
    <span className="flex items-center justify-center rounded-lg flex-shrink-0" style={{ width: 30, height: 30, background: 'rgba(255,255,255,0.15)', color: '#fff', marginTop: 1 }}>
      {icon}
    </span>
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.75)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.3 }}>{label}</div>
      <div style={{ fontSize: 12, color: '#fff', fontWeight: 600, wordBreak: 'break-word' }}>{value || '—'}</div>
    </div>
  </div>
);

const SummaryTable: React.FC<{ t: Theme; accent: string; heading: string; rows: CustomerSchemeSummaryRow[]; total: number; totalLabel: string }> = ({ t, accent, heading, rows, total, totalLabel }) => (
  <div className="mb-5">
    <div style={{ fontSize: 12.5, fontWeight: 700, color: t.textPrimary, marginBottom: 8 }}>{heading}</div>
    <div style={{ overflowX: 'auto', border: `1px solid ${t.surfaceBorder}`, borderRadius: 10 }}>
      <table className="csv-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr className="master-table-header-gradient" style={{ background: t.insetBg }}>
            <th style={{ textAlign: 'left', padding: '8px 12px', fontSize: 10.5, fontWeight: 700, color: t.textSecondary, borderBottom: `1px solid ${t.surfaceBorder}`, width: 40 }}>#</th>
            <th style={{ textAlign: 'left', padding: '8px 12px', fontSize: 10.5, fontWeight: 700, color: t.textSecondary, borderBottom: `1px solid ${t.surfaceBorder}` }}>Payment Details</th>
            <th style={{ textAlign: 'right', padding: '8px 12px', fontSize: 10.5, fontWeight: 700, color: t.textSecondary, borderBottom: `1px solid ${t.surfaceBorder}` }}>Amount (Rs.)</th>
          </tr>
        </thead>
        <tbody>
          {/* V_31.0 — a ₹0 line (e.g. no Remaining Booking) is not shown. */}
          {rows.filter((r) => r.amount !== 0).map((r, i) => (
            <tr key={i} style={{ borderTop: i === 0 ? 'none' : `1px solid ${t.divider}` }}>
              <td style={{ padding: '8px 12px', fontSize: 11.5, color: t.textSecondary }}>{i + 1}</td>
              <td style={{ padding: '8px 12px', fontSize: 12, color: t.textPrimary }}>{r.label}</td>
              <td style={{ padding: '8px 12px', fontSize: 12, color: t.textPrimary, textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>{formatINR(r.amount)}</td>
            </tr>
          ))}
          <tr style={{ borderTop: `1px solid ${t.surfaceBorder}`, background: t.insetBg }}>
            <td colSpan={2} style={{ padding: '9px 12px', fontSize: 12, fontWeight: 700, color: t.textPrimary }}>{totalLabel}</td>
            <td style={{ padding: '9px 12px', fontSize: 12, fontWeight: 800, color: accent, textAlign: 'right', whiteSpace: 'nowrap' }}>{formatINR(total)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
);

// gridRows, when supplied, is the exact same-length, same-order slice of
// getCustomerDueGrid's rows for this phase (see the merge in the page body
// below) — used purely to overlay "settled via Extra Pay" struck-through
// styling on top of the plain schedule row; the row's own date/label/amount
// (from generateCustomerSchedule) always stay the source of truth for what
// renders, matching by array position rather than a second network shape.
// Client review — where a scheme change starts applying, a line in the
// schedule says so ("Scheme changed here …"), keyed by the row index it
// goes above.
export type SchemeChangeMark = { text: string };
const monthYear = (ymd: string) => { const [y, m] = ymd.split('-').map(Number); return new Date(y, (m || 1) - 1, 1).toLocaleString('en-IN', { month: 'long', year: 'numeric' }); };
export function schemeChangeText(v: { version_no: number; effective_from: string; created_by_name?: string | null; created_at: string }): string {
  const on = new Date(v.created_at);
  const when = Number.isNaN(on.getTime()) ? '' : ` on ${on.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
  // Client's wording; no version number (the amounts already say what changed).
  return `At This Point Scheme has been changed after this month — from ${monthYear(v.effective_from)} the new amounts apply${v.created_by_name ? ` · changed by ${v.created_by_name}` : ''}${when}`;
}

const ScheduleTable: React.FC<{ t: Theme; accent: string; section: 'A' | 'B'; rows: CustomerScheduleRow[]; total: number; totalLabel: string; gridRows?: DueGridRow[]; marks?: Map<number, SchemeChangeMark[]> }> = ({ t, accent, section, rows, total, totalLabel, gridRows, marks }) => (
  <div className="mb-5">
    <div style={{ overflowX: 'auto', border: `1px solid ${t.surfaceBorder}`, borderRadius: 10 }}>
      <table className="csv-table csv-sched" style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr className="master-table-header-gradient" style={{ background: t.insetBg }}>
            <th style={{ textAlign: 'left', padding: '8px 12px', fontSize: 10.5, fontWeight: 700, color: t.textSecondary, borderBottom: `1px solid ${t.surfaceBorder}`, width: 56 }}>Sr No</th>
            <th style={{ textAlign: 'left', padding: '8px 12px', fontSize: 10.5, fontWeight: 700, color: t.textSecondary, borderBottom: `1px solid ${t.surfaceBorder}`, width: 110 }}>Inst Date</th>
            <th style={{ textAlign: 'left', padding: '8px 12px', fontSize: 10.5, fontWeight: 700, color: t.textSecondary, borderBottom: `1px solid ${t.surfaceBorder}` }}>({section}) Mode Of Payment</th>
            <th style={{ textAlign: 'right', padding: '8px 12px', fontSize: 10.5, fontWeight: 700, color: t.textSecondary, borderBottom: `1px solid ${t.surfaceBorder}` }}>Amount</th>
            {gridRows && <th className="csv-status-col" style={{ textAlign: 'left', padding: '8px 12px', fontSize: 10.5, fontWeight: 700, color: t.textSecondary, borderBottom: `1px solid ${t.surfaceBorder}`, width: 110 }}>Status</th>}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={gridRows ? 5 : 4} style={{ padding: 20, textAlign: 'center', fontSize: 11.5, color: t.textSecondary }}>No installments in this phase.</td></tr>
          ) : rows.map((r, i) => {
            // V_31.0 — ₹0 rows are not shown (index i still lines up with gridRows).
            if (r.amount === 0) return null;
            const settled = !!gridRows?.[i]?.settled_via_extra_pay;
            const dueAmount = gridRows?.[i]?.due_amount;
            const partiallyCredited = !settled && typeof dueAmount === 'number' && dueAmount > 0 && dueAmount < r.amount;
            return (
              <React.Fragment key={r.sr}>
              {(marks?.get(i) ?? []).map((m, k) => (
                <tr key={`m${k}`}>
                  <td colSpan={gridRows ? 5 : 4} style={{ padding: '7px 12px', fontSize: 11.5, fontWeight: 700, color: '#92400e', background: '#fef3c7', borderTop: '2px dashed #f59e0b' }}>
                    ⚑ {m.text}
                  </td>
                </tr>
              ))}
              <tr style={{ borderTop: `1px solid ${t.divider}` }}>
                <td style={{ padding: '7px 12px', fontSize: 11.5, color: t.textSecondary, textDecoration: settled ? 'line-through' : 'none' }}>{r.sr}</td>
                <td style={{ padding: '7px 12px', fontSize: 11.5, color: t.textPrimary, whiteSpace: 'nowrap', textDecoration: settled ? 'line-through' : 'none' }}>{formatDMY(r.date)}</td>
                <td style={{ padding: '7px 12px', fontSize: 11.5, color: t.textPrimary, textDecoration: settled ? 'line-through' : 'none' }}>
                  {r.label}
                  {settled && (
                    <span className="inline-flex items-center" style={{ marginLeft: 8, padding: '1.5px 7px', borderRadius: 999, fontSize: 9.5, fontWeight: 700, background: '#e0e7ff', color: '#4338ca', textDecoration: 'none' }}>
                      Settled via Extra Pay
                    </span>
                  )}
                </td>
                <td style={{ padding: '7px 12px', fontSize: 11.5, textAlign: 'right', fontWeight: 600 }}>
                  <span style={{ color: settled ? t.textSecondary : t.textPrimary, textDecoration: settled ? 'line-through' : 'none', whiteSpace: 'nowrap' }}>{formatINR(r.amount)}</span>
                  {/* On a phone the status sits under the amount (no Status column). */}
                  {gridRows && <div className="csv-status-inline" style={{ marginTop: 3 }}><StatusChip row={gridRows[i]} /></div>}
                  {partiallyCredited && (() => {
                    // V_25.0 — say where the already-paid part came from:
                    // an earlier over-payment carried forward, or a part payment.
                    const carried = gridRows?.[i]?.carried_forward ?? 0;
                    const partPaid = gridRows?.[i]?.part_paid ?? 0;
                    return (
                      <div style={{ fontSize: 10, color: '#16a34a', fontWeight: 600, marginTop: 2 }}>
                        {carried > 0 && <div>{formatINR(carried)} already paid (earlier payment)</div>}
                        {partPaid > 0 && <div>{formatINR(partPaid)} part-paid</div>}
                        <div style={{ color: '#b45309' }}>{formatINR(dueAmount as number)} pending</div>
                      </div>
                    );
                  })()}
                </td>
                {gridRows && <td className="csv-status-col" style={{ padding: '7px 12px' }}><StatusChip row={gridRows[i]} /></td>}
              </tr>
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
    <div style={{ fontSize: 12, fontWeight: 700, color: t.textPrimary, marginTop: 8 }}>
      {totalLabel} : <span style={{ color: accent }}>{formatINR(total)}</span>
    </div>
  </div>
);

// ─────────────────────────────────────────────────────────────────────────
/** from='cancelled': opened from Cancelled Booking, so Go Back returns there.
 *  embeddedId: shown inside a popup (Payment Due) — only the totals, EMI
 *  Scheme and EMI Schedule, exactly as on this page. */
const CustomerSchemeViewPage: React.FC<{ from?: 'cancelled'; embeddedId?: string }> = ({ from, embeddedId }) => {
  const params = useParams<{ id: string }>();
  const id = embeddedId ?? params.id;
  const embedded = embeddedId != null;
  const navigate = useNavigate();
  const { isDark, t, accent } = useAppearanceTokens();
  const paths = useRoleBasePath();

  const [data, setData] = useState<CustomerSchemeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // EMI Scheme/Schedule accordions — both start open so the report reads
  // exactly as before until the viewer chooses to collapse one.
  const [schemeExpanded, setSchemeExpanded] = useState(true);
  const [scheduleExpanded, setScheduleExpanded] = useState(true);
  // Extra Pay-settled overlay is a non-critical enhancement on top of the
  // plain schedule above — fetched separately, never blocks the page's own
  // loading/error state, and silently stays null (no strikethrough shown)
  // if it fails, rather than treating it as fatal.
  const [gridRows, setGridRows] = useState<DueGridRow[] | null>(null);
  const [grid, setGrid] = useState<CustomerDueGrid | null>(null);
  const [gridFailed, setGridFailed] = useState(false);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchCustomerScheme(id)
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.data) {
          setData(res.data);
        } else {
          setError(res.message || 'Failed to load customer scheme.');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError('Failed to load customer scheme.');
          toast.error('Failed to load customer scheme.');
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [id]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    fetchCustomerDueGrid(id)
      .then((g) => { if (!cancelled) { setGridRows(g.rows); setGrid(g); } })
      .catch(() => { if (!cancelled) { setGridRows(null); setGridFailed(true); } });
    return () => { cancelled = true; };
  }, [id]);

  const goBack = () => navigate(from === 'cancelled' ? paths.cancelledBooking : paths.customerDetails);

  if (loading) {
    return (
      <div className="flex items-center justify-center" style={{ minHeight: '50vh', fontFamily: t.fontFamily, color: t.textSecondary, fontSize: 12.5 }}>
        Loading customer scheme...
      </div>
    );
  }

  if ((error || !data) && embedded) {
    return <div style={{ fontFamily: t.fontFamily, color: '#dc2626', fontSize: 12.5, padding: 16, textAlign: 'center' }}>{error || 'Customer not found.'}</div>;
  }
  if (error || !data) {
    return (
      <div style={{ fontFamily: t.fontFamily, paddingBottom: FOOTER_HEIGHT + 16 }}>
        <div className="rounded-2xl p-6 text-center" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, color: t.textSecondary, fontSize: 12 }}>
          {error || 'Customer not found.'}
        </div>
        <div className="master-crud-footer flex items-center justify-center" style={{ background: t.surfaceBg, borderColor: t.surfaceBorder }}>
          <button type="button" onClick={goBack}
            className="flex items-center gap-1.5 px-6 py-2.5 rounded-xl text-sm font-semibold"
            style={{ background: t.surfaceBg, color: t.textPrimary, border: `1px solid ${t.surfaceBorder}`, cursor: 'pointer' }}>
            <MdArrowBack size={16} /> Go Back
          </button>
        </div>
      </div>
    );
  }

  const c = data.customer;
  const flatLine = [c.building_name, c.wing_name, c.flat_no ? `Flat ${c.flat_no}` : null].filter(Boolean).join(' · ');

  // Item 12: "your payment will be end as on" — the last dated row across
  // both schedule phases, i.e. whichever of scheduleB/scheduleA actually
  // has rows (scheduleB is the later phase when it exists at all).
  // Client review — every change after the original scheme (V2, V3 …).
  // Several changes taking effect on the same day count as one change (the
  // latest one is what applies).
  const latestPerStart = (vs: NonNullable<typeof data.versions>) => vs.filter((v) => !vs.some((o) => o.effective_from === v.effective_from && o.version_no > v.version_no));
  const schemeChanges = latestPerStart([...(data.versions ?? [])]).filter((v) => v.version_no > 1).sort((a, b) => a.version_no - b.version_no);
  // Each scheme's period: from its start (the original from the first
  // installment) up to the next change. "Due" is what the schedule in force
  // asks in that period; "Paid" is what the due grid shows paid against it.
  const allVersions = latestPerStart([...(data.versions ?? [])]).sort((a, b) => a.version_no - b.version_no);
  // The due grid's rows line up one-to-one with scheduleA then scheduleB.
  const allRows = [...data.scheduleA, ...data.scheduleB];
  // Client review — every scheme kept apart: what it asked for (amounts that
  // changed from the scheme before are marked) and, for the installments due
  // in its period, how many EMIs / Boosters were paid and how much.
  const PLAN_ITEMS: { key: string; label: string; every?: string }[] = [
    { key: 'installment_amount', label: 'EMI Before' },
    { key: 'annual_amount', label: 'Booster Before', every: 'annual_amount_every_months' },
    { key: 'possession_amount', label: 'Possession' },
    { key: 'installment_amount1', label: 'EMI After' },
    { key: 'annual_amount1', label: 'Booster After', every: 'annual_amount2_every_months' },
  ];
  const isBoosterRow = (label: string) => /Booster/.test(label);
  // Booking Amount / Remaining Booking Amount belong to the whole scheme (not
  // to a scheme change), so they are shown once, under the periods.
  const isBookingRow = (label: string) => label === 'Booking Amount' || label === 'Remaining Booking Amount';
  const bookingIdx = allRows.map((r, i) => (isBookingRow(r.label) && (r.amount || 0) > 0 ? i : -1)).filter((i) => i >= 0);
  const bookingLine = bookingIdx.map((i) => {
    const g = gridRows?.[i];
    const paidAmt = g ? Math.max(0, (g.amount || 0) - (g.due_amount || 0)) : null;
    return `${allRows[i].label} ${formatINR(allRows[i].amount)}${paidAmt == null ? '' : paidAmt >= allRows[i].amount ? ' (paid)' : paidAmt > 0 ? ` (${formatINR(paidAmt)} paid)` : ' (not paid yet)'}`;
  }).join(' · ');
  const isEmiRow = (label: string) => /EMI/.test(label) && !/^Booster/.test(label);
  const schemePeriods = allVersions.map((v, k) => {
    const from = k === 0 ? '0000-00-00' : v.effective_from;
    const to = allVersions[k + 1]?.effective_from ?? '9999-99-99';
    const inPeriod = (d: string | null | undefined) => !!d && d.slice(0, 10) >= from && d.slice(0, 10) < to;
    const idx = allRows.map((r, i) => (inPeriod(r.date) && (r.amount || 0) > 0 && !isBookingRow(r.label) ? i : -1)).filter((i) => i >= 0);
    const paidOf = (i: number) => { const g = gridRows?.[i]; return g ? Math.max(0, (g.amount || 0) - (g.due_amount || 0)) : 0; };
    const fullyPaid = (i: number) => { const g = gridRows?.[i]; return !!g && (g.status === 'paid' || (g.due_amount || 0) === 0); };
    const count = (pick: (label: string) => boolean) => {
      const rows = idx.filter((i) => pick(allRows[i].label));
      return { total: rows.length, paid: rows.filter(fullyPaid).length, part: rows.filter((i) => !fullyPaid(i) && paidOf(i) > 0).length };
    };
    const due = idx.reduce((sum, i) => sum + (allRows[i].amount || 0), 0);
    const paid = idx.reduce((sum, i) => sum + paidOf(i), 0);
    const prev = allVersions[k - 1]?.plan;
    const items = PLAN_ITEMS
      .map((it) => {
        const amount = Number(v.plan[it.key] ?? 0);
        const every = it.every ? Number(v.plan[it.every] ?? 0) : 0;
        const changed = !!prev && (Number(prev[it.key] ?? 0) !== amount || (!!it.every && Number(prev[it.every] ?? 0) !== every));
        return { label: it.label, amount, every, changed };
      })
      .filter((it) => it.amount > 0 || it.changed);
    const prevMonth = (ymd: string) => { const [y, m] = ymd.split('-').map(Number); const d = new Date(y, (m || 1) - 2, 1); return d.toLocaleString('en-IN', { month: 'long', year: 'numeric' }); };
    const next = allVersions[k + 1]?.effective_from;
    const label = k === 0
      ? `Original scheme${next ? ` (up to ${prevMonth(next)})` : ''}`
      : `${monthYear(v.effective_from)}${next ? ` – ${prevMonth(next)}` : ' onwards'}`;
    return { from, label, items, emis: count(isEmiRow), boosters: count(isBoosterRow), due, paid };
  });
  const countText = (c: { total: number; paid: number; part: number }) =>
    c.total === 0 ? '—' : `${c.paid} of ${c.total} paid${c.part ? ` · ${c.part} part-paid` : ''}`;

  const finalScheduleRow = data.scheduleB.length > 0
    ? data.scheduleB[data.scheduleB.length - 1]
    : data.scheduleA[data.scheduleA.length - 1];
  const paymentsCompleteBy = finalScheduleRow?.date ?? null;

  return (
    <div style={{ fontFamily: t.fontFamily, paddingBottom: embedded ? 0 : FOOTER_HEIGHT + 16 }}>
      {!embedded && <>

      {/* ── Page header ─────────────────────────────────────────────── */}
      <div className="flex items-center gap-3 mb-6">
        <div className="flex items-center justify-center rounded-xl flex-shrink-0" style={{ width: 44, height: 44, background: isDark ? 'rgba(99,102,241,0.15)' : '#eef2ff' }}>
          <MdCalculate size={22} style={{ color: '#4f46e5' }} />
        </div>
        <div>
          <h1 style={{ fontSize: 19.5, fontWeight: 800, color: t.textPrimary, margin: 0 }}>Customer Scheme</h1>
          <p style={{ fontSize: 11.5, color: t.textSecondary, margin: '2px 0 0' }}>EMI Scheme &amp; Schedule computed from this customer's saved Payment Details</p>
        </div>
      </div>

      {/* ── Customer Info — background matches EMI Scheme/Schedule's green
          (was its own blue) so all three sections read as one consistent
          report. "Payments Complete By" now lives here, right-aligned in
          the customer-name row, instead of its own standalone box below. ── */}
      <SectionCard t={t} isDark={isDark}>
        <div className="px-5 sm:px-6 py-5" style={{ background: 'var(--grad-green)' }}>
          <div className="flex items-center justify-between flex-wrap gap-3 mb-5">
            <div className="flex items-center gap-3.5">
              {c.customer_image ? (
                <img src={resolveThumbUrl(c.customer_image)} alt="" className="rounded-full flex-shrink-0" style={{ width: 56, height: 56, objectFit: 'cover', border: '2px solid rgba(255,255,255,0.5)' }} />
              ) : (
                <div className="flex items-center justify-center rounded-full flex-shrink-0" style={{ width: 56, height: 56, background: 'rgba(255,255,255,0.2)', color: '#fff', fontSize: 17.5, fontWeight: 800 }}>
                  {fullName(c).charAt(0).toUpperCase()}
                </div>
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 16, fontWeight: 800, color: '#fff' }}>{fullName(c)}</div>
                <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.85)', fontWeight: 600 }}>{c.customer_code}{flatLine ? ` · ${flatLine}` : ''}</div>
              </div>
            </div>
            {paymentsCompleteBy && (
              <div className="rounded-xl flex-shrink-0" style={{ background: 'rgba(255,255,255,0.16)', padding: '8px 16px', textAlign: 'right' }}>
                <div style={{ fontSize: 9.5, fontWeight: 700, color: 'rgba(255,255,255,0.85)', textTransform: 'uppercase', letterSpacing: 0.4 }}>Payments Complete By</div>
                <div style={{ fontSize: 14, fontWeight: 800, color: '#fff' }}>{formatDMY(paymentsCompleteBy)}</div>
              </div>
            )}
          </div>
          <div className="grid gap-x-5 gap-y-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))' }}>
            <InfoField t={t} icon={<MdPhone size={15} />} label="Mobile" value={c.mobile_number} />
            <InfoField t={t} icon={<MdChat size={15} />} label="WhatsApp" value={c.whatsapp_number} />
            <InfoField t={t} icon={<MdEmail size={15} />} label="Email" value={c.email} />
            <InfoField t={t} icon={<MdLocationOn size={15} />} label="Address" value={c.address} />
            <InfoField t={t} icon={<MdApartment size={15} />} label="Building / Wing" value={[c.building_name, c.wing_name].filter(Boolean).join(' / ')} />
            <InfoField t={t} icon={<MdBadge size={15} />} label="Flat" value={[c.flat_no, c.flat_type].filter(Boolean).join(' · ')} />
            <InfoField t={t} icon={<MdApartment size={15} />} label="Area (Sq Mt)" value={c.area_sqft} />
            <InfoField t={t} icon={<MdPerson size={15} />} label="Booking Date" value={formatDMY(c.booking_date)} />
          </div>
        </div>
      </SectionCard>

      </>}

      {/* V_26.0 — the same summary tiles the customer sees on their portal,
          from the same due grid and the same calculation (totalsFromDueGrid),
          so Admin, employee and customer always see identical figures. Due
          Now = what is past its date and still unpaid. */}
      {gridRows && (() => {
        const totals = totalsFromDueGrid(grid ?? { rows: gridRows }, c.flat_amount);
        const dueNow = gridRows.filter((r) => r.status === 'due').reduce((sum, r) => sum + r.due_amount, 0);
        // ₹0 rows (e.g. an unused Remaining Booking Amount) aren't instalments.
        const instalments = gridRows.filter((r) => r.amount > 0);
        const paidRows = instalments.filter((r) => r.status === 'paid').length;
        return (
          <div className="cp-stats" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginBottom: 16 }}>
            <Stat icon={<MdTrendingUp size={19} />} label="Total Flat Cost" value={formatINR(totals.totalCost)} gradient={STAT_GRADIENTS.total} />
            <Stat icon={<MdAccountBalanceWallet size={19} />} label="Payment Completed" value={formatINR(totals.paid)} gradient={STAT_GRADIENTS.paid} />
            <Stat icon={<MdHourglassEmpty size={19} />} label="Payment Pending" value={formatINR(totals.pending)} gradient={STAT_GRADIENTS.pending} />
            <Stat icon={<MdWarningAmber size={19} />} label={`Due Now · ${paidRows}/${instalments.length} paid`} value={formatINR(dueNow)} gradient="linear-gradient(135deg, #b45309, #d97706)" />
            <div style={{ gridColumn: '1 / -1' }}><AwaitingNote amount={totals.awaiting} staff /></div>
          </div>
        );
      })()}

      {!gridRows && gridFailed && (
        <div className="rounded-2xl mb-4 px-4 py-3" style={{ background: t.insetBg, border: `1px solid ${t.surfaceBorder}`, color: t.textSecondary, fontSize: 12 }}>
          {from === 'cancelled'
            ? 'This booking is cancelled, so paid / pending totals and instalment status are not shown here. See Cancelled Booking for payments and refunds.'
            : 'The paid / pending totals and instalment status could not be loaded. Please refresh the page.'}
        </div>
      )}

      {/* V_31.0 — every version of this customer's scheme. */}
      {/* Shown even before any change, so users can find it; Admin gets a
          Change Scheme button (opens Edit customer — a scheme change there
          saves a new version). */}
      {!embedded && (from !== 'cancelled' || (data.versions?.length ?? 0) > 0) && (
        <SchemeVersionsPanel t={t} isDark={isDark} versions={data.versions ?? []} compact
          onChangeScheme={paths.isAdmin && from !== 'cancelled' ? () => navigate(`${paths.customerDetails}/edit/${id}`) : undefined} />
      )}

      {/* ── EMI Scheme summary — accordion, background now matches EMI
          Schedule's green (was its own blue). ──────────────────────── */}
      <SectionCard t={t} isDark={isDark}>
        <ResultPanelHeader
          icon={<MdCalculate size={17} color="#fff" />} title="EMI Scheme"
          gradient="var(--grad-green)"
          subtitle={`Total Cost of Flat: ${formatINR(c.flat_amount)}`}
          expanded={schemeExpanded} onToggle={() => setSchemeExpanded((v) => !v)}
        />
        {schemeExpanded && (
          <div className="p-5 sm:p-6">
            <SummaryTable t={t} accent={accent} heading="A) Mode of Payment (Before Possession)" rows={data.summaryA} total={data.totalA} totalLabel="Total (A) (Before Possession)" />
            <SummaryTable t={t} accent={accent} heading="B) After Possession" rows={data.summaryB} total={data.totalB} totalLabel="Total (B) (After Possession)" />
            {schemeChanges.map((v) => (
              <div key={v.version_no} className="rounded-xl px-4 py-2.5 mb-3" style={{ background: '#fef3c7', border: '1px dashed #f59e0b', color: '#92400e', fontSize: 12, fontWeight: 700 }}>
                ⚑ {schemeChangeText(v)}
              </div>
            ))}
            {/* Client review — what each scheme asked for and how much has been
                paid in its period (installments due from its start date up
                to the next change). */}
            {schemePeriods.length > 1 && (
              <div className="mb-4" style={{ overflowX: 'auto', border: `1px solid ${t.surfaceBorder}`, borderRadius: 10 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr className="master-table-header-gradient" style={{ background: t.insetBg }}>
                      {['Scheme period', 'Scheme amounts', 'EMIs in this period', 'Boosters in this period', 'Installments due', 'Paid against this scheme', 'Still to pay'].map((h) => (
                        <th key={h} style={{ textAlign: ['Scheme period', 'Scheme amounts', 'EMIs in this period', 'Boosters in this period'].includes(h) ? 'left' : 'right', padding: '8px 12px', fontSize: 10.5, fontWeight: 700, color: t.textSecondary, whiteSpace: 'nowrap' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {schemePeriods.map((p) => (
                      <tr key={p.from} style={{ borderTop: `1px solid ${t.divider}` }}>
                        <td style={{ padding: '8px 12px', color: t.textPrimary, fontWeight: 600, verticalAlign: 'top' }}>{p.label}</td>
                        <td style={{ padding: '8px 12px', verticalAlign: 'top' }}>
                          <div className="flex flex-col gap-0.5">
                            {p.items.map((it) => (
                              <span key={it.label} style={{ whiteSpace: 'nowrap', fontWeight: it.changed ? 800 : 500, color: it.changed ? '#b45309' : t.textPrimary }}
                                title={it.changed ? 'Changed in this scheme' : undefined}>
                                {it.label} {formatINR(it.amount)}{it.every ? ` every ${it.every} EMIs` : ''}{it.changed ? ' ●' : ''}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td style={{ padding: '8px 12px', verticalAlign: 'top', whiteSpace: 'nowrap' }}>{gridRows ? countText(p.emis) : '…'}</td>
                        <td style={{ padding: '8px 12px', verticalAlign: 'top', whiteSpace: 'nowrap' }}>{gridRows ? countText(p.boosters) : '…'}</td>
                        <td style={{ padding: '8px 12px', textAlign: 'right' }}>{formatINR(p.due)}</td>
                        <td style={{ padding: '8px 12px', textAlign: 'right', color: '#15803d', fontWeight: 700 }}>{gridRows ? formatINR(p.paid) : '…'}</td>
                        <td style={{ padding: '8px 12px', textAlign: 'right', color: '#b45309', fontWeight: 700 }}>{gridRows ? formatINR(p.due - p.paid) : '…'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {bookingLine && (
                  <div style={{ padding: '8px 12px', borderTop: `1px solid ${t.divider}`, fontSize: 11.5, color: t.textSecondary }}>
                    Same for every scheme: {bookingLine}
                  </div>
                )}
              </div>
            )}
            <div className="flex items-center justify-between rounded-xl px-4 py-3" style={{ background: isDark ? 'rgba(67,56,202,0.12)' : '#eef2ff' }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: t.textPrimary }}>Total Cost of Flat (A + B)</span>
              <span style={{ fontSize: 13, fontWeight: 800, color: accent }}>{formatINR(data.grandTotal)}</span>
            </div>
          </div>
        )}
      </SectionCard>

      {/* ── EMI Schedule — full dated breakdown, also an accordion. ────── */}
      <SectionCard t={t} isDark={isDark}>
        <ResultPanelHeader
          icon={<MdListAlt size={17} color="#fff" />} title="EMI Schedule"
          gradient="var(--grad-green)"
          subtitle={`Schedule ${formatINR(c.flat_amount)}`}
          expanded={scheduleExpanded} onToggle={() => setScheduleExpanded((v) => !v)}
        />
        {scheduleExpanded && (
          <div className="p-5 sm:p-6">
            {/* V_31.0 — same-date EMI + Booster shown as one row (display only). */}
            {(() => {
              const combinedA = combineEmiBooster(data.scheduleA, { renumber: true });
              // Each scheme change goes above the first installment it applies to.
              const marksA = new Map<number, SchemeChangeMark[]>();
              const marksB = new Map<number, SchemeChangeMark[]>();
              const firstFrom = (rows: CustomerScheduleRow[], from: string) => rows.findIndex((r) => r.amount !== 0 && !!r.date && r.date.slice(0, 10) >= from);
              for (const v of schemeChanges) {
                const add = (m: Map<number, SchemeChangeMark[]>, i: number) => m.set(i, [...(m.get(i) ?? []), { text: schemeChangeText(v) }]);
                const ia = firstFrom(combinedA.rows, v.effective_from);
                if (ia >= 0) { add(marksA, ia); continue; }
                const ib = firstFrom(data.scheduleB, v.effective_from);
                if (ib >= 0) add(marksB, ib);
              }
              return (<>
                <ScheduleTable t={t} accent={accent} section="A" rows={combinedA.rows} total={data.totalA} totalLabel="(A) Total Before Possession" marks={marksA}
                  gridRows={gridRows ? combineAligned(gridRows.slice(0, data.scheduleA.length), combinedA.map, mergeGridRows) : undefined} />
                <ScheduleTable t={t} accent={accent} section="B" rows={data.scheduleB} total={data.totalB} totalLabel="(B) Total After Possession" gridRows={gridRows?.slice(data.scheduleA.length)} marks={marksB} />
              </>);
            })()}
            <div className="flex items-center justify-between rounded-xl px-4 py-3" style={{ background: isDark ? 'rgba(67,56,202,0.12)' : '#eef2ff' }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: t.textPrimary }}>Total (A + B)</span>
              <span style={{ fontSize: 13, fontWeight: 800, color: accent }}>{formatINR(data.grandTotal)}</span>
            </div>
          </div>
        )}
      </SectionCard>

      {/* ── Footer — same shared `master-crud-footer` class every other
          CRUD page uses: a floating card inset 16px from the edges,
          offset past the sidebar via --sidebar-w, instead of a raw
          `left:0` fixed bar that spanned underneath the sidebar itself.
          Single centered "Go Back" button (unlike the CRUD pages'
          right-aligned Cancel/Save pair — this page is a read-only
          report, not a form) — same Go Back behavior as before. ──────── */}
      {!embedded && <div className="master-crud-footer flex items-center justify-center" style={{ background: t.surfaceBg, borderColor: t.surfaceBorder }}>
        <button type="button" onClick={goBack}
          className="flex items-center gap-1.5 px-8 py-2.5 rounded-xl text-sm font-semibold"
          style={{ background: t.surfaceBg, color: t.textPrimary, border: `1px solid ${t.surfaceBorder}`, cursor: 'pointer' }}>
          <MdArrowBack size={16} /> Go Back
        </button>
      </div>}
    </div>
  );
};

export default CustomerSchemeViewPage;
