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

export interface PaymentPart { label: string; amount: number; date?: string }

const rupee = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const MAX_SHOWN = 4; // 2 per line × 2 lines

const cellStyle: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', height: 18, padding: '0 7px', borderRadius: 5,
  background: '#2563eb', color: '#ffffff', fontSize: 10.5, fontWeight: 600, lineHeight: '18px', whiteSpace: 'nowrap', justifySelf: 'start',
};

export const PartsBadgeGrid: React.FC<{ parts: PaymentPart[] }> = ({ parts }) => {
  const overflow = parts.length > MAX_SHOWN;
  const shown = overflow ? parts.slice(0, MAX_SHOWN - 1) : parts;
  const rest = overflow ? parts.slice(MAX_SHOWN - 1) : [];
  return (
    <div style={{ display: 'grid', gridTemplateColumns: parts.length > 1 ? 'repeat(2, max-content)' : 'max-content', gap: 3 }}
      title={parts.map((p) => `${p.label} - ${rupee(p.amount)}`).join('\n')}>
      {shown.map((p, i) => (
        <span key={i} style={cellStyle}>
          {p.label} - <span style={{ fontWeight: 800, marginLeft: 3, fontVariantNumeric: 'tabular-nums' }}>{rupee(p.amount)}</span>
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
