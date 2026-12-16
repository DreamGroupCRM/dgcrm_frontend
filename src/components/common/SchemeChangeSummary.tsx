// Client review — a scheme change, in the simplest form (EMI Scheme
// accordion on the staff Show Scheme page and on the customer portal):
//   • the scheme the booking started with,
//   • each change in red (when, from when, what changed),
//   • the scheme in force now,
//   • how many EMIs were paid at each amount ("₹10,000: 2 of 2 paid").
// Shown only once the scheme has been changed at least once.
import React from 'react';
import type { CustomerScheduleRow } from '../../types/index';
import type { DueGridRow } from '../../services/paymentService';
import type { SchemePeriod } from '../../utils/schemeChanges';

const inr = (n: number) => `₹${Math.max(0, Math.round(n || 0)).toLocaleString('en-IN')}`;
const dmy = (ymd: string | null | undefined) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '—');
const num = (v: unknown) => Number(v ?? 0) || 0;

/** "EMI Before ₹10,000 × 36 · Booster Before ₹20,000 every 12 EMIs · Possession ₹2,00,000 · EMI After ₹10,000" */
export function planText(plan: Record<string, unknown>): string {
  const out: string[] = [];
  if (num(plan.installment_amount) > 0) out.push(`EMI Before ${inr(num(plan.installment_amount))} × ${num(plan.installment_tenure)}`);
  if (num(plan.annual_amount) > 0) out.push(`Booster Before ${inr(num(plan.annual_amount))} every ${num(plan.annual_amount_every_months)} EMIs`);
  if (num(plan.possession_amount) > 0) out.push(`Possession ${inr(num(plan.possession_amount))}`);
  if (num(plan.installment_amount1) > 0) out.push(`EMI After ${inr(num(plan.installment_amount1))}`);
  if (num(plan.annual_amount1) > 0) out.push(`Booster After ${inr(num(plan.annual_amount1))} every ${num(plan.annual_amount2_every_months)} EMIs`);
  return out.join(' · ');
}

const isEmi = (label: string) => /EMI/.test(label) && !/^Booster/.test(label) && !/Booster/.test(label);

/** EMIs paid at each amount, in schedule order: [{ phase, amount, count, paid }]. */
export function emiPaidByAmount(scheduleA: CustomerScheduleRow[], scheduleB: CustomerScheduleRow[], gridRows: DueGridRow[] | null) {
  const groups: { phase: 'Before' | 'After'; amount: number; count: number; paid: number }[] = [];
  const add = (rows: CustomerScheduleRow[], phase: 'Before' | 'After', offset: number) => rows.forEach((r, i) => {
    if (!r.amount || !isEmi(r.label)) return;
    let g = groups.find((x) => x.phase === phase && x.amount === r.amount);
    if (!g) { g = { phase, amount: r.amount, count: 0, paid: 0 }; groups.push(g); }
    g.count += 1;
    if (gridRows?.[offset + i]?.status === 'paid') g.paid += 1;
  });
  add(scheduleA, 'Before', 0);
  add(scheduleB, 'After', scheduleA.length);
  return groups;
}

export const SchemeChangeSummary: React.FC<{
  periods: SchemePeriod[]; scheduleA: CustomerScheduleRow[]; scheduleB: CustomerScheduleRow[]; gridRows: DueGridRow[] | null;
  isDark?: boolean; textPrimary?: string; textSecondary?: string; border?: string;
}> = ({ periods, scheduleA, scheduleB, gridRows, isDark, textPrimary = '#0f172a', textSecondary = '#64748b', border = '#e2e8f0' }) => {
  if (periods.length < 2) return null;
  const first = periods[0];
  const current = periods[periods.length - 1];
  // EMI Before at each amount; EMI After only once some of it is paid (else it is just the far-off plan).
  const paid = emiPaidByAmount(scheduleA, scheduleB, gridRows).filter((g) => g.phase === 'Before' || g.paid > 0);
  const red = isDark ? '#f87171' : '#dc2626';
  const green = isDark ? '#34d399' : '#047857';
  const row = (label: string, body: React.ReactNode, color?: string) => (
    <div className="flex gap-3" style={{ fontSize: 12, lineHeight: 1.45, padding: '6px 0', borderTop: `1px solid ${border}` }}>
      <span style={{ flex: '0 0 150px', fontWeight: 700, color: color ?? textSecondary }}>{label}</span>
      <span style={{ flex: 1, minWidth: 0, fontWeight: 600, color: color ?? textPrimary }}>{body}</span>
    </div>
  );
  return (
    <div className="rounded-xl mb-4" style={{ border: `1px solid ${border}`, padding: '4px 14px' }}>
      <div style={{ fontSize: 12.5, fontWeight: 800, color: textPrimary, padding: '6px 0' }}>Scheme changes</div>
      {row('At booking', planText(first.version.plan as Record<string, unknown>))}
      {periods.slice(1).map((p) => row(
        `Changed on ${dmy(p.version.created_at?.slice(0, 10))}`,
        <>From {dmy(p.from)}: {p.changes || 'scheme updated'}</>,
        red,
      ))}
      {row(`Current (from ${dmy(current.from)})`, planText(current.version.plan as Record<string, unknown>), green)}
      {paid.length > 0 && row('EMIs paid', paid.map((g) => `EMI ${g.phase} ${inr(g.amount)}: ${g.paid} of ${g.count} paid`).join(' · '))}
    </div>
  );
};

export default SchemeChangeSummary;
