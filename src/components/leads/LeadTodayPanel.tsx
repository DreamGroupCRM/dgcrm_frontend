// src/components/leads/LeadTodayPanel.tsx
// V_31.0 — "Today's work" on the Leads page: follow-ups due today or
// overdue, missed calls not yet called back, and site visits / other lead
// tasks due today. Same scope as the list (own / team leads for staff).
import React from 'react';
import { MdCallMissed, MdEventAvailable, MdPhoneCallback } from 'react-icons/md';
import type { AppTheme } from '../../styles/theme';
import type { TodayWork } from '../../services/leadService';

const CATEGORY: Record<string, { bg: string; fg: string; label: string }> = {
  hot: { bg: '#fee2e2', fg: '#b91c1c', label: 'Hot' },
  warm: { bg: '#fef3c7', fg: '#b45309', label: 'Warm' },
  cold: { bg: '#dbeafe', fg: '#1d4ed8', label: 'Cold' },
};
const time = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : '';
const isOverdue = (iso: string | null | undefined) => !!iso && new Date(iso).getTime() < Date.now();

export const todayCount = (w: TodayWork | null) => (w ? w.follow_ups.length + w.missed_calls.length + w.visits.length : 0);

const LeadTodayPanel: React.FC<{ t: AppTheme; accent: string; work: TodayWork | null; loading: boolean; onOpen: (leadId: number) => void }> = ({ t, accent, work, loading, onOpen }) => {
  const columns: { key: string; title: string; Icon: React.ComponentType<{ size?: number; color?: string }>; color: string; rows: { id: string; lead: number | null; name: string; sub: string; at: string | null; category: string | null }[]; empty: string }[] = [
    {
      key: 'follow', title: 'Follow-ups due', Icon: MdPhoneCallback, color: accent, empty: 'No follow-ups due today.',
      rows: (work?.follow_ups ?? []).map((f) => ({ id: `f${f.id}`, lead: f.id, name: f.name, sub: [f.project, f.assigned_to].filter(Boolean).join(' · '), at: f.next_call_at, category: f.category })),
    },
    {
      key: 'missed', title: 'Missed calls to return', Icon: MdCallMissed, color: '#dc2626', empty: 'No missed calls waiting.',
      rows: (work?.missed_calls ?? []).map((m) => ({ id: `m${m.id}`, lead: m.lead_id, name: m.lead_name || m.title, sub: m.title, at: m.due_at, category: m.category })),
    },
    {
      key: 'visits', title: 'Site visits & tasks today', Icon: MdEventAvailable, color: '#b45309', empty: 'Nothing scheduled today.',
      rows: (work?.visits ?? []).map((v) => ({ id: `v${v.id}`, lead: v.lead_id, name: v.lead_name || v.title, sub: v.title, at: v.due_at, category: v.category })),
    },
  ];

  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', marginBottom: 14 }}>
      {columns.map(({ key, title, Icon, color, rows, empty }) => (
        <section key={key} aria-label={title} style={{ background: t.surfaceBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 12, overflow: 'hidden' }}>
          <header className="flex items-center justify-between" style={{ padding: '9px 12px', borderBottom: `1px solid ${t.surfaceBorder}`, background: t.insetBg }}>
            <span className="flex items-center gap-1.5" style={{ fontSize: 13, fontWeight: 700, color: t.textPrimary }}><Icon size={16} color={color} /> {title}</span>
            <span style={{ fontSize: 12, fontWeight: 800, color, fontVariantNumeric: 'tabular-nums' }}>{loading ? '…' : rows.length}</span>
          </header>
          <div style={{ maxHeight: 260, overflowY: 'auto' }}>
            {!loading && rows.length === 0 && <div style={{ padding: '14px 12px', fontSize: 12.5, color: t.textSecondary }}>{empty}</div>}
            {rows.map((r) => {
              const cat = r.category ? CATEGORY[r.category] : null;
              const late = isOverdue(r.at);
              return (
                <button key={r.id} type="button" disabled={r.lead == null} onClick={() => r.lead != null && onOpen(r.lead)}
                  className="w-full text-left flex items-start justify-between gap-2"
                  style={{ padding: '9px 12px', borderBottom: `1px solid ${t.surfaceBorder}`, background: 'transparent', border: 'none', borderBlockEnd: `1px solid ${t.surfaceBorder}`, cursor: r.lead != null ? 'pointer' : 'default', color: t.textPrimary }}>
                  <span style={{ minWidth: 0 }}>
                    <span className="flex items-center gap-1.5" style={{ fontSize: 13, fontWeight: 600 }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
                      {cat && <span style={{ background: cat.bg, color: cat.fg, borderRadius: 999, padding: '0 6px', fontSize: 10, fontWeight: 700 }}>{cat.label}</span>}
                    </span>
                    {r.sub && r.sub !== r.name && <span style={{ display: 'block', fontSize: 11.5, color: t.textSecondary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.sub}</span>}
                  </span>
                  {r.at && (
                    <span style={{ fontSize: 11.5, whiteSpace: 'nowrap', fontWeight: late ? 700 : 500, color: late ? '#dc2626' : t.textSecondary }}>
                      {late ? `Overdue · ${time(r.at)}` : time(r.at)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
};

export default LeadTodayPanel;
