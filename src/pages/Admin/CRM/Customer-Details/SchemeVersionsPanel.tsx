// V_31.0 — Scheme versions: every change to a customer's scheme is kept as
// its own version. Installments due before a version's "Applies from" date
// keep the earlier version's amounts; from that date on, this version's
// (see dgcrm_backend's schemeVersions.ts). Lists every version and opens
// any one of them in full, exactly as it was saved.
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { MdClose, MdEdit, MdHistory, MdVisibility } from 'react-icons/md';
import { AppTheme } from '../../../../styles/theme';
import { CustomerSchemeVersion } from '../../../../types/index';
import { combineEmiBooster } from '../../../../utils/scheduleCombine';

const inr = (v: unknown) => `₹${Math.round(Number(v ?? 0)).toLocaleString('en-IN')}`;
const dmy = (ymd: string | null | undefined) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '—');
const dmyTime = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };

const PLAN_LINES: [string, (p: CustomerSchemeVersion['plan']) => string][] = [
  ['Total Cost of Flat', (p) => inr(p.flat_amount)],
  ['Booking Amount', (p) => `${inr(p.booking_amount)} on ${dmy(p.booking_date as string)}`],
  ['Remaining Booking', (p) => (Number(p.pay_after_booking ?? 0) > 0 ? `${inr(p.pay_after_booking)} on ${dmy(p.pay_after_booking_date as string)}` : '—')],
  ['EMI Before', (p) => `${inr(p.installment_amount)} × ${Number(p.installment_tenure ?? 0)} months from ${dmy(p.installment_date as string)}`],
  ['Booster Before', (p) => (Number(p.annual_amount ?? 0) > 0 ? `${inr(p.annual_amount)} every ${Number(p.annual_amount_every_months ?? 0)} EMIs` : '—')],
  ['Possession Amount', (p) => inr(p.possession_amount)],
  ['EMI After', (p) => inr(p.installment_amount1)],
  ['Booster After', (p) => (Number(p.annual_amount1 ?? 0) > 0 ? `${inr(p.annual_amount1)} every ${Number(p.annual_amount2_every_months ?? 0)} EMIs` : '—')],
];

