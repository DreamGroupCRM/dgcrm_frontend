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
import { schemePeriods, periodOf, SchemePeriod } from '../../../../utils/schemeChanges';
import SchemeHistoryPanel from './SchemeHistoryPanel';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from '@/utils/toast';
import {
  MdArrowBack, MdCalculate, MdListAlt, MdPerson, MdApartment, MdPhone,
  MdEmail, MdChat, MdLocationOn, MdBadge, MdExpandMore, MdExpandLess,
  MdTrendingUp, MdAccountBalanceWallet, MdHourglassEmpty, MdWarningAmber, MdLock,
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

const ScheduleTable: React.FC<{ t: Theme; accent: string; section: 'A' | 'B'; rows: CustomerScheduleRow[]; total: number; totalLabel: string; gridRows?: DueGridRow[]; periods?: SchemePeriod[]; bannerAt?: Map<number, SchemePeriod>; isDark?: boolean }> = ({ t, accent, section, rows, total, totalLabel, gridRows, periods, bannerAt, isDark }) => (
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
            // Client review — scheme history: each row carries its scheme (grey edge = frozen, green = current);
            // a red band opens each new scheme where it starts.
            const per = periods && periods.length > 1 ? periodOf(periods, r.date) : null;
            const band = bannerAt?.get(i);
            const prev = band ? periods?.[band.n - 2] : undefined;
            const cols = gridRows ? 5 : 4;
            return (
              <React.Fragment key={r.sr}>
              {band && (
                <tr>
                  <td colSpan={cols} style={{ padding: 0, borderTop: `1px solid ${t.divider}` }}>
                    <div className="flex items-start gap-2.5 px-3 py-2.5 flex-wrap" style={{ background: isDark ? 'rgba(220,38,38,0.12)' : '#fef2f2', borderLeft: '4px solid #dc2626' }}>
                      <span className="flex items-center justify-center rounded-md flex-shrink-0" style={{ width: 24, height: 24, background: '#dc2626', color: '#fff' }}><MdLock size={14} /></span>
                      <div style={{ flex: '1 1 300px', minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 800, color: isDark ? '#f87171' : '#b91c1c' }}>
                          Scheme {prev?.n ?? band.n - 1} frozen above · Scheme {band.n}{band.isCurrent ? ' (current)' : ''} applies from {formatDMY(band.from)}
                        </div>
                        {band.changes && <div style={{ fontSize: 11, fontWeight: 600, color: isDark ? '#fca5a5' : '#dc2626', marginTop: 1 }}>{band.changes}</div>}
                      </div>
                    </div>
                  </td>
                </tr>
              )}
              <tr style={{ borderTop: `1px solid ${t.divider}`, background: per && !per.isCurrent ? (isDark ? 'rgba(148,163,184,0.06)' : '#f8fafc') : undefined }}>
                <td style={{ padding: '7px 12px', fontSize: 11.5, color: t.textSecondary, textDecoration: settled ? 'line-through' : 'none', borderLeft: per ? `3px solid ${per.isCurrent ? '#10b981' : '#94a3b8'}` : undefined }}>{r.sr}</td>
                <td style={{ padding: '7px 12px', fontSize: 11.5, color: t.textPrimary, whiteSpace: 'nowrap', textDecoration: settled ? 'line-through' : 'none' }}>{formatDMY(r.date)}</td>
                <td style={{ padding: '7px 12px', fontSize: 11.5, color: t.textPrimary }}>
                  <div className="flex items-center gap-2">
                    <span style={{ textDecoration: settled ? 'line-through' : 'none', whiteSpace: 'nowrap' }}>{r.label}</span>
                    {settled && (
                      <span className="inline-flex items-center" style={{ padding: '1.5px 7px', borderRadius: 999, fontSize: 9.5, fontWeight: 700, background: '#e0e7ff', color: '#4338ca' }}>
                        Settled via Extra Pay
                      </span>
                    )}
                    {per && (
                      <span title={per.isCurrent ? 'Current scheme' : 'Frozen — an earlier scheme'} className="inline-flex items-center gap-0.5"
                        style={{ marginLeft: 'auto', padding: '1px 7px', borderRadius: 999, fontSize: 9.5, fontWeight: 800, whiteSpace: 'nowrap',
                          background: per.isCurrent ? (isDark ? 'rgba(16,185,129,0.18)' : '#dcfce7') : (isDark ? 'rgba(148,163,184,0.18)' : '#e2e8f0'),
                          color: per.isCurrent ? (isDark ? '#6ee7b7' : '#047857') : (isDark ? '#cbd5e1' : '#475569') }}>
                        {!per.isCurrent && <MdLock size={10} />}Scheme {per.n}
                      </span>
                    )}
                  </div>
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
  // Client review — EMI Scheme tab: 0 = the scheme in force, n = Scheme n as saved.
  const [schemeTab, setSchemeTab] = useState(0);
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
  // Client review — a scheme change shows as one short note inside the first
  // installment it applies to (see utils/schemeChanges.ts).
  const periods = schemePeriods(data.versions);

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

      {/* Client review — every scheme the customer has been on: frozen ones and the current one. */}
      <SchemeHistoryPanel t={t} isDark={isDark} periods={periods} rows={[...data.scheduleA, ...data.scheduleB]} gridRows={gridRows} flatAmount={c.flat_amount} />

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
            {/* Client review — after a scheme change: one tab for the scheme in
                force (frozen installments + current scheme together) and one
                per scheme, each as it was saved. */}
            {periods.length > 1 && (
              <div className="flex items-center gap-2 flex-wrap mb-4">
                {[{ key: 0, label: 'In force (all schemes)' }, ...periods.map((p) => ({ key: p.n, label: `Scheme ${p.n}${p.isCurrent ? ' · Current' : ' · Frozen'}` }))].map((tab) => {
                  const on = schemeTab === tab.key;
                  const p = periods.find((x) => x.n === tab.key);
                  return (
                    <button key={tab.key} type="button" onClick={() => setSchemeTab(tab.key)} className="inline-flex items-center gap-1 rounded-full"
                      style={{ padding: '5px 12px', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
                        border: `1.5px solid ${on ? (p ? (p.isCurrent ? '#10b981' : '#64748b') : accent) : t.surfaceBorder}`,
                        background: on ? (p ? (p.isCurrent ? '#10b981' : '#64748b') : accent) : t.surfaceBg, color: on ? '#fff' : t.textPrimary }}>
                      {p && !p.isCurrent && <MdLock size={12} />}{tab.label}
                    </button>
                  );
                })}
              </div>
            )}
            {(() => {
              const p = periods.find((x) => x.n === schemeTab);
              if (!p) return (<>
                {periods.length > 1 && (
                  <div className="rounded-xl px-4 py-2.5 mb-4" style={{ background: isDark ? 'rgba(220,38,38,0.1)' : '#fef2f2', border: `1px solid ${isDark ? 'rgba(248,113,113,0.3)' : '#fecaca'}`, fontSize: 11.5, fontWeight: 700, color: isDark ? '#f87171' : '#b91c1c' }}>
                    This customer's scheme was changed {periods.length - 1} time{periods.length > 2 ? 's' : ''}. The lines below are the scheme in force: installments of Scheme {periods.slice(0, -1).map((x) => x.n).join(', ')} stay frozen as they were, and Scheme {periods[periods.length - 1].n} (current) applies from {formatDMY(periods[periods.length - 1].from)}.
                  </div>
                )}
                <SummaryTable t={t} accent={accent} heading="A) Mode of Payment (Before Possession)" rows={data.summaryA} total={data.totalA} totalLabel="Total (A) (Before Possession)" />
                <SummaryTable t={t} accent={accent} heading="B) After Possession" rows={data.summaryB} total={data.totalB} totalLabel="Total (B) (After Possession)" />
                <div className="flex items-center justify-between rounded-xl px-4 py-3" style={{ background: isDark ? 'rgba(67,56,202,0.12)' : '#eef2ff' }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: t.textPrimary }}>Total Cost of Flat (A + B)</span>
                  <span style={{ fontSize: 13, fontWeight: 800, color: accent }}>{formatINR(data.grandTotal)}</span>
                </div>
              </>);
              const sch = p.version.schedule;
              const nextP = periods.find((x) => x.n === p.n + 1);
              return (<>
                <div className="rounded-xl px-4 py-2.5 mb-4" style={p.isCurrent
                  ? { background: isDark ? 'rgba(16,185,129,0.1)' : '#f0fdf4', border: '1px solid #86efac', fontSize: 11.5, fontWeight: 700, color: isDark ? '#6ee7b7' : '#047857' }
                  : { background: isDark ? 'rgba(220,38,38,0.1)' : '#fef2f2', border: `1px solid ${isDark ? 'rgba(248,113,113,0.3)' : '#fecaca'}`, fontSize: 11.5, fontWeight: 700, color: isDark ? '#f87171' : '#b91c1c' }}>
                  {p.isCurrent
                    ? `Scheme ${p.n} — the current scheme, applies from ${formatDMY(p.from)}. As it was saved${p.changes ? ` (${p.changes})` : ''}.`
                    : `Scheme ${p.n} — FROZEN. This was the plan ${p.from ? `from ${formatDMY(p.from)} ` : ''}until it was changed into Scheme ${nextP?.n ?? p.n + 1} from ${formatDMY(p.until)}${nextP?.changes ? ` (${nextP.changes})` : ''}. Shown as it was saved.`}
                </div>
                <SummaryTable t={t} accent={accent} heading="A) Mode of Payment (Before Possession)" rows={sch.summaryA} total={sch.totalA} totalLabel="Total (A) (Before Possession)" />
                <SummaryTable t={t} accent={accent} heading="B) After Possession" rows={sch.summaryB} total={sch.totalB} totalLabel="Total (B) (After Possession)" />
                <div className="flex items-center justify-between rounded-xl px-4 py-3" style={{ background: isDark ? 'rgba(67,56,202,0.12)' : '#eef2ff' }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: t.textPrimary }}>Total of Scheme {p.n} (A + B)</span>
                  <span style={{ fontSize: 13, fontWeight: 800, color: accent }}>{formatINR(sch.grandTotal)}</span>
                </div>
              </>);
            })()}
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
              // Client review — a red band where each new scheme starts (the first installment dated on or after its start).
              const bandsA = new Map<number, SchemePeriod>();
              const bandsB = new Map<number, SchemePeriod>();
              for (const p of periods.slice(1)) {
                const at = (rs: CustomerScheduleRow[]) => rs.findIndex((r) => r.amount !== 0 && !!r.date && r.date.slice(0, 10) >= (p.from ?? ''));
                const iA = at(combinedA.rows);
                if (iA >= 0) { bandsA.set(iA, p); continue; }
                const iB = at(data.scheduleB);
                if (iB >= 0) bandsB.set(iB, p);
              }
              return (<>
                <ScheduleTable t={t} accent={accent} section="A" rows={combinedA.rows} total={data.totalA} totalLabel="(A) Total Before Possession" periods={periods} bannerAt={bandsA} isDark={isDark}
                  gridRows={gridRows ? combineAligned(gridRows.slice(0, data.scheduleA.length), combinedA.map, mergeGridRows) : undefined} />
                <ScheduleTable t={t} accent={accent} section="B" rows={data.scheduleB} total={data.totalB} totalLabel="(B) Total After Possession" gridRows={gridRows?.slice(data.scheduleA.length)} periods={periods} bannerAt={bandsB} isDark={isDark} />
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
