// Client review — Scheme History on the Show Scheme page.
//
// Every scheme the customer has been on, as a row of cards: the earlier
// ones FROZEN (what was collected under them stays exactly as it was), the
// last one CURRENT (it collects the balance). A frozen card says in red when
// and how it was changed and which scheme replaced it; the current card
// shows the balance the new scheme was made for (Total Flat Cost − what the
// frozen schemes collected). Shown only after the first scheme change.
import React from 'react';
import { MdLock, MdCheckCircle, MdHistory } from 'react-icons/md';
import { AppTheme } from '../../../../styles/theme';
import type { CustomerScheduleRow } from '../../../../types/index';
import type { DueGridRow } from '../../../../services/paymentService';
import { SchemePeriod, periodOf } from '../../../../utils/schemeChanges';

const inr = (n: number) => `₹${Math.max(0, Math.round(n || 0)).toLocaleString('en-IN')}`;
const dmy = (ymd: string | null | undefined) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '—');
const dayBefore = (ymd: string) => { const d = new Date(`${ymd}T00:00:00`); d.setDate(d.getDate() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const num = (v: unknown) => Number(v ?? 0) || 0;

/** The plan's own lines, without the ₹0 ones. */
function planLines(plan: Record<string, unknown>): [string, string][] {
  const out: [string, string][] = [];
  if (num(plan.installment_amount) > 0) out.push(['EMI Before', `${inr(num(plan.installment_amount))} × ${num(plan.installment_tenure)}`]);
  if (num(plan.annual_amount) > 0) out.push(['Booster Before', `${inr(num(plan.annual_amount))} every ${num(plan.annual_amount_every_months)} EMIs`]);
  if (num(plan.possession_amount) > 0) out.push(['Possession', inr(num(plan.possession_amount))]);
  if (num(plan.installment_amount1) > 0) out.push(['EMI After', inr(num(plan.installment_amount1))]);
  if (num(plan.annual_amount1) > 0) out.push(['Booster After', `${inr(num(plan.annual_amount1))} every ${num(plan.annual_amount2_every_months)} EMIs`]);
  return out;
}

export interface PeriodTotals { scheduled: number; paid: number; rows: number; paidRows: number }

/** What each scheme collects (scheduled) and what has been paid against it, from the schedule in force and the due grid. */
export function periodTotals(periods: SchemePeriod[], rows: CustomerScheduleRow[], gridRows: DueGridRow[] | null): Map<number, PeriodTotals> {
  const out = new Map<number, PeriodTotals>(periods.map((p) => [p.n, { scheduled: 0, paid: 0, rows: 0, paidRows: 0 }]));
  rows.forEach((r, i) => {
    if (!r.amount) return;
    const p = periodOf(periods, r.date);
    if (!p) return;
    const t = out.get(p.n)!;
    t.scheduled += r.amount; t.rows += 1;
    const g = gridRows?.[i];
    if (g) {
      t.paid += Math.max(0, r.amount - Math.max(0, g.due_amount ?? 0));
      if (g.status === 'paid') t.paidRows += 1;
    }
  });
  return out;
}

export const SchemeHistoryPanel: React.FC<{
  t: AppTheme; isDark: boolean; periods: SchemePeriod[]; rows: CustomerScheduleRow[]; gridRows: DueGridRow[] | null; flatAmount: number;
}> = ({ t, isDark, periods, rows, gridRows, flatAmount }) => {
  if (periods.length < 2) return null;
  const totals = periodTotals(periods, rows, gridRows);
  const current = periods[periods.length - 1];
  const frozenTotal = periods.filter((p) => !p.isCurrent).reduce((s, p) => s + (totals.get(p.n)?.scheduled ?? 0), 0);
  const red = isDark ? '#f87171' : '#dc2626';
  return (
    <div className="rounded-2xl mb-5 overflow-hidden" style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, boxShadow: '0 1px 3px rgba(15,23,42,0.06)' }}>
      <div className="flex items-center gap-2.5 px-5 py-3.5 flex-wrap" style={{ background: 'linear-gradient(135deg, #1e293b, #334155)' }}>
        <span className="flex items-center justify-center rounded-lg" style={{ width: 32, height: 32, background: 'rgba(255,255,255,0.15)', color: '#fff' }}><MdHistory size={18} /></span>
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>
          <div style={{ fontSize: 14.5, fontWeight: 800, color: '#fff' }}>Scheme History</div>
          <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.8)' }}>
            Changed {periods.length - 1} time{periods.length > 2 ? 's' : ''}. Earlier schemes are frozen — what was collected under them stays as it was; the current scheme collects the balance.
          </div>
        </div>
        <span className="rounded-full" style={{ padding: '4px 12px', fontSize: 11.5, fontWeight: 800, background: '#16a34a', color: '#fff', whiteSpace: 'nowrap' }}>
          Current: Scheme {current.n}
        </span>
      </div>

      <div className="p-4 sm:p-5" style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(260px, 1fr))`, gap: 14 }}>
        {periods.map((p, i) => {
          const tot = totals.get(p.n)!;
          const next = periods[i + 1];
          const plan = p.version.plan as Record<string, unknown>;
          const head = p.isCurrent ? 'linear-gradient(135deg, #059669, #10b981)' : 'linear-gradient(135deg, #64748b, #94a3b8)';
          return (
            <div key={p.n} className="rounded-xl overflow-hidden flex flex-col" style={{ border: `1.5px solid ${p.isCurrent ? '#10b981' : t.surfaceBorder}`, background: p.isCurrent ? (isDark ? 'rgba(16,185,129,0.06)' : '#f0fdf4') : (isDark ? 'rgba(148,163,184,0.06)' : '#f8fafc') }}>
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5" style={{ background: head, color: '#fff' }}>
                <span className="flex items-center gap-1.5" style={{ fontSize: 13.5, fontWeight: 800 }}>
                  {p.isCurrent ? <MdCheckCircle size={16} /> : <MdLock size={15} />} Scheme {p.n}
                </span>
                <span className="rounded-full" style={{ padding: '2px 9px', fontSize: 10, fontWeight: 800, letterSpacing: 0.6, background: 'rgba(255,255,255,0.22)' }}>
                  {p.isCurrent ? 'CURRENT' : 'FROZEN'}
                </span>
              </div>
              <div className="px-3.5 py-3 flex flex-col gap-2.5" style={{ flex: 1 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: t.textSecondary }}>
                  {p.from ? `From ${dmy(p.from)}` : 'From the start'}{p.until ? ` to ${dmy(dayBefore(p.until))}` : ' onwards'}
                </div>
                <div className="flex flex-col gap-1">
                  {planLines(plan).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-3" style={{ fontSize: 12 }}>
                      <span style={{ color: t.textSecondary }}>{k}</span>
                      <span style={{ fontWeight: 700, color: t.textPrimary, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{v}</span>
                    </div>
                  ))}
                </div>
                <div className="rounded-lg px-3 py-2" style={{ background: t.surfaceBg, border: `1px dashed ${t.surfaceBorder}` }}>
                  {p.isCurrent ? (<>
                    <div className="flex items-center justify-between gap-2" style={{ fontSize: 12 }}>
                      <span style={{ color: t.textSecondary }}>Balance this scheme collects</span>
                      <span style={{ fontWeight: 800, color: '#059669', fontVariantNumeric: 'tabular-nums' }}>{inr(tot.scheduled)}</span>
                    </div>
                    <div style={{ fontSize: 10.5, color: t.textSecondary, marginTop: 2 }}>{inr(flatAmount)} flat cost − {inr(frozenTotal)} under earlier schemes</div>
                    <div className="flex items-center justify-between gap-2" style={{ fontSize: 12, marginTop: 4 }}>
                      <span style={{ color: t.textSecondary }}>Paid so far</span>
                      <span style={{ fontWeight: 700, color: t.textPrimary, fontVariantNumeric: 'tabular-nums' }}>{inr(tot.paid)} · {tot.paidRows}/{tot.rows}</span>
                    </div>
                  </>) : (<>
                    <div className="flex items-center justify-between gap-2" style={{ fontSize: 12 }}>
                      <span style={{ color: t.textSecondary }}>Frozen under this scheme</span>
                      <span style={{ fontWeight: 800, color: t.textPrimary, fontVariantNumeric: 'tabular-nums' }}>{inr(tot.scheduled)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2" style={{ fontSize: 12, marginTop: 4 }}>
                      <span style={{ color: t.textSecondary }}>Paid</span>
                      <span style={{ fontWeight: 700, color: tot.paid >= tot.scheduled ? '#16a34a' : '#b45309', fontVariantNumeric: 'tabular-nums' }}>{inr(tot.paid)} · {tot.paidRows}/{tot.rows}</span>
                    </div>
                  </>)}
                </div>
                {next && (
                  <div className="rounded-lg px-3 py-2" style={{ background: isDark ? 'rgba(220,38,38,0.12)' : '#fef2f2', border: `1px solid ${isDark ? 'rgba(248,113,113,0.35)' : '#fecaca'}` }}>
                    <div style={{ fontSize: 11.5, fontWeight: 800, color: red }}>
                      Scheme {p.n} was changed on {dmy(next.version.created_at?.slice(0, 10))}{next.version.created_by_name ? ` by ${next.version.created_by_name}` : ''} — Scheme {next.n} applies from {dmy(next.from)}.
                    </div>
                    {next.changes && <div style={{ fontSize: 11, fontWeight: 600, color: red, marginTop: 2 }}>{next.changes}</div>}
                  </div>
                )}
                {p.isCurrent && (
                  <div style={{ fontSize: 11, color: t.textSecondary }}>
                    Made on {dmy(p.version.created_at?.slice(0, 10))}{p.version.created_by_name ? ` by ${p.version.created_by_name}` : ''}.
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default SchemeHistoryPanel;