export const SchemeVersionsPanel: React.FC<{ t: AppTheme; isDark: boolean; versions: CustomerSchemeVersion[]; onChangeScheme?: () => void; compact?: boolean }> = ({ t, isDark, versions, onChangeScheme, compact }) => {
  const [viewing, setViewing] = useState<CustomerSchemeVersion | null>(null);
  const changeBtn = onChangeScheme ? (
    <button type="button" onClick={onChangeScheme} className="inline-flex items-center gap-1.5 rounded-lg"
      style={{ marginLeft: 'auto', padding: '6px 12px', fontSize: 12, fontWeight: 700, border: 'none', background: 'var(--brand-gradient)', color: '#fff', cursor: 'pointer', whiteSpace: 'nowrap' }}>
      <MdEdit size={15} /> Change Scheme
    </button>
  ) : null;
  // Client review — no version table: the EMI Scheme / Schedule below show
  // each change and what was paid against each scheme. Only the Change
  // Scheme action stays (Admin), and nothing at all for anyone else.
  if (compact) {
    if (!changeBtn) return null;
    return (
      <div className="flex items-center gap-2.5 rounded-2xl mb-5 px-5 py-3 flex-wrap" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
        <span style={{ fontSize: 12, color: t.textSecondary, flex: '1 1 260px' }}>Changing EMI, Booster or Possession amounts makes a new scheme from next month — installments up to this month stay frozen. Allowed only when every EMI up to this month is paid. Booking amounts update the whole scheme.</span>
        {changeBtn}
      </div>
    );
  }
  // No change yet: still show the section, so it is clear where versions
  // will appear and how to make one.
  if (versions.length === 0) {
    return (
      <div className="rounded-2xl mb-5" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
        <div className="flex items-center gap-2.5 px-5 py-3.5 flex-wrap">
          <span className="flex items-center justify-center rounded-lg" style={{ width: 30, height: 30, background: 'var(--brand-gradient)', color: '#fff' }}><MdHistory size={17} /></span>
          <div style={{ minWidth: 0, flex: '1 1 260px' }}>
            <div style={{ fontSize: 14.5, fontWeight: 800, color: t.textPrimary }}>Scheme Versions</div>
            <div style={{ fontSize: 11.5, color: t.textSecondary }}>Only the original scheme so far — no changes yet. When the scheme is changed (Edit customer → scheme amounts / dates), the old one is kept here as V1 and the new one becomes V2, with who changed it and when.</div>
          </div>
          {changeBtn}
        </div>
      </div>
    );
  }
  const th: React.CSSProperties = { padding: '8px 10px', fontSize: 11, fontWeight: 700, textAlign: 'left', whiteSpace: 'nowrap' };
  const td: React.CSSProperties = { padding: '8px 10px', fontSize: 12, color: t.textPrimary, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
  return (
    <div className="rounded-2xl mb-5" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}>
      <div className="flex items-center gap-2.5 px-5 py-3.5 flex-wrap" style={{ borderBottom: `1px solid ${t.divider}` }}>
        <span className="flex items-center justify-center rounded-lg" style={{ width: 30, height: 30, background: 'var(--brand-gradient)', color: '#fff' }}><MdHistory size={17} /></span>
        <div>
          <div style={{ fontSize: 14.5, fontWeight: 800, color: t.textPrimary }}>Scheme Versions ({versions.length})</div>
          <div style={{ fontSize: 11.5, color: t.textSecondary }}>Installments due before a version&apos;s &ldquo;Applies from&rdquo; date keep the earlier version&apos;s amounts. The EMI Scheme and Schedule below combine them.</div>
        </div>
        {changeBtn}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr className="master-table-header-gradient" style={{ background: t.tableHeaderBg }}>
              {['Version', 'Applies from', 'Total Cost', 'Booking', 'EMI Before', 'EMI After', 'Booster Before', 'Changed by', 'Changed on', ''].map((h) => <th key={h} style={th}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {[...versions].reverse().map((v) => (
              <tr key={v.id} style={{ borderTop: `1px solid ${t.divider}`, background: v.is_current ? (isDark ? 'rgba(22,163,74,0.12)' : '#f0fdf4') : undefined }}>
                <td style={td}>
                  <b>V{v.version_no}</b>
                  {v.is_current && <span className="rounded-full" style={{ marginLeft: 6, padding: '1px 8px', fontSize: 10, fontWeight: 800, background: '#16a34a', color: '#fff' }}>Current</span>}
                  {v.version_no === 1 && <span style={{ marginLeft: 6, fontSize: 10.5, color: t.textSecondary }}>Original</span>}
                </td>
                <td style={td}>{dmy(v.effective_from)}</td>
                <td style={td}>{inr(v.plan.flat_amount)}</td>
                <td style={td}>{inr(v.plan.booking_amount)}</td>
                <td style={td}>{inr(v.plan.installment_amount)} × {Number(v.plan.installment_tenure ?? 0)}</td>
                <td style={td}>{inr(v.plan.installment_amount1)}</td>
                <td style={td}>{Number(v.plan.annual_amount ?? 0) > 0 ? `${inr(v.plan.annual_amount)} / ${Number(v.plan.annual_amount_every_months ?? 0)}` : '—'}</td>
                <td style={td}>{v.created_by_name || '—'}</td>
                <td style={td}>{dmyTime(v.created_at)}</td>
                <td style={td}>
                  <button type="button" onClick={() => setViewing(v)} className="inline-flex items-center gap-1 rounded-lg"
                    style={{ padding: '4px 10px', fontSize: 11.5, fontWeight: 700, border: `1px solid ${t.surfaceBorder}`, background: t.insetBg, color: 'var(--brand-ink)', cursor: 'pointer' }}>
                    <MdVisibility size={14} /> View
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {viewing && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)' }} onClick={() => setViewing(null)}>
          <div role="dialog" aria-modal="true" aria-label={`Scheme version ${viewing.version_no}`} className="rounded-2xl w-full"
            style={{ maxWidth: 760, maxHeight: '86vh', display: 'flex', flexDirection: 'column', background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}` }}
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: `1px solid ${t.divider}` }}>
              <div>
                <div style={{ fontSize: 14.5, fontWeight: 800, color: t.textPrimary }}>Scheme Version {viewing.version_no}{viewing.is_current ? ' (Current)' : ''}</div>
                <div style={{ fontSize: 11.5, color: t.textSecondary }}>Applies from {dmy(viewing.effective_from)} · saved {dmyTime(viewing.created_at)}{viewing.created_by_name ? ` by ${viewing.created_by_name}` : ''}</div>
              </div>
              <button type="button" onClick={() => setViewing(null)} aria-label="Close" style={{ background: 'none', border: 'none', cursor: 'pointer', color: t.textSecondary, display: 'flex' }}><MdClose size={20} /></button>
            </div>
            <div style={{ padding: '14px 20px 18px', overflowY: 'auto' }}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 mb-4">
                {PLAN_LINES.map(([label, fmt]) => (
                  <div key={label} className="flex justify-between gap-3" style={{ fontSize: 12.5, borderBottom: `1px dashed ${t.divider}`, padding: '4px 0' }}>
                    <span style={{ color: t.textSecondary }}>{label}</span>
                    <span style={{ color: t.textPrimary, fontWeight: 700, textAlign: 'right' }}>{fmt(viewing.plan)}</span>
                  </div>
                ))}
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 800, color: t.textPrimary, margin: '6px 0' }}>This version&apos;s own schedule (as saved)</div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' }}>
                <thead>
                  <tr className="master-table-header-gradient" style={{ background: t.tableHeaderBg }}>
                    {['#', 'Date', 'Installment', 'Amount'].map((h) => <th key={h} style={{ ...th, textAlign: h === 'Amount' ? 'right' : 'left' }}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {[...combineEmiBooster(viewing.schedule.scheduleA).rows, ...viewing.schedule.scheduleB].filter((r) => r.amount !== 0).map((r, i) => (
                    <tr key={i} style={{ borderTop: `1px solid ${t.divider}`, opacity: r.date && r.date < viewing.effective_from ? 0.55 : 1 }}>
                      <td style={{ ...td, color: t.textSecondary }}>{i + 1}</td>
                      <td style={td}>{dmy(r.date)}</td>
                      <td style={td}>{r.label}</td>
                      <td style={{ ...td, textAlign: 'right' }}>{inr(r.amount)}</td>
                    </tr>
                  ))}
                  <tr style={{ borderTop: `1px solid ${t.surfaceBorder}`, background: t.insetBg }}>
                    <td colSpan={3} style={{ ...td, fontWeight: 800 }}>Total (A + B)</td>
                    <td style={{ ...td, textAlign: 'right', fontWeight: 800 }}>{inr(viewing.schedule.grandTotal)}</td>
                  </tr>
                </tbody>
              </table>
              <div style={{ fontSize: 11, color: t.textSecondary, marginTop: 6 }}>Faded rows fall before this version applies — those installments follow the earlier version.</div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};

export default SchemeVersionsPanel;
