// EMI Scheme & Schedule — the two tables the office sees on Customize
// Scheme — two stacked accordions on every screen size — plus the
// three money tiles above them. Compact label / amount rows rather than
// wide tables, so nothing scrolls sideways on a phone, with the Before /
// After Possession totals in colour bands.
//
// Both come from GET /customer-portal/bookings/:id/scheme, which runs the
// SAME getCustomerScheme the staff pages use rather than recomputing
// anything here — so the customer and the office can never be reading
// differently-derived numbers off the same booking.
//
// The Schedule additionally overlays the due grid's per-row state, so each
// installment shows Paid / Due / Upcoming. A row settled by an Extra Pay
// advance is struck through rather than hidden, and a row only partly
// covered by leftover advance credit shows what is actually still owed —
// the same treatment the staff-side scheme view gives them.
import React, { useEffect, useMemo, useState } from 'react';
import { CircularProgress } from '@mui/material';
import {
  MdEventNote, MdListAlt,
  MdTrendingUp, MdAccountBalanceWallet, MdHourglassEmpty, MdDownload,
} from 'react-icons/md';
import { formatDate } from '../../../utils';
import { AccordionSection } from '../../../components/common/Accordion';
import { useAppearanceTokens } from '../../../styles/appearanceTokens';
import { fetchMyBookingScheme, fetchMyBookingDueGrid } from '../../../services/customerPortalService';
import { DueGridRow } from '../../../services/paymentService';
import { CustomerSchemeData, CustomerSchemeSummaryRow } from '../../../types/index';
import { exportPaymentSchedulePdf } from '../../Admin/CRM/Customer-Details/paymentPdfExport.lazy';
import { useCustomerPortal } from '../CustomerPortalContext';
import { combineEmiBooster, combineAligned, mergeGridRows } from '../../../utils/scheduleCombine';
import { schemePeriods, periodOf } from '../../../utils/schemeChanges';
import SchemeChangeSummary from '../../../components/common/SchemeChangeSummary';
import { PageHead, Stat, STAT_GRADIENTS, STATUS_META, scheduleStatusLabel, AwaitingNote, rupee, totalsFromDueGrid, BookingTotals } from '../CustomerPortalUi';


// Before / After Possession totals each get their own colour band so they
// stand out at a glance (same colours as the downloaded PDF). The colours
// live in CustomerPortal.css (.cp-tone-*) so dark mode can switch them to
// white text on a stronger band — dark blue / green text was unreadable on
// the dark background.
type Tone = 'A' | 'B' | 'grand';

const TotalBand: React.FC<{ label: string; value: number; tone: Tone }> = ({ label, value, tone }) => (
  <div className={`cp-total-band cp-tone-${tone}`}>
    <span>{label}</span>
    <span className="cp-num">{rupee(value)}</span>
  </div>
);

// One phase of the EMI Scheme — compact label / amount rows, then its
// coloured total.
const SchemeSection: React.FC<{ heading: string; rows: CustomerSchemeSummaryRow[]; total: number; totalLabel: string; tone: 'A' | 'B' }> = ({ heading, rows, total, totalLabel, tone }) => (
  <div className="cp-scheme-section">
    <div className={`cp-scheme-heading cp-tone-ink-${tone}`}>{heading}</div>
    {/* V_31.0 — a ₹0 line (e.g. no Remaining Booking) is not shown. */}
    {rows.filter((r) => r.amount !== 0).map((r, i) => (
      <div key={i} className="cp-scheme-row">
        <span className="cp-scheme-idx">{i + 1}</span>
        <span className="cp-scheme-label">{r.label}</span>
        <span className="cp-num cp-scheme-amt">{rupee(r.amount)}</span>
      </div>
    ))}
    <TotalBand label={totalLabel} value={total} tone={tone} />
  </div>
);

// The full schedule: one continuous numbered list, with the "Before
// Possession" / "After Possession" heading shown ONCE where each phase
// starts and that phase's coloured total where it ends. Collapsed to a
// short preview by default (a 70+ installment schedule does not need every
// row on page load), with a "View all" toggle.
const SCHEDULE_PREVIEW_ROWS = 8;

// V_29.0 (18 Nov) — Paid / Unpaid for each schedule row in the downloaded
// PDF, the same rows and order as the on-screen list (A rows, then B rows).
const scheduleStatusLabels = (scheme: CustomerSchemeData, gridRows: DueGridRow[]): string[] =>
  [...scheme.scheduleA, ...scheme.scheduleB].map((r, i) => {
    const g = gridRows[i];
    if (!(r.amount > 0)) return '—';
    if (g?.status === 'paid') return scheduleStatusLabel(g);
    if (typeof g?.due_amount === 'number' && g.due_amount > 0 && g.due_amount < r.amount) return 'Part paid';
    return 'Unpaid';
  });

