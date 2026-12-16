// Client review — how a Multiple Payment (several Payment Types paid in one
// entry, one receipt) shows in a list row. Shared by Payment Received and the
// Payment History table so both look the same.
//  • PartsBadgeGrid — one thin blue badge per payment, "Booking Amount -
//    ₹2,00,000" on one line (low height, width by its text); two badges per
//    line, at most two lines (a 5th+ payment folds into "+N more").
//  • PartsDateBadge — the first Payment Date with a count of payments; hover
//    lists every payment's own date ("Booking Amount — 10/12/2026").
import React from 'react';
import { HoverTip } from './HoverTip';

export interface PaymentPart { label: string; amount: number; date?: string; /** Shown in the badge instead of label (e.g. with a raised "st"). */ node?: React.ReactNode }

const rupee = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const MAX_SHOWN = 4; // 2 per line × 2 lines

const cellStyle: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', height: 18, padding: '0 7px', borderRadius: 5,
  background: '#2563eb', color: '#ffffff', fontSize: 10.5, fontWeight: 600, lineHeight: '18px', whiteSpace: 'nowrap', justifySelf: 'start',
};

export const PartsBadgeGrid: React.FC<{ parts: PaymentPart[]; columns?: 1 | 2 }> = ({ parts, columns = 2 }) => {
  const overflow = parts.length > MAX_SHOWN;
  const shown = overflow ? parts.slice(0, MAX_SHOWN - 1) : parts;
  const rest = overflow ? parts.slice(MAX_SHOWN - 1) : [];
  return (
    <div style={{ display: 'grid', gridTemplateColumns: parts.length > 1 && columns === 2 ? 'repeat(2, max-content)' : 'max-content', gap: 3 }}
      title={parts.map((p) => `${p.label} - ${rupee(p.amount)}`).join('\n')}>
      {shown.map((p, i) => (
        <span key={i} style={cellStyle}>
          {p.node ?? p.label} - <span style={{ fontWeight: 800, marginLeft: 3, fontVariantNumeric: 'tabular-nums' }}>{rupee(p.amount)}</span>
        </span>
      ))}
      {rest.length > 0 && (
        <HoverTip text={rest.map((p) => `${p.label} - ${rupee(p.amount)}`).join('\n')}>
          <span tabIndex={0} style={{ ...cellStyle, background: '#dbeafe', color: '#1d4ed8', cursor: 'help', fontWeight: 700 }}>
            +{rest.length} more - {rupee(rest.reduce((s, p) => s + (p.amount || 0), 0))}
          </span>
        </HoverTip>
      )}
    </div>
  );
};

/** "st" / "nd" / "rd" / "th" for 1, 2, 3, 4 … (11th, 12th, 13th). */
export const ordinalSuffix = (n: number): string => {
  const v = n % 100;
  if (v >= 11 && v <= 13) return 'th';
  return ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
};
/** Client review — "2nd" with the suffix raised: 2<sup>nd</sup>. */
export const Ordinal: React.FC<{ n: number }> = ({ n }) => (
  <>{n}<sup style={{ fontSize: '0.68em', marginLeft: 0.5, verticalAlign: 'super', lineHeight: 0 }}>{ordinalSuffix(n)}</sup></>
);
const emiNos = (months: { no?: number | null }[] | undefined): number[] =>
  (months ?? []).map((m) => m.no).filter((n): n is number => typeof n === 'number' && n > 0);
const uniqueSorted = (nos: number[]): number[] => [...new Set(nos)].sort((a, b) => a - b);
/** Client review — "2nd EMI Before", or every number for several months: "1st, 2nd, 3rd, 4th EMI Before" (as text, for tooltips). */
export const ordinalLabelText = (label: string, nos: number[]): string => {
  const list = uniqueSorted(nos);
  if (!list.length) return label;
  return `${list.map((n) => `${n}${ordinalSuffix(n)}`).join(', ')} ${label}`;
};
/** The same, for a badge: the suffixes raised. */
export const OrdinalLabel: React.FC<{ label: string; nos: number[] }> = ({ label, nos }) => {
  const list = uniqueSorted(nos);
  if (!list.length) return <>{label}</>;
  return <>{list.map((n, i) => <React.Fragment key={n}>{i > 0 && ', '}<Ordinal n={n} /></React.Fragment>)}{'\u00a0'}{label}</>;
};
export const emiOrdinalText = (label: string, months: { no?: number | null }[] | undefined) => ordinalLabelText(label, emiNos(months));
export const EmiOrdinal: React.FC<{ label: string; months: { no?: number | null }[] | undefined }> = ({ label, months }) => <OrdinalLabel label={label} nos={emiNos(months)} />;

/** Client review — the EMI number(s) a payment cleared: "3", or "3–5" for several months. */
export const emiNoText = (months: { no?: number | null }[] | undefined): string => {
  const nos = (months ?? []).map((m) => m.no).filter((n): n is number => typeof n === 'number' && n > 0);
  if (!nos.length) return '';
  const lo = Math.min(...nos), hi = Math.max(...nos);
  return lo === hi ? String(lo) : `${lo}–${hi}`;
};

export const PartsDateBadge: React.FC<{ parts: PaymentPart[]; isDark?: boolean }> = ({ parts, isDark }) => {
  const first = parts.find((p) => p.date && p.date !== '—')?.date ?? '—';
  const tip = parts.map((p) => `${p.label} — ${p.date || '—'}`).join('\n');
  return (
    <HoverTip text={tip}>
      <span tabIndex={0} className="inline-flex items-center gap-1.5" style={{ cursor: 'help', whiteSpace: 'nowrap' }} aria-label={tip}>
        <span>{first}</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 20, height: 20, padding: '0 5px', borderRadius: 999,
          background: isDark ? 'rgba(59,130,246,0.25)' : '#dbeafe', color: isDark ? '#bfdbfe' : '#1d4ed8', fontSize: 10.5, fontWeight: 800 }}>
          {parts.length}
        </span>
      </span>
    </HoverTip>
  );
};
