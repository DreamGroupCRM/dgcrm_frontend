// V_31.0 — wording for "which EMI months did this payment clear", shared by
// the receipt, Payment Received's tooltip and the Approval tab. The months
// come from the API (emi_months, see dgcrm_backend's emiCoverage.ts);
// dgcrm_backend's receiptEmail.ts words the emailed receipt the same way.
import type { EmiCoverageMonth } from '../types/index';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthYear = (ymd: string | null) => (ymd ? `${MONTHS[Number(ymd.slice(5, 7)) - 1]} ${ymd.slice(0, 4)}` : '');
export const emiDateText = (ymd: string | null) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '—');
const rupee = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/** Receipt "EMI MONTH": "Sep 2026", or a range "Sep–Nov 2026". */
export function emiMonthRange(months: EmiCoverageMonth[] | undefined): string | null {
  const dated = (months ?? []).filter((m) => m.date);
  if (dated.length === 0) return null;
  const first = dated[0].date!, last = dated[dated.length - 1].date!;
  if (dated.length === 1 || first.slice(0, 7) === last.slice(0, 7)) return monthYear(first);
  return first.slice(0, 4) === last.slice(0, 4)
    ? `${MONTHS[Number(first.slice(5, 7)) - 1]}–${monthYear(last)}`
    : `${monthYear(first)}–${monthYear(last)}`;
}

/** Receipt "PAYMENT TYPE" for an EMI payment: "EMI Amount (3 months)". */
export function emiPaymentType(label: string, months: EmiCoverageMonth[] | undefined): string {
  const list = months ?? [];
  const cleared = list.filter((m) => m.completes).length;
  const part = list.some((m) => !m.completes);
  if (list.length === 0 || (cleared <= 1 && !part)) return label;
  if (cleared === 0) return `${label} (part)`;
  return `${label} (${cleared} month${cleared === 1 ? '' : 's'}${part ? ' + part' : ''})`;
}

/** Tooltip: "Clears 3 EMI months: 05/09/2026, 05/10/2026, 05/11/2026". */
export function emiCoverageTooltip(months: EmiCoverageMonth[] | undefined): string {
  const list = months ?? [];
  if (list.length === 0) return '';
  const done = list.filter((m) => m.completes);
  const open = list.filter((m) => !m.completes);
  const parts: string[] = [];
  if (done.length) parts.push(`Clears ${done.length} EMI month${done.length === 1 ? '' : 's'}: ${done.map((m) => emiDateText(m.date)).join(', ')}`);
  for (const m of open) parts.push(`${rupee(m.applied)} of ${rupee(m.installment)} toward ${emiDateText(m.date)}`);
  return parts.join(' · ');
}

/** Client review — several EMI months as short badges: "JAN" "FEB" "MAR" (with the year, "DEC 26" "JAN 27",
 *  only when they run into a second year). One month or none → []. Same as dgcrm_backend receiptEmail.ts. */
const MON3 = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export const emiMonthBadges = (months: { date: string | null }[] | undefined): string[] => {
  const ym: string[] = [];
  for (const m of months ?? []) { const k = m.date ? String(m.date).slice(0, 7) : ''; if (/^\d{4}-\d{2}$/.test(k) && !ym.includes(k)) ym.push(k); }
  if (ym.length < 2) return [];
  ym.sort();
  const years = new Set(ym.map((k) => k.slice(0, 4)));
  return ym.map((k) => `${MON3[Number(k.slice(5, 7)) - 1]}${years.size > 1 ? ` ${k.slice(2, 4)}` : ''}`);
};