const ScheduleList: React.FC<{ scheme: CustomerSchemeData; gridRows: DueGridRow[] }> = ({ scheme, gridRows }) => {
  const [expanded, setExpanded] = useState(false);
  // V_31.0 — ₹0 rows are not shown; `gi` keeps each row's place in gridRows.
  const all = useMemo(() => [
    ...scheme.scheduleA.map((r, gi) => ({ ...r, phase: 'A' as const, gi })),
    ...scheme.scheduleB.map((r, j) => ({ ...r, sr: scheme.scheduleA.length + r.sr, phase: 'B' as const, gi: scheme.scheduleA.length + j })),
  ].filter((r) => r.amount !== 0), [scheme]);
  const visibleCount = expanded ? all.length : Math.min(all.length, SCHEDULE_PREVIEW_ROWS);
  // Client review — a scheme change: a red band where the new scheme starts (same as the office's Show Scheme).
  const periods = useMemo(() => schemePeriods(scheme.versions), [scheme.versions]);
  const bandAt = useMemo(() => {
    const m = new Map<number, (typeof periods)[number]>();
    for (const p of periods.slice(1)) {
      const i = all.findIndex((r) => !!r.date && r.date.slice(0, 10) >= (p.from ?? ''));
      if (i >= 0) m.set(i, p);
    }
    return m;
  }, [all, periods]);
  const lastA = all.filter((r) => r.phase === 'A').length - 1;

  if (all.length === 0) return <div className="cp-empty">No installments scheduled.</div>;
  return (
    <>
      <table className="cp-sched">
        <thead>
          <tr><th>#</th><th>Date</th><th>Payment</th><th className="cp-num">Amount</th><th>Status</th></tr>
        </thead>
        <tbody>
          {all.slice(0, visibleCount).map((r, i) => {
            const grid = gridRows[r.gi];
            const settled = !!grid?.settled_via_extra_pay;
            const status = STATUS_META[(grid?.status ?? 'upcoming') as keyof typeof STATUS_META] ?? STATUS_META.upcoming;
            const Icon = status.icon;
            const partial = !settled && typeof grid?.due_amount === 'number' && grid.due_amount > 0 && grid.due_amount < r.amount;
            const strike = settled ? { textDecoration: 'line-through' as const } : undefined;
            return (
              <React.Fragment key={r.sr}>
                {(i === 0 || i === lastA + 1) && (
                  <tr className="cp-sched-phase">
                    <td colSpan={5} className={`cp-tone-ink-${r.phase}`}>{r.phase === 'A' ? 'A) Before Possession' : 'B) After Possession'}</td>
                  </tr>
                )}
                {bandAt.get(i) && (() => {
                  const b = bandAt.get(i)!;
                  return (
                    <tr>
                      <td colSpan={5} style={{ padding: 0 }}>
                        <div style={{ background: 'rgba(220,38,38,0.08)', borderLeft: '4px solid #dc2626', padding: '8px 12px' }}>
                          <div style={{ fontSize: 12, fontWeight: 800, color: '#dc2626' }}>
                            Earlier scheme frozen above · New scheme{b.isCurrent ? ' (current)' : ''} from {formatDate(b.from ?? '')}
                          </div>
                          {b.changes && <div style={{ fontSize: 11, fontWeight: 600, color: '#dc2626', marginTop: 1 }}>{b.changes}</div>}
                        </div>
                      </td>
                    </tr>
                  );
                })()}
                <tr style={periods.length > 1 && !periodOf(periods, r.date)?.isCurrent ? { opacity: 0.85 } : undefined}>
                  <td style={strike}>{r.sr}</td>
                  <td className="cp-nowrap" style={strike}>{r.date ? formatDate(r.date) : '—'}</td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={strike}>{r.label}</span>
                      {settled && <span className="cp-xp-tag" style={{ padding: '1.5px 7px', borderRadius: 999, fontSize: 9.5, fontWeight: 700, background: '#e0e7ff', color: '#4338ca' }}>Settled via Extra Pay</span>}
                    </div>
                  </td>
                  <td className="cp-num" style={{ fontWeight: 600 }}>
                    {rupee(r.amount)}
                    {partial && (
                      <div className="cp-due-note">
                        {(grid!.extra_pay_applied ?? 0) > 0 && <div>{rupee(grid!.extra_pay_applied!)} via Extra Pay</div>}
                        {(grid!.carried_forward ?? 0) > 0 && <div>{rupee(grid!.carried_forward!)} already paid (earlier payment)</div>}
                        {(grid!.part_paid ?? 0) > 0 && <div>{rupee(grid!.part_paid!)} part-paid</div>}
                        <div>{rupee(grid!.due_amount)} due</div>
                      </div>
                    )}
                  </td>
                  <td>
                    <span className={`cp-chip cp-chip-${grid?.status ?? 'upcoming'}`} style={{ background: status.bg, color: status.color }}>
                      <Icon size={11} />{scheduleStatusLabel(grid)}
                    </span>
                  </td>
                </tr>
                {i === lastA && (
                  <tr className="cp-sched-total"><td colSpan={5}><TotalBand label="Total (A) — Before Possession" value={scheme.totalA} tone="A" /></td></tr>
                )}
                {i === all.length - 1 && scheme.scheduleB.length > 0 && (
                  <tr className="cp-sched-total"><td colSpan={5}><TotalBand label="Total (B) — After Possession" value={scheme.totalB} tone="B" /></td></tr>
                )}
                {i === all.length - 1 && (
                  <tr className="cp-sched-total"><td colSpan={5}><TotalBand label="Grand Total (A + B)" value={scheme.grandTotal} tone="grand" /></td></tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
      {all.length > SCHEDULE_PREVIEW_ROWS && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontSize: 11.5, color: 'var(--cp-text-secondary, #6b7280)' }}>Showing {visibleCount} of {all.length} installments</span>
          <button type="button" className="cp-btn" onClick={() => setExpanded((v) => !v)}>
            {expanded ? 'Show less' : `View all ${all.length} installments`}
          </button>
        </div>
      )}
    </>
  );
};

const CustomerSchemePage: React.FC = () => {
  const { selectedId, selected } = useCustomerPortal();
  const { t } = useAppearanceTokens();
  const [scheme, setScheme] = useState<CustomerSchemeData | null>(null);
  const [gridRows, setGridRows] = useState<DueGridRow[]>([]);
  const [totals, setTotals] = useState<BookingTotals | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [openScheme, setOpenScheme] = useState(true);
  const [openSchedule, setOpenSchedule] = useState(true);

  useEffect(() => {
    if (selectedId == null) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(false);
      try {
        const [schemeData, grid] = await Promise.all([
          fetchMyBookingScheme(selectedId),
          fetchMyBookingDueGrid(selectedId),
        ]);
        if (cancelled) return;
        // V_31.0 — Before Possession, a same-date EMI + Booster is shown as
        // one row (display only; totals come from the untouched grid).
        const lenA = schemeData.scheduleA.length;
        const combinedA = combineEmiBooster(schemeData.scheduleA, { renumber: true });
        setScheme({ ...schemeData, scheduleA: combinedA.rows });
        setGridRows([...combineAligned(grid.rows.slice(0, lenA), combinedA.map, mergeGridRows), ...grid.rows.slice(lenA)]);
        setTotals(totalsFromDueGrid(grid, selected?.flat_amount));
      } catch {
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [selectedId]);

  if (loading) return <div className="cp-center"><CircularProgress size={28} /></div>;
  if (error || !scheme) return <div className="cp-empty cp-empty-error">We could not load your EMI scheme. Please try again.</div>;

  return (
    <>
      <PageHead title="EMI Scheme & Schedule" />

      <div className="cp-stats">
        <Stat icon={<MdTrendingUp size={19} />} label="Total Flat Cost" value={rupee(totals?.totalCost)} gradient={STAT_GRADIENTS.total} />
        <Stat icon={<MdAccountBalanceWallet size={19} />} label="Payment Completed" value={rupee(totals?.paid)} gradient={STAT_GRADIENTS.paid} />
        <Stat icon={<MdHourglassEmpty size={19} />} label="Payment Pending" value={rupee(totals?.pending)} gradient={STAT_GRADIENTS.pending} />
      </div>
      <AwaitingNote amount={totals?.awaiting} />

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
        <button type="button" className="cp-btn cp-btn-primary" onClick={() => exportPaymentSchedulePdf(scheme, scheduleStatusLabels(scheme, gridRows))}>
          <MdDownload size={14} /> Download Scheme and Schedule PDF
        </button>
      </div>

      {/* EMI Scheme accordion, EMI Schedule accordion below it — on desktop
          and on mobile alike (CustomerPortal.css). */}
      <div className="cp-scheme-layout">
        <AccordionSection
          theme={t} icon={<MdListAlt size={16} />} title="EMI Scheme" gradient="var(--brand-gradient)"
          open={openScheme} onToggle={() => setOpenScheme((v) => !v)}
        >
          {/* Client review — after a scheme change: at booking, each change, the current scheme, EMIs paid at each amount. */}
          <SchemeChangeSummary periods={schemePeriods(scheme.versions)} scheduleA={scheme.scheduleA} scheduleB={scheme.scheduleB} gridRows={gridRows}
            textPrimary={t.textPrimary} textSecondary={t.textSecondary} border={t.surfaceBorder} />
          <SchemeSection heading="A) Before Possession" rows={scheme.summaryA} total={scheme.totalA} totalLabel="Total (A) — Before Possession" tone="A" />
          <SchemeSection heading="B) After Possession" rows={scheme.summaryB} total={scheme.totalB} totalLabel="Total (B) — After Possession" tone="B" />
          <TotalBand label="Grand Total (A + B)" value={scheme.grandTotal} tone="grand" />
        </AccordionSection>

        <AccordionSection
          theme={t} icon={<MdEventNote size={16} />} title={`EMI Schedule (${scheme.scheduleA.length + scheme.scheduleB.length})`} gradient="var(--brand-gradient)"
          open={openSchedule} onToggle={() => setOpenSchedule((v) => !v)}
        >
          <ScheduleList scheme={scheme} gridRows={gridRows} />
        </AccordionSection>
      </div>
    </>
  );
};

export default CustomerSchemePage;
