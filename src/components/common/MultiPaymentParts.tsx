// Client review — how a Multiple Payment (several Payment Types paid in one
// entry, one receipt) shows in a list row. Shared by Payment Received and the
// Payment History table so both look the same.
//  • PartsBadgeGrid — one blue badge per payment, its type on top and its
//    amount below, inside the badge; two badges per line, at most two lines
//    (a 5th+ payment folds into a "+N more" badge with a hover list).
//  • PartsDateBadge — the first Payment Date with a count of payments; hover
//    lists every payment's own date ("Booking Amount — 10/12/2026").
import React from 'react';
import { HoverTip } from './HoverTip';

export interface PaymentPart { label: string; amount: number; date?: string }

const rupee = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const MAX_SHOWN = 4; // 2 per line × 2 lines

const cellStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 1, padding: '3px 8px', borderRadius: 6,
  background: '#2563eb', color: '#ffffff', lineHeight: 1.2, whiteSpace: 'nowrap', minWidth: 0,
};

export const PartsBadgeGrid: React.FC<{ parts: PaymentPart[] }> = ({ parts }) => {
  const overflow = parts.length > MAX_SHOWN;
  const shown = overflow ? parts.slice(0, MAX_SHOWN - 1) : parts;
  const rest = overflow ? parts.slice(MAX_SHOWN - 1) : [];
  return (
    <div style={{ display: 'grid', gridTemplateColumns: parts.length > 1 ? 'repeat(2, max-content)' : 'max-content', gap: 4 }}
      title={parts.map((p) => `${p.label}: ${rupee(p.amount)}`).join('\n')}>
      {shown.map((p, i) => (
        <span key={i} style={cellStyle}>
          <span style={{ fontSize: 10.5, fontWeight: 600 }}>{p.label}</span>
          <span style={{ fontSize: 11, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{rupee(p.amount)}</span>
        </span>
      ))}
      {rest.length > 0 && (
        <HoverTip text={rest.map((p) => `${p.label}: ${rupee(p.amount)}`).join('\n')}>
          <span tabIndex={0} style={{ ...cellStyle, background: '#dbeafe', color: '#1d4ed8', cursor: 'help' }}>
            <span style={{ fontSize: 10.5, fontWeight: 700 }}>+{rest.length} more</span>
            <span style={{ fontSize: 11, fontWeight: 800 }}>{rupee(rest.reduce((s, p) => s + (p.amount || 0), 0))}</span>
          </span>
        </HoverTip>
      )}
    </div>
  );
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
