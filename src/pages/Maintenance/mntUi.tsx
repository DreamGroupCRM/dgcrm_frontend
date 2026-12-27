// V_33.0 — Maintenance: shared bits (₹ in Indian format, month labels, cards, pills).
import React from 'react';
import type { AppTheme } from '../../styles/theme';

export const rs = (paise: number | null | undefined) =>
  paise == null ? '—' : `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const toPaise = (rupees: string) => {
  const n = Number(String(rupees).replace(/[,₹\s]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};
export const monthLabel = (m: string | null | undefined) => {
  if (!m) return '—';
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
};
export const dateLabel = (d: string | null | undefined) =>
  d ? new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
export const todayYmd = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const thisMonth = () => todayYmd().slice(0, 7);
/** The month after this one (a new rate on a billed account starts here). */
export const nextMonth = () => { const [y, m] = thisMonth().split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : `${Date.now()}${Math.random().toString(36).slice(2)}`);
/** "Wing B" as stored, or "Wing B" from "B" — never "Wing Wing B". */
export const wingLabel = (w: string | null | undefined) => (!w ? 'Wing —' : /^\s*wing\b/i.test(w) ? w.trim() : `Wing ${w.trim()}`);
export const MODE_LABEL: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank: 'Bank', register: 'Paper register' };

export const STATUS_TONE: Record<string, { bg: string; fg: string; label: string }> = {
  paid: { bg: '#dcfce7', fg: '#166534', label: 'Paid' },
  partial: { bg: '#fef3c7', fg: '#92400e', label: 'Partly paid' },
  unpaid: { bg: '#fee2e2', fg: '#b91c1c', label: 'Unpaid' },
  advance: { bg: '#dbeafe', fg: '#1e40af', label: 'Advance' },
};
export const AGE_LABEL: Record<string, string> = { '1-3': '1–3 months', '4-6': '4–6 months', '7-12': '7–12 months', '13+': '13+ months', unknown: 'Earlier · period unknown' };

export const Pill: React.FC<{ bg: string; fg: string; children: React.ReactNode; title?: string }> = ({ bg, fg, children, title }) => (
  <span title={title} style={{ background: bg, color: fg, borderRadius: 999, padding: '2px 9px', fontSize: 11.5, fontWeight: 800, whiteSpace: 'nowrap' }}>{children}</span>
);

export const Stat: React.FC<{ t: AppTheme; label: string; value: React.ReactNode; tone?: string; sub?: React.ReactNode; onClick?: () => void }> = ({ t, label, value, tone, sub, onClick }) => (
  <button type="button" onClick={onClick} disabled={!onClick} className="mnt-stat"
    style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, cursor: onClick ? 'pointer' : 'default', color: t.textPrimary }}>
    <span style={{ fontSize: 12, fontWeight: 700, color: t.textSecondary, opacity: 0.8 }}>{label}</span>
    <span style={{ fontSize: 22, fontWeight: 900, color: tone ?? t.textPrimary, fontVariantNumeric: 'tabular-nums' }}>{value}</span>
    {sub && <span style={{ fontSize: 12, color: t.textSecondary, opacity: 0.75 }}>{sub}</span>}
  </button>
);

/** Loading / empty / retry / permission states. */
export const StateBox: React.FC<{ t: AppTheme; kind: 'loading' | 'empty' | 'error'; text?: string; onRetry?: () => void }> = ({ t, kind, text, onRetry }) => (
  <div role={kind === 'error' ? 'alert' : 'status'} style={{ padding: '28px 16px', textAlign: 'center', color: t.textSecondary, border: `1px dashed ${t.surfaceBorder}`, borderRadius: 12, background: t.surfaceBg }}>
    <div style={{ fontWeight: 700, marginBottom: onRetry ? 10 : 0 }}>{text ?? (kind === 'loading' ? 'Loading…' : kind === 'empty' ? 'Nothing here yet.' : 'Could not load.')}</div>
    {onRetry && <button type="button" className="master-btn-primary" onClick={onRetry}>Try again</button>}
  </div>
);

export const MNT_CSS = `
.mnt-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin: 0 0 14px; }
.mnt-tabs button { min-height: 42px; padding: 8px 14px; border-radius: 10px; font-weight: 700; font-size: 14px; cursor: pointer; }
.mnt-grid { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); margin-bottom: 14px; }
.mnt-stat { display: grid; gap: 4px; text-align: left; padding: 12px 14px; border-radius: 12px; min-width: 0; }
.mnt-card { border-radius: 14px; padding: 14px; min-width: 0; }
.mnt-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.mnt-field { display: grid; gap: 4px; font-size: 12.5px; font-weight: 700; min-width: 0; }
.mnt-field input, .mnt-field select, .mnt-field textarea { min-height: 42px; font-size: 16px; padding: 8px 10px; border-radius: 10px; width: 100%; box-sizing: border-box; }
.mnt-form { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); }
.mnt-table-wrap { overflow-x: auto; }
.mnt-table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.mnt-table th { text-align: left; padding: 9px 10px; font-size: 12px; font-weight: 800; white-space: nowrap; }
.mnt-table td { padding: 9px 10px; vertical-align: top; font-variant-numeric: tabular-nums; }
.mnt-big-btn { min-height: 46px; padding: 10px 18px; border-radius: 12px; font-weight: 800; font-size: 15px; cursor: pointer; }
.mnt-two { display: grid; gap: 14px; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); }
@media (max-width: 900px) { .mnt-two { grid-template-columns: minmax(0, 1fr); } .mnt-wide-only { display: none; } }
@media (max-width: 600px) {
  .mnt-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .mnt-tabs button { flex: 1 1 calc(50% - 6px); }
  .mnt-stack thead { display: none; }
  .mnt-stack tr { display: grid; padding: 8px 0; }
  .mnt-stack td { padding: 3px 10px; display: flex; justify-content: space-between; gap: 10px; }
  .mnt-stack td::before { content: attr(data-l); font-weight: 700; opacity: 0.7; }
}
@media print { body * { visibility: hidden; } .mnt-print, .mnt-print * { visibility: visible; } .mnt-print { position: absolute; inset: 0; } .mnt-noprint { display: none !important; } }
`;
